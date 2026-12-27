from fastapi import APIRouter

from ..hub import hub
from ..llm_router import llm_router
from ..providers.live import follower
from ..push_service import push_service

router = APIRouter(tags=["health"])


@router.get("/api/health")
async def health():
    return {
        "status": "ok",
        "service": "krikbuzz-live",
        "instance_id": hub.instance_id,
        "realtime_mode": "redis-pubsub" if hub.redis_connected else "in-memory",
        "ws_clients": hub.stats()["total_clients"],
        "llm_providers_configured": llm_router.configured_providers(),
    }


@router.get("/api/telemetry")
async def telemetry():
    """Live engineering telemetry for Judge Mode drawer."""
    return {
        "hub": hub.stats(),
        "llm": llm_router.telemetry(),
        "live_feeds": {p.key: {"configured": p.configured(), "poll_seconds": follower.poll_seconds(p)} for p in follower.providers},
        "push": push_service.get_public_key(),
    }
