"""Follows a real match that is being played now and feeds it to the engine ball by ball.

Free feeds are polled, not pushed, so a followed match runs behind the ground by the poll interval. The app
shows that delay. Inside the app every ball still reaches every fan in well under a second.
"""

import asyncio
import json
import logging
import math
import time
from typing import Any, Dict, List, Optional

from sqlalchemy import select

from ..config import get_settings
from ..database import AsyncSessionLocal
from ..engine import engine
from ..hub import hub
from ..models import Ball, Match
from ..players import card
from .base import CricketProvider, LiveFeed, LiveMatch
from .cricketdata import CricketDataProvider
from .cricsheet import TEAMS
from .sportmonks import SportmonksProvider

logger = logging.getLogger(__name__)
PALETTE = ["#2f6fd0", "#c2413a", "#2b8a57", "#8a5bd1", "#c98a1b", "#1d8f98"]


def team_style(name: str, short: str, avoid: str = "") -> tuple:
    if name in TEAMS:
        return TEAMS[name]
    colour = PALETTE[sum(map(ord, name)) % len(PALETTE)]
    return short[:10], colour if colour != avoid else PALETTE[(PALETTE.index(colour) + 1) % len(PALETTE)]


class LiveFollower:
    def __init__(self) -> None:
        self.providers: List[CricketProvider] = [SportmonksProvider(), CricketDataProvider()]
        self._tasks: Dict[str, asyncio.Task] = {}
        self.state: Dict[str, Dict[str, Any]] = {}

    def configured(self) -> List[CricketProvider]:
        return [p for p in self.providers if p.configured()]

    def poll_seconds(self, p: CricketProvider) -> int:
        """Spread the day's free calls over about four hours of play."""
        fixed = get_settings().live_poll_seconds
        return max(10, fixed) if fixed else max(15, math.ceil(4 * 3600 / max(1, p.calls_per_day)))

    async def start(self) -> None:
        if get_settings().live_auto_follow and self.configured():
            self._tasks["auto"] = asyncio.create_task(self._auto())

    async def stop(self) -> None:
        for t in self._tasks.values():
            t.cancel()
        await asyncio.gather(*self._tasks.values(), return_exceptions=True)
        self._tasks.clear()

    async def _auto(self) -> None:
        while True:
            try:
                if await hub.is_leader() and not any(k != "auto" and not t.done() for k, t in self._tasks.items()):
                    for p in self.configured():
                        pick = next((m for m in await p.live_matches() if m.is_live and m.ball_by_ball and m.overs), None)
                        if pick:
                            await self.follow(p, pick)
                            break
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("Auto-follow: %s", type(exc).__name__)
            await asyncio.sleep(1800)

    async def follow_by_id(self, provider: str, provider_match_id: str) -> str:
        p = next((x for x in self.configured() if x.key == provider), None)
        if p is None:
            raise ValueError(f"{provider} is not configured. Add its free key to .env.")
        match = next((m for m in await p.live_matches() if m.provider_id == provider_match_id), None)
        if match is None:
            raise ValueError("That match is not in the provider's current list.")
        if not match.overs:
            raise ValueError("Only limited-overs matches can be followed ball by ball.")
        if not match.ball_by_ball:
            raise ValueError("The provider has no ball-by-ball data for this match.")
        return await self.follow(p, match)

    async def follow(self, p: CricketProvider, match: LiveMatch) -> str:
        room = f"live-{p.key}-{match.provider_id}"[:64]
        if room in self._tasks and not self._tasks[room].done():
            return room
        feed = await p.feed(match)
        (sa, ca), names = team_style(match.teams[0], match.shorts[0]), match.teams
        sb, cb = team_style(names[1], match.shorts[1], ca)
        async with AsyncSessionLocal() as db:
            if not (await db.execute(select(Match).where(Match.id == room))).scalar_one_or_none():
                db.add(Match(
                    id=room, title=f"{names[0]} v {names[1]}", series=match.name[:160], venue=match.venue or "Venue not given", format=match.format,
                    team_a=names[0], team_a_short=sa, team_a_color=ca, team_b=names[1], team_b_short=sb, team_b_color=cb, overs_per_innings=match.overs,
                    status="live", batting_first=feed.batting[0], toss_text=feed.toss, is_looping=False, mode="live", provider=p.key, provider_match_id=match.provider_id,
                    attribution=f"Live data: {p.label}", interval_seconds=float(self.poll_seconds(p)), info_json=json.dumps({"poll_seconds": self.poll_seconds(p)}),
                ))
                await db.commit()
        await self._absorb(room, feed)
        self._tasks[room] = asyncio.create_task(self._poll(room, p, match))
        return room

    async def _poll(self, room: str, p: CricketProvider, match: LiveMatch) -> None:
        failures = 0
        while True:
            wait = self.poll_seconds(p) * min(8, 2 ** failures)
            await asyncio.sleep(wait)
            if not await hub.is_leader():
                continue
            try:
                feed = await p.feed(match)
                failures = 0
                await self._absorb(room, feed, spread=wait * 0.6)
                if feed.finished:
                    return
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # the URL holds the key, so log the kind only
                failures = min(failures + 1, 3)
                self.state[room] = {**self.state.get(room, {}), "error": type(exc).__name__, "at": time.time()}
                logger.warning("Live feed %s: %s", room, type(exc).__name__)

    async def _absorb(self, room: str, feed: LiveFeed, spread: float = 0.0) -> None:
        """Adds only the balls not seen before, in order. Several at once are spaced out a little so fans can follow."""
        async with AsyncSessionLocal() as db:
            seen = set((await db.execute(select(Ball.source_ref).where(Ball.match_id == room))).scalars().all())
        fresh = [(i, d) for i, inn in enumerate(feed.innings[:2], 1) for d in inn if d.source_ref not in seen]
        gap = min(4.0, spread / len(fresh)) if fresh else 0
        for i, d in fresh:
            if i == 2:
                await self._ensure_second_innings(room)
            await engine.record(room, d)
            await asyncio.sleep(gap)
        await self._check(room, feed)

    @staticmethod
    async def _ensure_second_innings(room: str) -> None:
        """An innings cut short (rain, declaration) ends because the other side has started batting."""
        async with engine.lock(room), AsyncSessionLocal() as db:
            m = await engine.lock_match(db, room)
            if m and m.status == "live" and m.current_innings == 1:
                balls = await engine.balls(db, m)
                m.status, m.target_runs = "innings_break", (balls[-1].score_runs if balls else 0) + 1
                await db.commit()

    async def _check(self, room: str, feed: LiveFeed) -> None:
        """Compares our total with the provider's own scoreboard and says so when they differ."""
        async with AsyncSessionLocal() as db:
            m = (await db.execute(select(Match).where(Match.id == room))).scalar_one()
            balls = await engine.balls(db, m)
            ours = [next(((b.score_runs, b.score_wickets) for b in reversed(balls) if b.innings == n), None) for n in (1, 2)]
            agree = all(o is None or o == s for o, s in zip(ours, feed.official_scores))
            self.state[room] = {"agrees_with_provider": agree, "provider_status": feed.status, "at": time.time(), "error": None}
            if feed.finished and m.status != "completed":
                m.status, m.result_text = "completed", feed.status[:240] or "Match finished"
            info = json.loads(m.info_json or "{}")
            info.update(agrees_with_provider=agree, provider_status=feed.status, synced_at=int(time.time()))
            m.info_json = json.dumps(info)
            names = {t: list(dict.fromkeys(n for b in balls for n in ((b.batsman, b.non_striker) if b.batting_team == t else (b.bowler,)) if n != "Batting partner")) for t in (m.team_a, m.team_b)}
            m.squads_json = json.dumps({t: [card(n) for n in ns] for t, ns in names.items()}, ensure_ascii=False)
            await db.commit()


follower = LiveFollower()
