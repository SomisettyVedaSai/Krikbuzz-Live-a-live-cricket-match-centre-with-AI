"""Work that happens after a ball has gone out: AI lines, push alerts, innings summaries. Never awaited by the feed."""

import asyncio
import json
import logging
import time
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import select, update

from .ai_service import generate_innings_summary
from .commentary import phrase_book, write_over
from .database import AsyncSessionLocal
from .engine import engine
from .hub import hub
from .llm_router import llm_router
from .models import Ball, InningsSummary
from .push_service import push_service

logger = logging.getLogger(__name__)


async def _publish_line(match_id: str, ball_id: int, seq: int, text: str, provider: str) -> None:
    async with AsyncSessionLocal() as db:
        await db.execute(update(Ball).where(Ball.id == ball_id).values(commentary=text, commentary_provider=provider, commentary_ready=True))
        await db.commit()
    engine.patch_commentary(match_id, seq, text, provider)
    await hub.broadcast(match_id, {"type": "commentary_update", "match_id": match_id, "seq": seq, "commentary": text, "commentary_provider": provider})


class Commentator:
    """Collects balls and spends one LLM call per six of them, and only for a match somebody is watching."""

    BATCH, MAX_WAIT = 6, 18.0

    def __init__(self) -> None:
        self._waiting: Dict[str, List[Tuple[int, Dict[str, Any]]]] = {}
        self._since: Dict[str, float] = {}
        self._busy: set = set()

    def offer(self, match_id: str, ball_id: int, ball: Dict[str, Any]) -> None:
        if not llm_router.configured_providers():
            return  # the instant line stands
        if not (hub.viewers(match_id) and llm_router.can_spend("commentary")):
            engine.spawn(self._from_phrase_book([(ball_id, ball)]))
            return
        queue = self._waiting.setdefault(match_id, [])
        self._since.setdefault(match_id, time.monotonic())
        queue.append((ball_id, ball))
        if match_id not in self._busy and (len(queue) >= self.BATCH or time.monotonic() - self._since[match_id] > self.MAX_WAIT):
            batch, self._waiting[match_id] = queue, []
            self._since.pop(match_id, None)
            engine.spawn(self._write(match_id, batch))

    async def _write(self, match_id: str, batch: List[Tuple[int, Dict[str, Any]]]) -> None:
        self._busy.add(match_id)
        try:
            lines = await write_over([b for _, b in batch]) or {}
            for ball_id, b in batch:
                if b["seq"] in lines:
                    await _publish_line(match_id, ball_id, b["seq"], *lines[b["seq"]])
            await self._from_phrase_book([(i, b) for i, b in batch if b["seq"] not in lines])
        except Exception:
            logger.exception("Commentary batch failed; instant lines stay.")
        finally:
            self._busy.discard(match_id)

    async def _from_phrase_book(self, batch: List[Tuple[int, Dict[str, Any]]]) -> None:
        await phrase_book.ensure()
        for ball_id, b in batch:
            line = phrase_book.line(b)
            if line:
                await _publish_line(b["match_id"], ball_id, b["seq"], line, f"{phrase_book.provider} phrase book")


commentator = Commentator()


async def notify(match_id: str, ball: Dict[str, Any]) -> None:
    kind = "wicket" if ball["is_wicket"] else "six" if ball["runs_bat"] == 6 else "four" if ball["runs_bat"] == 4 else None
    if kind:
        await push_service.notify(
            AsyncSessionLocal, match_id, kind,
            title=f"{ {'wicket': 'Wicket', 'six': 'Six', 'four': 'Four'}[kind] }: {ball['batting_team']} {ball['score_runs']}/{ball['score_wickets']}",
            body=ball["commentary"], data={"matchId": match_id, "seq": ball["seq"]},
        )


async def summarise_innings(match_id: str, title: str, loop: int, innings: int, stats: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """G2: three highlights when an innings ends."""
    try:
        data = await generate_innings_summary(title, innings, stats)
        async with AsyncSessionLocal() as db:
            have = (await db.execute(select(InningsSummary.id).where(
                InningsSummary.match_id == match_id, InningsSummary.loop_number == loop, InningsSummary.innings == innings))).scalar_one_or_none()
            if not have:
                db.add(InningsSummary(
                    match_id=match_id, loop_number=loop, innings=innings, batting_team=data["batting_team"], score_line=data["score_line"],
                    headline=data["headline"][:220], highlights_json=json.dumps(data["highlights"], ensure_ascii=False),
                    top_performer=data["top_performer"], provider=data["provider"],
                ))
                await db.commit()
        await hub.broadcast(match_id, {"type": "innings_summary", "match_id": match_id, "loop_number": loop, "innings": innings, **data})
        return data
    except asyncio.CancelledError:
        raise
    except Exception:
        logger.exception("Innings summary failed")
        return None
