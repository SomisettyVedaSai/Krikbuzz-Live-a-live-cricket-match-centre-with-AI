"""Three house bots that play the over game through the same rules as fans, so a quiet leaderboard is still real."""

import logging
from typing import Dict

from sqlalchemy import select

from .database import AsyncSessionLocal
from .engine import engine
from .model import runs_to_come
from .models import Match, Prediction, User
from .stats_engine import runs_to_bucket

logger = logging.getLogger(__name__)

BOTS = {
    "bot.steady@krikbuzz.live": "Steady Bot",  # always 6-10
    "bot.fireworks@krikbuzz.live": "Fireworks Bot",  # always 11+
    "bot.model@krikbuzz.live": "Model Bot",  # follows the projection
}
_ids: Dict[str, int] = {}


async def predict_next_over(match_id: str) -> None:
    """Called before each ball. Picks once per over, before that over starts."""
    async with AsyncSessionLocal() as db:
        match = (await db.execute(select(Match).where(Match.id == match_id))).scalar_one_or_none()
        if not match or match.status != "live":
            return
        balls = [b for b in await engine.balls(db, match) if b.innings == match.current_innings]
        legal, wickets = (balls[-1].legal_balls_total, balls[-1].score_wickets) if balls else (0, 0)
        over = legal // 6 + 1
        if (balls and (legal % 6 or not balls[-1].is_legal)) or over > match.overs_per_innings:
            return  # mid-over
        if not _ids:
            _ids.update({email: uid for uid, email in (await db.execute(select(User.id, User.email).where(User.is_bot.is_(True)))).all()})
        left = match.overs_per_innings * 6 - legal
        expected = runs_to_come(left, 10 - wickets)[0] - runs_to_come(left - 6, 10 - wickets)[0]
        picks = {"bot.steady@krikbuzz.live": "6-10", "bot.fireworks@krikbuzz.live": "11+", "bot.model@krikbuzz.live": runs_to_bucket(round(expected))}
        have = set((await db.execute(select(Prediction.user_id).where(
            Prediction.match_id == match.id, Prediction.loop_number == match.loop_number, Prediction.innings == match.current_innings,
            Prediction.over == over, Prediction.user_id.in_(list(_ids.values()) or [0]),
        ))).scalars().all())
        for email, uid in _ids.items():
            if uid not in have:
                db.add(Prediction(match_id=match.id, loop_number=match.loop_number, user_id=uid, innings=match.current_innings, over=over, bucket=picks[email]))
        try:
            await db.commit()
        except Exception as exc:  # another instance got there first
            logger.debug("Bot picks skipped: %s", exc)
