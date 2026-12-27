from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..ai_service import moderate_chat_message
from ..auth import get_current_user
from ..config import get_settings
from ..database import get_db
from ..hub import hub
from ..models import ChatMessage, Match, User
from ..rate_limit import rate_limiter
from ..schemas import ChatRequest

router = APIRouter(prefix="/api/matches", tags=["chat"])


@router.get("/{match_id}/chat")
async def get_chat_history(
    match_id: str,
    limit: int = Query(default=50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
):
    match = (await db.execute(select(Match).where(Match.id == match_id))).scalar_one_or_none()
    if not match:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found.")

    rows = list(
        (
            await db.execute(
                select(ChatMessage)
                .where(ChatMessage.match_id == match_id)
                .order_by(ChatMessage.created_at.desc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    rows.reverse()
    return {
        "match_id": match_id,
        "messages": [
            {
                "id": m.id,
                "user_id": m.user_id,
                "user_name": m.user_name,
                "user_role": m.user_role,
                "text": m.text,
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in rows
        ],
    }


@router.post("/{match_id}/chat", status_code=status.HTTP_201_CREATED)
async def post_chat_message(
    match_id: str,
    payload: ChatRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """M5: Realtime chat with 5 msg / 10s rate limit (429) & AI abuse moderation (422)."""
    match = (await db.execute(select(Match).where(Match.id == match_id))).scalar_one_or_none()
    if not match:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found.")

    settings = get_settings()
    allowed_rl, retry_after = await rate_limiter.check(
        key=f"chat:{match_id}:{user.id}",
        max_events=settings.chat_rate_limit_max,
        window_seconds=settings.chat_rate_limit_window_seconds,
    )
    if not allowed_rl:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Rate limit exceeded ({settings.chat_rate_limit_max} messages per {settings.chat_rate_limit_window_seconds}s). Wait {retry_after}s.",
            headers={"Retry-After": str(retry_after)},
        )

    is_clean, reason, provider = await moderate_chat_message(payload.text)
    if not is_clean:
        raise HTTPException(
            status_code=422,
            detail=reason or "Message blocked by moderation.",
        )

    msg = ChatMessage(
        match_id=match_id,
        user_id=user.id,
        user_name=user.name,
        user_role=user.role,
        text=payload.text,
    )
    db.add(msg)
    await db.commit()
    await db.refresh(msg)

    msg_out = {
        "id": msg.id,
        "match_id": match_id,
        "user_id": msg.user_id,
        "user_name": msg.user_name,
        "user_role": msg.user_role,
        "text": msg.text,
        "created_at": msg.created_at.isoformat() if msg.created_at else None,
        "moderation_provider": provider,
    }
    await hub.broadcast(match_id, {"type": "chat", **msg_out})
    return msg_out
