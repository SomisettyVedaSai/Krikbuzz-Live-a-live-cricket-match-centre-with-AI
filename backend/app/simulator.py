"""Keeps matches moving: the always-live `demo`, a second simulated match, and replays of real ones.

Each source only decides WHAT happens on the next ball. Scoring, storage and broadcast belong to
`engine`. Breaks are no longer than the ball interval, because the brief asks for at least one ball
every three seconds, forever.
"""

import asyncio
import json
import logging
import random
import time
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import select

from .config import get_settings
from .database import AsyncSessionLocal
from .engine import Delivery, engine
from .hub import hub
from .models import Ball, Match
from .players import SIM_SQUADS
from .shots import simulate_pitch, simulate_shot
from .stats_engine import next_pair

logger = logging.getLogger(__name__)

# Named sequences for demos and tests: same input, same scorecard, every time.
SCENARIOS: Dict[str, List[Dict[str, Any]]] = {
    "boundary-burst": [{"runs": 4}, {"runs": 6}, {"runs": 4}, {"runs": 6}, {"runs": 1}, {"runs": 6}],
    "collapse": [{"wicket": "bowled"}, {"runs": 0}, {"wicket": "caught"}, {"runs": 1}, {"wicket": "lbw"}, {"runs": 0}],
    "extras-lesson": [{"extra": "wide"}, {"extra": "noball", "runs": 1}, {"runs": 6}, {"extra": "bye", "extras": 1}, {"extra": "legbye", "extras": 2}, {"runs": 0}],
    "every-dismissal": [{"wicket": "bowled"}, {"wicket": "caught"}, {"wicket": "lbw"}, {"wicket": "runout"}, {"wicket": "stumped"}],
}


def _squad(team: str) -> List[tuple]:
    return SIM_SQUADS.get(team) or SIM_SQUADS["Mumbai Mavericks"]


class SimulatedSource:
    """Invents a plausible ball. Shot, direction, distance and pitching point are chosen to agree with the result."""

    def __init__(self, seed: str = "") -> None:
        self._seed = seed

    def _rng(self, match: Match) -> random.Random:
        return random.Random(f"{self._seed}:{match.id}:{match.last_seq}") if self._seed else random.Random()

    def next(self, match: Match, balls: List[Ball], force: Optional[Dict[str, Any]] = None) -> Delivery:
        rng, force = self._rng(match), force or {}
        innings = 2 if match.status == "innings_break" else match.current_innings
        batting, bowling = engine.sides(match, innings)
        inn = [b for b in balls if b.innings == innings]
        order = [p[0] for p in _squad(batting)]
        arrived = list(dict.fromkeys(n for b in inn for n in (b.batsman, b.non_striker, b.next_striker, b.next_non_striker) if n)) or order[:2]
        striker, other = next_pair(inn[-1]) if inn else (order[0], order[1])
        waiting = [n for n in order if n not in arrived]
        striker = striker or (waiting.pop(0) if waiting else order[-1])
        other = other or (waiting.pop(0) if waiting else order[-1])
        bowler_row = self._bowler(match, inn, bowling, rng)
        bowler, spin = bowler_row[0], bowler_row[4] == "spin"
        if force.get("bowler"):
            bowler = force["bowler"]
        if force.get("batsman"):
            striker = force["batsman"]

        out = self._forced(force) if force else self._natural(match, inn, striker, batting, rng)
        d = Delivery(striker=striker, non_striker=other, bowler=bowler, **out)

        keeper = next((p[0] for p in _squad(bowling) if p[1] == "wk"), None)
        keeper_catch = d.wicket_type == "caught" and rng.random() < 0.28
        if d.wicket_type == "stumped" or keeper_catch:
            d.fielder = keeper
        elif d.wicket_type in ("caught", "runout"):
            d.fielder = rng.choice([p[0] for p in _squad(bowling) if p[0] != keeper])
        if d.wicket_type == "runout" and rng.random() < 0.45:
            d.player_out = other
        for k, v in simulate_shot(rng, d.runs_bat, d.extra_type, d.wicket_type, keeper_catch, spin).items():
            setattr(d, k, v)
        d.pitch_x, d.pitch_y = simulate_pitch(rng, d.shot_type, d.extra_type, spin)
        d.speed_kph = round(rng.uniform(80, 95) if spin else rng.uniform(130, 148), 1)
        d.commentary = force.get("commentary")
        self._name_next_pair(d, inn, waiting)
        return d

    @staticmethod
    def _name_next_pair(d: Delivery, inn: List[Ball], waiting: List[str]) -> None:
        """The simulator knows the batting order, so the incoming batter can be announced with the wicket."""
        legal_before = inn[-1].legal_balls_total if inn else 0
        a, b = d.striker, d.non_striker
        ran = (d.runs_bat if d.runs_bat not in (4, 6) else 0) + d.byes + d.legbyes + max(0, d.wides - 1)
        if ran % 2:
            a, b = b, a
        if d.wicket_type:
            incoming, out = (waiting[0] if waiting else None), d.player_out or d.striker
            a, b = (incoming if a == out else a), (incoming if b == out else b)
        if d.is_legal and (legal_before + 1) % 6 == 0:
            a, b = b, a
        d.next_striker, d.next_non_striker = a, b

    @staticmethod
    def _bowler(match: Match, inn: List[Ball], team: str, rng: random.Random) -> tuple:
        """Nobody bowls two overs running or more than a fifth of the innings."""
        rows = [p for p in _squad(team) if p[4]]
        by_name = {p[0]: p for p in rows}
        legal = inn[-1].legal_balls_total if inn else 0
        if inn and legal % 6:
            return by_name.get(inn[-1].bowler, rows[0])
        if inn and not inn[-1].is_legal:
            return by_name.get(inn[-1].bowler, rows[0])
        quota = max(1, -(-match.overs_per_innings // 5))
        used: Dict[str, int] = {}
        for over, name in {b.over_number: b.bowler for b in inn}.items():
            used[name] = used.get(name, 0) + 1
        previous = inn[-1].bowler if inn else None
        free = [p for p in rows if p[0] != previous and used.get(p[0], 0) < quota] or [p for p in rows if p[0] != previous]
        weight = {"bowl": 6, "all": 2.5, "bat": 0.3, "wk": 0.01}
        return rng.choices(free, weights=[weight[p[1]] * (1.6 if p[4] == "pace" and not inn else 1) for p in free])[0]

    @staticmethod
    def _natural(match: Match, inn: List[Ball], striker: str, team: str, rng: random.Random) -> Dict[str, Any]:
        legal = inn[-1].legal_balls_total if inn else 0
        wickets = inn[-1].score_wickets if inn else 0
        share = legal / max(1, match.overs_per_innings * 6)
        role = next((p[1] for p in _squad(team) if p[0] == striker), "bat")
        skill = {"bat": 1.0, "wk": 1.0, "all": 0.92, "bowl": 0.55}[role]
        push = 1.0 + 0.5 * max(0.0, share - 0.6) + (0.25 if match.overs_per_innings <= 6 else 0)
        if match.current_innings == 2 and match.target_runs and inn:
            left = match.overs_per_innings * 6 - legal
            rate = (match.target_runs - inn[-1].score_runs) * 6 / max(1, left)
            push += max(-0.25, min(0.5, (rate - 9) * 0.05))
        if wickets >= 6:
            push *= 0.85
        w = {
            "0": 33 / push, "1": 34, "2": 8, "3": 0.8, "4": 12.5 * push * skill, "6": 6.5 * push * push * skill,
            "wicket": 5.0 * (0.6 + 0.4 * push) / skill, "wide": 3.6, "noball": 0.6, "legbye": 1.1, "bye": 0.3,
        }
        pick = rng.choices(list(w), weights=list(w.values()))[0]
        if pick.isdigit():
            return {"runs_bat": int(pick)}
        if pick == "wicket":
            free_hit = bool(inn and (inn[-1].noballs or (inn[-1].is_free_hit and not inn[-1].is_legal)))
            if free_hit:  # only a run out counts off a free hit
                return {"runs_bat": 0}
            kind = rng.choices(["caught", "bowled", "lbw", "runout", "stumped"], weights=[60, 19, 11, 7, 3])[0]
            return {"wicket_type": kind}
        if pick == "wide":
            return {"wides": 2 if rng.random() < 0.07 else 1}
        if pick == "noball":
            return {"noballs": 1, "runs_bat": rng.choices([0, 1, 4, 6], weights=[40, 30, 18, 12])[0]}
        return {f"{pick}s": rng.choices([1, 2], weights=[85, 15])[0]}

    @staticmethod
    def _forced(f: Dict[str, Any]) -> Dict[str, Any]:
        runs, extra = f.get("runs"), f.get("extra")
        extras = f.get("extras") or 0
        out: Dict[str, Any] = {}
        if extra in ("wide", "bye", "legbye"):
            out[f"{extra}s"] = max(1, extras or runs or 1)
        elif extra == "noball":
            out.update(noballs=max(1, extras), runs_bat=runs or 0)
        else:
            out["runs_bat"] = runs or 0
        if f.get("wicket"):
            out["wicket_type"] = f["wicket"]
            if f["wicket"] != "runout":
                out["runs_bat"] = 0
        return out


class MatchSimulator:
    def __init__(self) -> None:
        self._settings = get_settings()
        self._tasks: List[asyncio.Task] = []
        self._running = False
        self.source = SimulatedSource(self._settings.simulator_seed)

    async def start(self) -> None:
        if not self._settings.simulator_enabled or self._running:
            return
        self._running = True
        async with AsyncSessionLocal() as db:
            matches = [(m.id, m.interval_seconds) for m in (await db.execute(
                select(Match).where(Match.mode.in_(("simulated", "replay")), Match.is_looping.is_(True)))).scalars()]
        for i, (match_id, interval) in enumerate(matches):
            self._tasks.append(asyncio.create_task(self._run(match_id, interval, 0.4 * i), name=f"feed-{match_id}"))
        logger.info("Feeding %d matches: %s", len(matches), ", ".join(m for m, _ in matches))

    async def stop(self) -> None:
        self._running = False
        for task in self._tasks:
            task.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()

    async def _run(self, match_id: str, interval: float, offset: float) -> None:
        await asyncio.sleep(0.5 + offset)
        await self._join_in_progress(match_id)
        due = time.monotonic()
        while self._running:
            try:
                if await hub.is_leader():
                    await self.step(match_id)
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Feed %s stumbled; carrying on.", match_id)
            # Aim at a fixed beat, so work time does not stretch the gap between balls
            due = max(due + interval, time.monotonic())
            await asyncio.sleep(due - time.monotonic())

    async def _join_in_progress(self, match_id: str) -> None:
        """A brand new installation opens its real matches at an interesting point, not twenty minutes before one."""
        async with AsyncSessionLocal() as db:
            match = (await db.execute(select(Match).where(Match.id == match_id))).scalar_one()
        if match.mode != "replay" or match.last_seq or not await hub.is_leader():
            return
        from .providers.cricsheet import replay

        for _ in range(replay(match).head_start()):
            await self.bowl(match_id)

    async def step(self, match_id: str) -> Optional[Dict[str, Any]]:
        """Moves a match on by one ball. Innings and match breaks cost no extra beat."""
        async with AsyncSessionLocal() as db:
            match = (await db.execute(select(Match).where(Match.id == match_id))).scalar_one_or_none()
            if not match or match.is_paused:
                return None
            status = match.status
        if status == "innings_break":
            await engine.start_second_innings(match_id)
        elif status == "completed":
            await engine.reset_loop(match_id)
        from . import bots

        await bots.predict_next_over(match_id)
        return await self.bowl(match_id)

    async def bowl(self, match_id: str, force: Optional[Dict[str, Any]] = None) -> Optional[Dict[str, Any]]:
        """Bowls one ball now. `force` is the admin's chosen outcome."""
        async with AsyncSessionLocal() as db:
            match = (await db.execute(select(Match).where(Match.id == match_id))).scalar_one_or_none()
            if not match or match.mode == "live":
                return None
            if match.status == "completed":
                await engine.reset_loop(match_id)
                await db.refresh(match)
            balls = await engine.balls(db, match)
            if match.mode == "replay":
                from .providers.cricsheet import replay

                return await engine.record(match_id, replay(match).next(len(balls)))
            return await engine.record(match_id, self.source.next(match, balls, force))


simulator = MatchSimulator()
__all__ = ["SCENARIOS", "simulator"]
