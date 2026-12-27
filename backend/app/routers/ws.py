"""Realtime endpoint: /ws?matchId=<id>&since=<seq>."""

import json
import logging
import time
from typing import Optional

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from ..database import AsyncSessionLocal
from ..engine import load_balls_since
from ..hub import hub
from ..models import Match

logger = logging.getLogger(__name__)
router = APIRouter(tags=["websocket"])
ALLOWED_REACTIONS = {"🔥", "6️⃣", "⚡", "👏", "❤️", "💥", "😱", "🏏"}


@router.websocket("/ws")
async def match_websocket(
    ws: WebSocket,
    matchId: Optional[str] = Query(default=None),
    match_id: Optional[str] = Query(default=None),
    since: Optional[int] = Query(default=None),
):
    room = (matchId or match_id or "demo").strip() or "demo"
    await ws.accept()
    # Register before reading the database, so a ball bowled in between waits in `pending`.
    conn = hub.register(ws, room, start_replaying=True, initial_seq=max(0, since or 0))
    try:
        async with AsyncSessionLocal() as db:
            last_seq = (await db.execute(select(Match.last_seq).where(Match.id == room))).scalar_one_or_none()
        if last_seq is None:
            await ws.send_text(json.dumps({"type": "error", "message": f"Match '{room}' not found."}))
            await ws.close(code=1008)
            return
        if since is None:  # no cursor: start from now
            conn.last_sent_seq = last_seq
        elif since > last_seq:  # a cursor from another database would silence the feed for good
            conn.last_sent_seq = last_seq
        missed = await load_balls_since(room, conn.last_sent_seq) if since is not None else []
        await hub.send(conn, {
            "type": "connected", "match_id": room, "instance_id": hub.instance_id, "last_seq": last_seq, "replaying": since is not None,
            "replay_count": len(missed), "viewers": hub.viewers(room), "server_ts_ms": int(time.time() * 1000),
        })
        await hub.finish_replay_and_flush(conn, missed)

        tokens, refilled = 8.0, time.monotonic()  # reactions: 8 at once, then 2 a second, per connection
        while True:
            raw = await ws.receive_text()
            if len(raw) > 2000:
                continue
            try:
                msg = json.loads(raw)
                kind = msg.get("type")
            except (ValueError, AttributeError):
                continue
            if kind == "ping":
                await hub.send(conn, {"type": "pong", "client_ts_ms": msg.get("client_ts_ms"), "server_ts_ms": int(time.time() * 1000),
                                      "instance_id": hub.instance_id, "viewers": hub.viewers(room)})
            elif kind == "reaction" and msg.get("emoji") in ALLOWED_REACTIONS:
                now = time.monotonic()
                tokens, refilled = min(8.0, tokens + (now - refilled) * 2), now
                if tokens >= 1:
                    tokens -= 1
                    await hub.broadcast(room, {"type": "reaction", "match_id": room, "emoji": msg["emoji"]})
    except WebSocketDisconnect:
        pass
    except RuntimeError:
        pass  # the socket closed while we were writing
    except Exception:
        logger.exception("WebSocket for %s failed", room)
    finally:
        hub.unregister(conn)
