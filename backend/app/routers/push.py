from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth import get_current_user_optional
from ..database import get_db
from ..models import PushSubscription, User
from ..push_service import is_push_endpoint, push_service
from ..schemas import PushSubscribeRequest, PushUnsubscribeRequest

router = APIRouter(prefix="/api/push", tags=["push"])


@router.get("/public-key")
async def get_public_key():
    return push_service.get_public_key()


@router.post("/subscribe")
async def subscribe(
    payload: PushSubscribeRequest,
    user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    if not is_push_endpoint(payload.endpoint):
        raise HTTPException(422, "That is not a browser push address.")
    existing = (
        await db.execute(select(PushSubscription).where(PushSubscription.endpoint == payload.endpoint))
    ).scalar_one_or_none()
    if existing:
        existing.match_id = payload.match_id
        existing.p256dh = payload.keys.p256dh
        existing.auth = payload.keys.auth
        existing.kinds = ",".join(payload.kinds)
        if user:
            existing.user_id = user.id
    else:
        db.add(
            PushSubscription(
                match_id=payload.match_id,
                user_id=user.id if user else None,
                endpoint=payload.endpoint,
                p256dh=payload.keys.p256dh,
                auth=payload.keys.auth,
                kinds=",".join(payload.kinds),
            )
        )
    await db.commit()
    return {"status": "subscribed", "match_id": payload.match_id}


@router.post("/unsubscribe")
async def unsubscribe(payload: PushUnsubscribeRequest, db: AsyncSession = Depends(get_db)):
    await db.execute(delete(PushSubscription).where(PushSubscription.endpoint == payload.endpoint))
    await db.commit()
    return {"status": "unsubscribed"}
