import asyncio
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth import get_current_user_optional
from ..database import get_db
from ..models import PushSubscription, User
from ..push_service import WEBPUSH_AVAILABLE, is_push_endpoint, push_service
from ..rate_limit import rate_limiter
from ..schemas import PushSubscribeRequest, PushTestRequest, PushUnsubscribeRequest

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


@router.post("/test")
async def send_test_alert(payload: PushTestRequest, request: Request, db: AsyncSession = Depends(get_db)):
    """Sends a real signed Web Push notification to this device's saved subscription."""
    if not is_push_endpoint(payload.endpoint):
        raise HTTPException(422, "That is not a browser push address.")
    ip = request.client.host if request.client else "unknown"
    ok, wait = await rate_limiter.check(f"push-test:{ip}", 3, 60)
    if not ok:
        raise HTTPException(429, f"Please wait {wait} seconds before sending another test alert.", headers={"Retry-After": str(wait)})
    if not (WEBPUSH_AVAILABLE and push_service.public_key and push_service.private_key):
        raise HTTPException(503, "Web Push is not available on this server.")
    sub = (
        await db.execute(select(PushSubscription).where(PushSubscription.endpoint == payload.endpoint))
    ).scalar_one_or_none()
    if not sub:
        raise HTTPException(404, "No active push subscription found for this device.")
    delivered = await asyncio.to_thread(push_service.send_test, sub, payload.match_id)
    if not delivered:
        await db.execute(delete(PushSubscription).where(PushSubscription.id == sub.id))
        await db.commit()
        raise HTTPException(410, "That push subscription has expired. Turn alerts off and back on.")
    return {"status": "sent", "match_id": payload.match_id}
