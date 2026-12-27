"""The one authoritative match engine.

Simulated balls, replayed real balls and live provider balls all become a `Delivery` and pass through
`MatchEngine.record`. It scores the ball, stores it with the next sequence number, settles predictions
and broadcasts. Scoreboard, commentary, scorecard, analytics, timeline and 3D scene all read that event.
"""

import asyncio
import json
import logging
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .config import get_settings
from .database import AsyncSessionLocal
from .hub import hub
from .models import Ball, InningsSummary, LeaderboardScore, Match, PollVote, Prediction
from .stats_engine import (
    build_innings_stats, build_match_snapshot, compute_win_probability, format_overs, runs_to_bucket, score_prediction, serialize_ball,
)

logger = logging.getLogger(__name__)


@dataclass
class Delivery:
    """One ball as its source described it. None always means "the source did not say"."""

    striker: str
    non_striker: str
    bowler: str
    runs_bat: int = 0
    wides: int = 0
    noballs: int = 0
    byes: int = 0
    legbyes: int = 0
    penalty: int = 0
    wicket_type: Optional[str] = None
    player_out: Optional[str] = None
    fielder: Optional[str] = None
    retired: Optional[str] = None
    next_striker: Optional[str] = None
    next_non_striker: Optional[str] = None
    detail_level: str = "event"  # tracked | event | estimated
    shot_type: Optional[str] = None
    shot_region: Optional[str] = None
    shot_angle: Optional[int] = None
    shot_distance: Optional[float] = None
    speed_kph: Optional[float] = None
    pitch_x: Optional[float] = None
    pitch_y: Optional[float] = None
    tracking: Optional[Dict[str, Any]] = None
    source_ref: Optional[str] = None
    commentary: Optional[str] = None

    @property
    def extras(self) -> int:
        return self.wides + self.noballs + self.byes + self.legbyes + self.penalty

    @property
    def is_legal(self) -> bool:
        return not (self.wides or self.noballs)

    @property
    def extra_type(self) -> Optional[str]:
        """The headline extra. A no-ball or wide outranks byes run off the same ball."""
        for kind, n in (("noball", self.noballs), ("wide", self.wides), ("bye", self.byes), ("legbye", self.legbyes), ("penalty", self.penalty)):
            if n:
                return kind
        return None


class MatchEngine:
    def __init__(self) -> None:
        self._locks: Dict[str, asyncio.Lock] = {}
        self._cache: Dict[str, Tuple[int, int, List[Ball]]] = {}
        self._background: Set[asyncio.Task] = set()

    # ---------- helpers ----------
    def lock(self, match_id: str) -> asyncio.Lock:
        return self._locks.setdefault(match_id, asyncio.Lock())

    def spawn(self, coro) -> None:
        """Runs follow-up work (AI, push) that must never delay the next ball."""
        task = asyncio.create_task(coro)
        self._background.add(task)
        task.add_done_callback(self._background.discard)

    async def drain(self) -> None:
        for task in list(self._background):
            task.cancel()
        await asyncio.gather(*self._background, return_exceptions=True)

    @staticmethod
    async def lock_match(db: AsyncSession, match_id: str, share: bool = False) -> Optional[Match]:
        """Row lock, so a second API instance cannot write the same match at once. SQLite ignores it (single process)."""
        return (await db.execute(select(Match).where(Match.id == match_id).with_for_update(read=share))).scalar_one_or_none()

    async def balls(self, db: AsyncSession, match: Match) -> List[Ball]:
        """Balls of the current loop. Cached, and trusted only while it matches the database's last sequence number."""
        hit = self._cache.get(match.id)
        if hit and hit[0] == match.loop_number and hit[1] == match.last_seq:
            return hit[2]
        rows = list((await db.execute(
            select(Ball).where(Ball.match_id == match.id, Ball.loop_number == match.loop_number).order_by(Ball.seq)
        )).scalars().all())
        self._cache[match.id] = (match.loop_number, match.last_seq, rows)
        return rows

    def patch_commentary(self, match_id: str, seq: int, text: str, provider: str) -> None:
        for ball in reversed(self._cache.get(match_id, (0, 0, []))[2]):
            if ball.seq == seq:
                ball.commentary, ball.commentary_provider, ball.commentary_ready = text, provider, True
                return

    @staticmethod
    def sides(match: Match, innings: int) -> Tuple[str, str]:
        first = match.batting_first or match.team_a
        second = match.team_b if first == match.team_a else match.team_a
        return (first, second) if innings == 1 else (second, first)

    @staticmethod
    def _live_view(match: Match, balls: List[Ball]) -> Dict[str, Any]:
        """The socket carries the innings in progress. A finished innings cannot change, so it is not resent."""
        snap = build_match_snapshot(match, balls, compact=True)
        if match.status == "live":
            snap["innings"] = {str(match.current_innings): snap["innings"][str(match.current_innings)]}
        return snap

    # ---------- innings and loops ----------
    async def start_second_innings(self, match_id: str) -> None:
        async with self.lock(match_id), AsyncSessionLocal() as db:
            match = await self.lock_match(db, match_id)
            if not match or match.status != "innings_break":
                return
            match.status, match.current_innings = "live", 2
            await db.commit()
            snap = build_match_snapshot(match, await self.balls(db, match), compact=True)
            await hub.broadcast(match_id, {"type": "innings_start", "match_id": match_id, "innings": 2, "target_runs": match.target_runs, "snapshot": snap})

    async def reset_loop(self, match_id: str) -> Optional[Dict[str, Any]]:
        """Starts the match again. `last_seq` keeps rising, so a reconnecting fan's cursor stays valid forever."""
        async with self.lock(match_id), AsyncSessionLocal() as db:
            match = await self.lock_match(db, match_id)
            if not match:
                return None
            self._begin_loop(match)
            await self._prune(db, match)
            await db.commit()
            snap = build_match_snapshot(match, [], compact=True)
            await hub.broadcast(match_id, {"type": "match_reset", "match_id": match_id, "loop_number": match.loop_number, "snapshot": snap})
            return snap

    def _begin_loop(self, match: Match) -> None:
        match.loop_number += 1
        match.current_innings, match.status, match.target_runs, match.result_text = 1, "live", None, None
        if match.mode == "simulated":  # a replayed match keeps its real toss
            match.batting_first = match.team_b if match.loop_number % 2 == 0 else match.team_a
            match.toss_text = f"{match.batting_first} won the toss and chose to bat"
        self._cache.pop(match.id, None)

    async def _prune(self, db: AsyncSession, match: Match) -> None:
        """A demo that loops for weeks would otherwise fill the disk and make `since=0` replays enormous."""
        oldest = match.loop_number - max(1, get_settings().keep_loops)
        if oldest > 0:
            for table in (Ball, Prediction, InningsSummary, PollVote):
                await db.execute(delete(table).where(table.match_id == match.id, table.loop_number <= oldest))

    # ---------- the event ----------
    async def record(self, match_id: str, delivery: Delivery, restart_if_over: bool = False) -> Optional[Dict[str, Any]]:
        """Scores, stores and broadcasts one ball. Returns the public ball payload."""
        async with self.lock(match_id):
            async with AsyncSessionLocal() as db:
                match = await self.lock_match(db, match_id)
                if not match:
                    return None
                if match.status == "innings_break":
                    match.status, match.current_innings = "live", 2
                elif match.status == "completed":
                    if not restart_if_over:
                        return None
                    self._begin_loop(match)
                balls = await self.balls(db, match)
                if delivery.source_ref and any(b.source_ref == delivery.source_ref for b in reversed(balls)):
                    return None  # a provider repeated itself

                ball = self._score(match, balls, delivery)
                match.last_seq = ball.seq
                db.add(ball)
                balls = balls + [ball]
                innings_balls = [b for b in balls if b.innings == ball.innings]

                summary_stats = self._close_innings_if_over(match, ball, innings_balls)
                settled: List[Dict[str, Any]] = []
                if summary_stats or (ball.is_legal and ball.ball_in_over == 6):  # an innings can end mid-over
                    settled = await self._settle_over(db, match, ball, innings_balls)
                await db.commit()
                self._cache[match.id] = (match.loop_number, match.last_seq, balls)
                payload, snap = serialize_ball(ball), self._live_view(match, balls)
                loop, title, ball_id = match.loop_number, match.title, ball.id

            # The ball goes out first. Nothing below can hold it up.
            await hub.broadcast(match_id, {"type": "ball", **payload})
            await hub.broadcast(match_id, {"type": "score_update", "match_id": match_id, "for_seq": payload["seq"], "snapshot": snap})
            if settled:
                await hub.broadcast(match_id, {
                    "type": "predictions_scored", "match_id": match_id, "innings": payload["innings"], "over": payload["over"], "results": settled,
                })

        from . import followups  # imported here: followups needs the engine

        if not delivery.commentary:
            followups.commentator.offer(match_id, ball_id, payload)
        self.spawn(followups.notify(match_id, payload))
        if summary_stats:
            self.spawn(followups.summarise_innings(match_id, title, loop, payload["innings"], summary_stats))
        return payload

    def _score(self, match: Match, balls: List[Ball], d: Delivery) -> Ball:
        from .commentary import instant_line

        innings = match.current_innings
        batting, bowling = self.sides(match, innings)
        prior = [b for b in balls if b.innings == innings]
        last = prior[-1] if prior else None
        legal0, runs0, wk0 = (last.legal_balls_total, last.score_runs, last.score_wickets) if last else (0, 0, 0)

        legal = legal0 + d.is_legal
        runs = runs0 + d.runs_bat + d.extras
        wickets = wk0 + bool(d.wicket_type)
        prob = compute_win_probability(innings, match.overs_per_innings, runs, wickets, legal, match.target_runs)
        win_a = prob if batting_first_is_a(match) else round(100.0 - prob, 1)
        before = balls[-1].win_prob_a if balls else 50.0

        ball = Ball(
            match_id=match.id, seq=match.last_seq + 1, loop_number=match.loop_number, innings=innings,
            over_number=legal0 // 6 + 1,
            ball_in_over=(legal - 1) % 6 + 1 if d.is_legal else legal0 % 6,
            display_over=over_label(legal, d.is_legal),
            is_legal=d.is_legal, batting_team=batting, bowling_team=bowling,
            batsman=d.striker, non_striker=d.non_striker, bowler=d.bowler,
            runs_bat=d.runs_bat, extras=d.extras, extra_type=d.extra_type, total_runs=d.runs_bat + d.extras,
            wides=d.wides, noballs=d.noballs, byes=d.byes, legbyes=d.legbyes, penalty=d.penalty,
            is_free_hit=bool(last and (last.noballs or last.extra_type == "noball" or (last.is_free_hit and not last.is_legal))),
            is_wicket=bool(d.wicket_type), wicket_type=d.wicket_type,
            dismissed_player=(d.player_out or d.striker) if d.wicket_type else None,
            fielder=d.fielder, retired_player=d.retired,
            next_striker=d.next_striker, next_non_striker=d.next_non_striker,
            detail_level=d.detail_level, source_ref=d.source_ref,
            tracking_json=json.dumps(d.tracking) if d.tracking else None,
            shot_type=d.shot_type, shot_region=d.shot_region, shot_angle=d.shot_angle, shot_distance=d.shot_distance,
            ball_speed_kph=d.speed_kph, pitch_x=d.pitch_x, pitch_y=d.pitch_y,
            score_runs=runs, score_wickets=wickets, legal_balls_total=legal, win_prob_a=win_a,
            turning_point=abs(win_a - before) >= 8.0,
        )
        ball.commentary = d.commentary or instant_line(serialize_ball(ball))
        ball.commentary_provider = "supplied" if d.commentary else "instant"
        ball.commentary_ready = bool(d.commentary)
        return ball

    @staticmethod
    def _close_innings_if_over(match: Match, ball: Ball, inn_balls: List[Ball]) -> Optional[Dict[str, Any]]:
        max_legal = match.overs_per_innings * 6
        spent = ball.legal_balls_total >= max_legal or ball.score_wickets >= 10
        if ball.innings == 1:
            if not spent:
                return None
            match.target_runs, match.status = ball.score_runs + 1, "innings_break"
        else:
            target = match.target_runs or 0
            if ball.score_runs >= target:
                left, wk = max_legal - ball.legal_balls_total, 10 - ball.score_wickets
                match.result_text = f"{ball.batting_team} won by {plural(wk, 'wicket')} with {plural(left, 'ball')} left"
            elif spent:
                short = target - 1 - ball.score_runs
                match.result_text = "Match tied" if short == 0 else f"{ball.bowling_team} won by {plural(short, 'run')}"
            else:
                return None
            match.status = "completed"
        stats = build_innings_stats(inn_balls, match.overs_per_innings)
        stats["batting_team"], stats["result_text"] = ball.batting_team, match.result_text if match.status == "completed" else None
        return stats

    async def _settle_over(self, db: AsyncSession, match: Match, ball: Ball, inn_balls: List[Ball]) -> List[Dict[str, Any]]:
        runs = sum(b.total_runs for b in inn_balls if b.over_number == ball.over_number)
        actual = runs_to_bucket(runs)
        picks = list((await db.execute(select(Prediction).where(
            Prediction.match_id == match.id, Prediction.loop_number == match.loop_number,
            Prediction.innings == ball.innings, Prediction.over == ball.over_number, Prediction.scored.is_(False),
        ))).scalars().all())
        if not picks:
            return []
        board = {row.user_id: row for row in (await db.execute(select(LeaderboardScore).where(
            LeaderboardScore.match_id == match.id, LeaderboardScore.user_id.in_([p.user_id for p in picks]),
        ))).scalars().all()}
        results = []
        for p in picks:
            pts = score_prediction(p.bucket, actual)
            p.actual_runs, p.actual_bucket, p.points_awarded, p.scored = runs, actual, pts, True
            row = board.get(p.user_id)
            if row is None:
                row = board[p.user_id] = LeaderboardScore(
                    match_id=match.id, user_id=p.user_id, points=0, exact_hits=0, close_hits=0, total_predictions=0, current_streak=0, best_streak=0,
                )
                db.add(row)
            row.points += pts
            row.total_predictions += 1
            row.exact_hits += pts == 10
            row.close_hits += pts == 3
            row.current_streak = row.current_streak + 1 if pts == 10 else 0
            row.best_streak = max(row.best_streak, row.current_streak)
            results.append({"user_id": p.user_id, "predicted_bucket": p.bucket, "actual_runs": runs, "actual_bucket": actual, "points_awarded": pts})
        return results

    async def last_started_over(self, db: AsyncSession, match: Match, innings: int) -> int:
        return (await db.execute(select(func.max(Ball.over_number)).where(
            Ball.match_id == match.id, Ball.loop_number == match.loop_number, Ball.innings == innings,
        ))).scalar_one_or_none() or 0


def batting_first_is_a(match: Match) -> bool:
    return (match.batting_first or match.team_a) == match.team_a


def plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def over_label(legal: int, is_legal: bool) -> str:
    """Scorers' notation: the sixth ball of the first over is 0.6. An extra ball shares the label of the ball to come."""
    index = legal - 1 if is_legal else legal
    return f"{index // 6}.{index % 6 + 1}"


async def load_balls_since(match_id: str, seq: int) -> List[Dict[str, Any]]:
    async with AsyncSessionLocal() as db:
        rows = (await db.execute(select(Ball).where(Ball.match_id == match_id, Ball.seq > seq).order_by(Ball.seq))).scalars().all()
        return [serialize_ball(b) for b in rows]


engine = MatchEngine()
hub.load_balls = load_balls_since
__all__ = ["Delivery", "engine", "format_overs", "load_balls_since"]
