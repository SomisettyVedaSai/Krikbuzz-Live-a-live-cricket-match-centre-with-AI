from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..analyst import Analyst, ask
from ..database import get_db
from ..engine import engine
from ..models import Ball
from ..rate_limit import rate_limiter
from ..rules import GLOSSARY, explain_ball
from ..schemas import AskRequest, AskResponse
from ..stats_engine import serialize_ball
from .matches import get_match_or_404

router = APIRouter(prefix="/api/matches", tags=["ask"])


@router.post("/{match_id}/ask", response_model=AskResponse)
async def ask_match(match_id: str, payload: AskRequest, request: Request, db: AsyncSession = Depends(get_db)):
    """M6b: answers computed from stored balls. Refuses what the data cannot answer."""
    match = await get_match_or_404(db, match_id)
    ip = request.client.host if request.client else "unknown"
    ok, wait = await rate_limiter.check(f"ask:{ip}", 30, 60)
    if not ok:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, f"That's a lot of questions. Try again in {wait} seconds.", headers={"Retry-After": str(wait)})
    return AskResponse(**await ask(match, await engine.balls(db, match), payload.question))


@router.get("/{match_id}/ask/suggestions")
async def suggestions(match_id: str, db: AsyncSession = Depends(get_db)):
    match = await get_match_or_404(db, match_id)
    return {"suggestions": Analyst(match, await engine.balls(db, match)).suggestions()}


@router.get("/{match_id}/explain")
async def explain(match_id: str, seq: int = Query(..., ge=1), db: AsyncSession = Depends(get_db)):
    """What happened on one ball, in plain language, with the rule behind it."""
    match = await get_match_or_404(db, match_id)
    ball = (await db.execute(select(Ball).where(Ball.match_id == match_id, Ball.seq == seq))).scalar_one_or_none()
    if not ball:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That ball is no longer stored.")
    return explain_ball(serialize_ball(ball), match.mode)


rules_router = APIRouter(prefix="/api/rules", tags=["ask"])


@rules_router.get("")
async def glossary():
    return {"terms": [{"term": k, **v} for k, v in GLOSSARY.items()]}
