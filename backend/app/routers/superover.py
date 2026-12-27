"""Super Over: play six balls against the server.

Each ball is decided once. The update carries the ball number it expects, so two taps, two tabs or two servers
cannot play the same ball twice.
"""

import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from .. import superover as rules
from ..auth import get_current_user_optional
from ..config import get_settings
from ..database import get_db
from ..models import SuperOverGame, User
from ..rate_limit import rate_limiter
from ..schemas import SuperOverStart, SuperOverSwing

router = APIRouter(prefix="/api/superover", tags=["super over"])
IST = timezone(timedelta(hours=5, minutes=30))


def today() -> str:
    return datetime.now(IST).date().isoformat()


def _view(g: SuperOverGame) -> Dict[str, Any]:
    balls = json.loads(g.balls_json)
    live = g.status == "live"
    return {
        "id": g.id, "mode": g.mode, "day": g.day, "level": g.level, "target": g.target, "runs": g.runs, "wickets": g.wickets, "balls_left": rules.BALLS - g.ball_count,
        "status": g.status, "batter": "You", "balls": balls, "last": balls[-1] if balls else None, "next": rules.bowl(g.seed, g.ball_count + 1, g.level) if live else None, "ranked": g.user_id is not None,
    }


async def _limit(request: Request, user: Optional[User]) -> None:
    who = f"u{user.id}" if user else f"ip{request.client.host if request.client else 0}"
    # Guests behind one campus or office address share a limit, so theirs is higher
    ok, wait = await rate_limiter.check(f"superover:{who}", 60 if user else 300, 60)
    if not ok:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, f"Take a breather. Play again in {wait} seconds.", headers={"Retry-After": str(wait)})


@router.post("", status_code=status.HTTP_201_CREATED)
async def start(payload: SuperOverStart, request: Request, user: Optional[User] = Depends(get_current_user_optional), db: AsyncSession = Depends(get_db)):
    """A new game. `after` is the ladder game just won: the next one is a level harder."""
    await _limit(request, user)
    level, gid = 1, uuid.uuid4().hex
    if payload.mode == "ladder" and payload.after:
        prev = await db.get(SuperOverGame, payload.after)
        if prev and prev.mode == "ladder" and prev.status == "won" and prev.user_id == (user.id if user else None):
            level = prev.level + 1
    day = today()
    seed = rules.seed_for(get_settings().secret_key, f"daily:{day}" if payload.mode == "daily" else gid)
    level = 4 if payload.mode == "daily" else level
    game = SuperOverGame(id=gid, user_id=user.id if user else None, mode=payload.mode, day=day, level=level, seed=seed, target=rules.target_for(payload.mode, level, seed), balls_json="[]", runs=0, wickets=0, ball_count=0, status="live")
    db.add(game)
    await db.commit()
    return _view(game)


@router.post("/{game_id}/swing")
async def play(game_id: str, payload: SuperOverSwing, request: Request, user: Optional[User] = Depends(get_current_user_optional), db: AsyncSession = Depends(get_db)):
    await _limit(request, user)
    g = await db.get(SuperOverGame, game_id)
    if not g or g.user_id != (user.id if user else None):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That game isn't yours, or it's gone. Start a new one.")
    if g.status != "live" or payload.ball != g.ball_count + 1:
        return _view(g)  # already played: say what happened, change nothing
    ball = rules.swing(g.seed, rules.bowl(g.seed, payload.ball, g.level), payload.angle, payload.lofted, payload.offset_ms)
    runs, wickets = g.runs + ball["runs"], g.wickets + (ball["wicket"] is not None)
    # Ladder ends at the target. The daily over is played out, because it is ranked by runs
    over = wickets >= rules.WICKETS or payload.ball >= rules.BALLS or (g.mode == "ladder" and runs >= g.target)
    state = ("won" if runs >= g.target else "lost") if over else "live"
    await db.execute(update(SuperOverGame).where(SuperOverGame.id == g.id, SuperOverGame.ball_count == payload.ball - 1).values(
        runs=runs, wickets=wickets, ball_count=payload.ball, status=state, balls_json=json.dumps(json.loads(g.balls_json) + [ball])).execution_options(synchronize_session=False))
    await db.commit()
    await db.refresh(g)  # whoever got there first, this is the ball that counted
    return _view(g)


@router.get("/leaderboard")
async def leaderboard(mode: str = Query(default="daily", pattern="^(daily|ladder)$"), user: Optional[User] = Depends(get_current_user_optional), db: AsyncSession = Depends(get_db)):
    """Daily: each fan's first finished try today. Ladder: the highest level each fan has won."""
    G, day = SuperOverGame, today()
    if mode == "daily":
        first = select(func.min(G.created_at).label("at"), G.user_id.label("uid")).where(G.mode == "daily", G.day == day, G.status != "live", G.user_id.is_not(None)).group_by(G.user_id).subquery()
        stmt = select(G, User.name).join(first, (first.c.uid == G.user_id) & (first.c.at == G.created_at)).join(User, User.id == G.user_id).where(G.mode == "daily").order_by(G.runs.desc(), G.wickets, G.created_at).limit(20)
        rows = (await db.execute(stmt)).all()
    else:
        stmt = select(G, User.name).join(User, User.id == G.user_id).where(G.mode == "ladder", G.status == "won").order_by(G.level.desc(), G.ball_count, G.created_at).limit(400)
        seen, rows = set(), []
        for g, name in (await db.execute(stmt)).all():
            if g.user_id not in seen:
                seen.add(g.user_id)
                rows.append((g, name))
        rows = rows[:20]
    return {"mode": mode, "day": day, "leaderboard": [
        {"rank": i, "name": name, "you": bool(user and user.id == g.user_id), "level": g.level, "runs": g.runs, "balls": g.ball_count, "won": g.status == "won"} for i, (g, name) in enumerate(rows, 1)]}
