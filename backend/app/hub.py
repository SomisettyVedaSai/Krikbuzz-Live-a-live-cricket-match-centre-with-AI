"""Realtime WebSocket hub: ordered, gapless, duplicate-free, and scaled over Redis pub/sub.

The guarantee, and how it holds:

* A ball is committed to the database before it is broadcast, and `seq` rises by exactly 1 per match.
* A connecting client is registered FIRST in replay mode, so live events collect in `pending`.
  Then stored balls after `since` are queued, then `pending` is drained. The switch to live happens
  only at a moment when `pending` is empty, with no `await` in between, so nothing can slip through.
* In live mode a jump in `seq` (a message lost by Redis, say) sends that client back into replay
  mode, and the missing balls are read from the database before anything newer is sent.
* Every client has its own queue and writer task. A slow phone fills its own queue and is asked to
  reconnect from its last `seq`; it never delays anyone else.
* Each event is encoded to JSON once, whatever the size of the crowd.
"""

import asyncio
import json
import logging
import time
import uuid
from collections import defaultdict, deque
from typing import Any, Awaitable, Callable, Deque, Dict, List, Optional, Set, Tuple

from fastapi import WebSocket

from .config import get_settings

try:
    import redis.asyncio as aioredis
except ImportError:  # pragma: no cover - redis is in requirements.txt
    aioredis = None

logger = logging.getLogger(__name__)

QUEUE_LIMIT = 512
SEND_TIMEOUT = 10.0
CLOSE_TOO_SLOW = 4408
CHANNEL = "krikbuzz:match:"
PRESENCE = "krikbuzz:presence:"
LEADER_KEY = "krikbuzz:leader"

LoadBalls = Callable[[str, int], Awaitable[List[Dict[str, Any]]]]


class _Event:
    __slots__ = ("seq", "text", "born")

    def __init__(self, payload: Dict[str, Any], text: Optional[str] = None, born: Optional[float] = None) -> None:
        self.seq = int(payload.get("seq", 0)) if payload.get("type") == "ball" else 0
        self.text = text or json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
        self.born = born


class ClientConnection:
    def __init__(self, ws: WebSocket, match_id: str, replaying: bool, last_seq: int) -> None:
        self.ws = ws
        self.match_id = match_id
        self.replaying = replaying
        self.last_sent_seq = last_seq
        self.pending: Deque[_Event] = deque()
        self.queue: "asyncio.Queue[_Event]" = asyncio.Queue(maxsize=QUEUE_LIMIT)
        self.closed = False
        self.writer: Optional[asyncio.Task] = None

    async def put(self, event: _Event) -> None:
        """Waits for room. Used while replaying, where back-pressure is wanted."""
        while not self.closed:
            try:
                await asyncio.wait_for(self.queue.put(event), timeout=SEND_TIMEOUT)
                return
            except asyncio.TimeoutError:
                self.closed = True


class RealtimeHub:
    def __init__(self) -> None:
        self._settings = get_settings()
        self._clients: Dict[str, Set[ClientConnection]] = defaultdict(set)
        self._tasks: Set[asyncio.Task] = set()
        self._redis = None
        self._listening = False
        self._stopping = False
        self._leader_token = uuid.uuid4().hex
        self._remote_viewers: Dict[str, int] = {}
        self._latencies: Deque[float] = deque(maxlen=4000)
        self.redis_connected = False
        self.instance_id = self._settings.instance_id
        self.total_broadcasts = 0
        self.dropped_slow = 0
        self.gap_repairs = 0
        self.load_balls: Optional[LoadBalls] = None

    # ---------- lifecycle ----------
    async def start(self) -> None:
        self._stopping = False
        url = self._settings.redis_url.strip()
        if not url or aioredis is None:
            logger.info("Hub [%s] runs in memory. Set REDIS_URL to share events between instances.", self.instance_id)
            return
        self._redis = aioredis.from_url(url, decode_responses=True, health_check_interval=15, socket_connect_timeout=3)
        self._spawn(self._listen_forever())
        self._spawn(self._presence_loop())
        for _ in range(30):  # give Redis a moment, then carry on without it
            if self.redis_connected:
                break
            await asyncio.sleep(0.1)

    async def stop(self) -> None:
        self._stopping = True
        for conn in [c for group in self._clients.values() for c in group]:
            self.unregister(conn)
        for task in list(self._tasks):
            task.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        if self._redis is not None:
            try:
                await self._redis.eval(_RELEASE_LUA, 1, LEADER_KEY, self._leader_token)
                await self._redis.delete(PRESENCE + self.instance_id)
                await self._redis.aclose()
            except Exception:
                pass
        self.redis_connected = False

    def _spawn(self, coro) -> asyncio.Task:
        task = asyncio.create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return task

    # ---------- Redis ----------
    async def _listen_forever(self) -> None:
        """Subscribes, and re-subscribes after any Redis failure."""
        delay = 0.5
        while not self._stopping:
            pubsub = self._redis.pubsub()
            try:
                await pubsub.psubscribe(f"{CHANNEL}*")
                self._listening = self.redis_connected = True
                delay = 0.5
                logger.info("Hub [%s] joined Redis pub/sub.", self.instance_id)
                async for message in pubsub.listen():
                    if message.get("type") == "pmessage":
                        envelope = json.loads(message["data"])
                        self._fanout(message["channel"][len(CHANNEL):], _Event(envelope["head"], envelope["text"], self._born(envelope)))
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("Redis pub/sub lost (%s). Local delivery continues; retrying.", exc)
            finally:
                self._listening = self.redis_connected = False
                try:
                    await pubsub.aclose()
                except Exception:
                    pass
            await asyncio.sleep(delay)
            delay = min(delay * 2, 8.0)

    @staticmethod
    def _born(envelope: Dict[str, Any]) -> float:
        # Wall clocks are only comparable enough for telemetry
        return time.perf_counter() - max(0.0, time.time() - envelope["ts"])

    async def _presence_loop(self) -> None:
        while True:
            try:
                await self._redis.set(PRESENCE + self.instance_id, json.dumps(self._local_viewers()), ex=15)
                totals: Dict[str, int] = defaultdict(int)
                async for key in self._redis.scan_iter(PRESENCE + "*"):
                    if key != PRESENCE + self.instance_id:
                        for match_id, n in json.loads(await self._redis.get(key) or "{}").items():
                            totals[match_id] += n
                self._remote_viewers = dict(totals)
            except asyncio.CancelledError:
                raise
            except Exception:
                self._remote_viewers = {}
            await asyncio.sleep(4)

    async def is_leader(self) -> bool:
        """One instance bowls the balls. If it dies, another takes over within about five seconds."""
        if self._redis is None:
            return True
        try:
            return bool(await self._redis.eval(_LEADER_LUA, 1, LEADER_KEY, self._leader_token, 5000))
        except Exception:
            return False  # without Redis nobody can prove they are alone, so nobody bowls

    def get_redis_client(self):
        return self._redis if self.redis_connected else None

    # ---------- clients ----------
    def register(self, ws: WebSocket, match_id: str, start_replaying: bool = False, initial_seq: int = 0) -> ClientConnection:
        conn = ClientConnection(ws, match_id, start_replaying, initial_seq)
        conn.writer = self._spawn(self._write_loop(conn))
        self._clients[match_id].add(conn)
        return conn

    def unregister(self, conn: ClientConnection) -> None:
        conn.closed = True
        if conn.writer and conn.writer is not asyncio.current_task():
            conn.writer.cancel()
        group = self._clients.get(conn.match_id)
        if group:
            group.discard(conn)
            if not group:
                self._clients.pop(conn.match_id, None)

    async def _write_loop(self, conn: ClientConnection) -> None:
        try:
            while not conn.closed:
                event = await conn.queue.get()
                await asyncio.wait_for(conn.ws.send_text(event.text), timeout=SEND_TIMEOUT)
                if event.seq and event.born is not None:
                    self._latencies.append((time.perf_counter() - event.born) * 1000.0)
        except asyncio.CancelledError:
            raise
        except Exception:
            self.unregister(conn)

    async def send(self, conn: ClientConnection, payload: Dict[str, Any]) -> None:
        """A message for one client, in order with everything else it receives."""
        await conn.put(_Event(payload))

    async def finish_replay_and_flush(self, conn: ClientConnection, replayed_balls: List[Dict[str, Any]]) -> int:
        """Queues stored balls, then whatever arrived meanwhile, then goes live. Returns how many were replayed."""
        count = 0
        for ball in replayed_balls:
            seq = int(ball["seq"])
            if seq > conn.last_sent_seq:
                conn.last_sent_seq = seq
                count += 1
                await conn.put(_Event({"type": "ball", **ball, "replayed": True}))
        while not conn.closed:
            if not conn.pending:
                conn.replaying = False  # no await since the check: nothing can arrive in between
                break
            event = conn.pending.popleft()
            if event.seq:
                if event.seq <= conn.last_sent_seq:
                    continue
                conn.last_sent_seq = event.seq
            await conn.put(event)
        return count

    async def _repair_gap(self, conn: ClientConnection) -> None:
        self.gap_repairs += 1
        balls = await self.load_balls(conn.match_id, conn.last_sent_seq) if self.load_balls else []
        await self.finish_replay_and_flush(conn, balls)

    # ---------- broadcast ----------
    async def broadcast(self, match_id: str, payload: Dict[str, Any]) -> None:
        payload.setdefault("instance_id", self.instance_id)
        payload.setdefault("server_ts_ms", int(time.time() * 1000))
        event = _Event(payload, born=time.perf_counter())
        if self._redis is not None and self.redis_connected:
            head = {"type": payload.get("type"), "seq": payload.get("seq", 0)}
            try:
                await self._redis.publish(CHANNEL + match_id, json.dumps({"head": head, "text": event.text, "ts": time.time()}))
                if self._listening:
                    return  # it comes back to this instance through the subscription
            except Exception as exc:
                logger.warning("Redis publish failed (%s). Delivering locally.", exc)
        self._fanout(match_id, event)

    def _fanout(self, match_id: str, event: _Event) -> None:
        """Hands one encoded event to every client's queue. Never awaits, so order is preserved."""
        self.total_broadcasts += 1
        for conn in list(self._clients.get(match_id, ())):
            if conn.closed:
                self.unregister(conn)
                continue
            if conn.replaying:
                conn.pending.append(event)
                continue
            if event.seq:
                if event.seq <= conn.last_sent_seq:
                    continue
                if conn.last_sent_seq and event.seq > conn.last_sent_seq + 1:
                    conn.replaying = True
                    conn.pending.append(event)
                    self._spawn(self._repair_gap(conn))
                    continue
            try:
                conn.queue.put_nowait(event)
                if event.seq:
                    conn.last_sent_seq = event.seq
            except asyncio.QueueFull:
                self.dropped_slow += 1
                self._spawn(self._close_slow(conn))

    async def _close_slow(self, conn: ClientConnection) -> None:
        self.unregister(conn)
        try:
            await asyncio.wait_for(conn.ws.close(code=CLOSE_TOO_SLOW, reason="Too slow, reconnect with since"), timeout=2)
        except Exception:
            pass

    # ---------- telemetry ----------
    def _local_viewers(self) -> Dict[str, int]:
        return {match_id: len(group) for match_id, group in self._clients.items()}

    def viewers(self, match_id: str) -> int:
        return len(self._clients.get(match_id, ())) + self._remote_viewers.get(match_id, 0)

    def stats(self) -> Dict[str, Any]:
        local = self._local_viewers()
        lat = sorted(self._latencies)
        pick: Callable[[float], Optional[float]] = lambda q: round(lat[min(len(lat) - 1, int(len(lat) * q))], 2) if lat else None
        return {
            "instance_id": self.instance_id,
            "mode": "redis-pubsub" if self.redis_connected else "in-memory",
            "redis_connected": self.redis_connected,
            "total_clients": sum(local.values()),
            "clients_by_match": local,
            "viewers_all_instances": {m: self.viewers(m) for m in set(local) | set(self._remote_viewers)},
            "total_broadcasts": self.total_broadcasts,
            "delivery_samples": len(lat),
            "delivery_p50_ms": pick(0.5),
            "delivery_p95_ms": pick(0.95),
            "last_fanout_ms": pick(0.5) or 0.0,
            "max_fanout_ms": round(lat[-1], 2) if lat else 0.0,
            "slow_clients_dropped": self.dropped_slow,
            "gaps_repaired": self.gap_repairs,
        }


_LEADER_LUA = """
local cur = redis.call('GET', KEYS[1])
if not cur or cur == ARGV[1] then redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2]); return 1 end
return 0
"""
_RELEASE_LUA = "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0"

hub = RealtimeHub()
