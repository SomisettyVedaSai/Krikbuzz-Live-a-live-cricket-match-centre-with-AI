"""Web Push alerts for wickets, sixes and fours (VAPID via pywebpush)."""

import asyncio
import json
import logging
from typing import Dict, List, Optional
from urllib.parse import urlparse

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from .config import get_settings
from .models import PushSubscription
from . import store

logger = logging.getLogger(__name__)

try:
    import base64
    from cryptography.hazmat.primitives import serialization
    from py_vapid import Vapid
    from pywebpush import WebPushException, webpush

    WEBPUSH_AVAILABLE = True
except Exception:
    WEBPUSH_AVAILABLE = False
    Vapid = None
    WebPushException = Exception
    webpush = None


PUSH_HOSTS = ("fcm.googleapis.com", "push.services.mozilla.com", "notify.windows.com", "push.apple.com", "web.push.apple.com")


def is_push_endpoint(url: str) -> bool:
    """Only real browser push services. Otherwise anyone could make this server send requests to any address."""
    u = urlparse(url)
    return u.scheme == "https" and any(u.hostname == h or (u.hostname or "").endswith("." + h) for h in PUSH_HOSTS)


class PushService:
    def __init__(self) -> None:
        self._settings = get_settings()
        self.private_key: Optional[str] = self._settings.vapid_private_key or None
        self.public_key: Optional[str] = self._settings.vapid_public_key or None
        self.ephemeral: bool = False

    def _new_keys(self) -> None:
        vapid = Vapid()
        vapid.generate_keys()
        # pywebpush reads a raw base64url key. A PEM string makes it fail to sign.
        raw = vapid.private_key.private_numbers().private_value.to_bytes(32, "big")
        public = vapid.public_key.public_bytes(encoding=serialization.Encoding.X962, format=serialization.PublicFormat.UncompressedPoint)
        self.private_key = base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
        self.public_key = base64.urlsafe_b64encode(public).rstrip(b"=").decode()

    async def start(self) -> None:
        """Uses the keys in .env, else a pair generated once and kept in the database, so subscriptions survive restarts."""
        if (self.private_key and self.public_key) or not WEBPUSH_AVAILABLE:
            return
        saved = await store.get_json("vapid_keys")
        if saved:
            self.private_key, self.public_key = saved["private"], saved["public"]
        else:
            self._new_keys()
            await store.put_json("vapid_keys", {"private": self.private_key, "public": self.public_key})
        self.ephemeral = False

    def get_public_key(self) -> Dict[str, object]:
        return {
            "enabled": bool(self.public_key and self.private_key and WEBPUSH_AVAILABLE),
            "public_key": self.public_key or "",
            "ephemeral": self.ephemeral,
        }

    def _send_one(self, sub_info: dict, payload_str: str) -> bool:
        try:
            webpush(
                subscription_info=sub_info,
                data=payload_str,
                vapid_private_key=self.private_key,
                vapid_claims={"sub": self._settings.vapid_subject},
                ttl=30,
            )
            return True
        except WebPushException as exc:
            status_code = getattr(getattr(exc, "response", None), "status_code", None)
            if status_code in (404, 410):
                return False  # Expired subscription — delete it
            logger.debug("WebPush warning: %s", exc)
            return True
        except Exception as exc:
            logger.debug("WebPush send failed: %s", exc)
            return True

    def send_test(self, sub: PushSubscription, match_id: str) -> bool:
        """Sends one real VAPID-signed test notification to verify delivery on this device."""
        if not (WEBPUSH_AVAILABLE and self.private_key and self.public_key):
            return False
        info = {"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}}
        payload_str = json.dumps({
            "title": "Krikbuzz Live alerts are on",
            "body": "You will get notified here when wickets fall.",
            "data": {"matchId": match_id},
            "icon": "/icons/icon-192.png",
            "kind": "test",
        })
        return self._send_one(info, payload_str)

    async def notify(self, db_session_factory, match_id: str, kind: str, title: str, body: str, data: dict) -> int:
        """Sends to subscribers of this match who asked for this kind of event."""
        if not (WEBPUSH_AVAILABLE and self.private_key and self.public_key):
            return 0
        try:
            async with db_session_factory() as db:
                result = await db.execute(select(PushSubscription).where(PushSubscription.match_id == match_id))
                subs: List[PushSubscription] = [s for s in result.scalars().all() if kind in (s.kinds or "wicket").split(",")]
            if not subs:
                return 0

            payload_str = json.dumps({"title": title, "body": body, "data": data, "icon": "/icons/icon-192.png", "kind": kind})
            expired_ids: List[int] = []

            async def _dispatch(s: PushSubscription):
                info = {"endpoint": s.endpoint, "keys": {"p256dh": s.p256dh, "auth": s.auth}}
                ok = await asyncio.to_thread(self._send_one, info, payload_str)
                if not ok:
                    expired_ids.append(s.id)

            await asyncio.gather(*[_dispatch(s) for s in subs], return_exceptions=True)

            if expired_ids:
                async with db_session_factory() as db:
                    await db.execute(delete(PushSubscription).where(PushSubscription.id.in_(expired_ids)))
                    await db.commit()
            return len(subs) - len(expired_ids)
        except Exception as exc:
            logger.debug("notify error: %s", exc)
            return 0


push_service = PushService()
