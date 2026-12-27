"""Sliding-window rate limiter (M5: 5 chat messages per 10 seconds).

Atomic in Redis when several instances share the load, in memory otherwise.
"""

import math
import time
import uuid
from collections import deque
from typing import Deque, Dict, Tuple

from .hub import hub

_LUA = """
local now, window, limit = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
if redis.call('ZCARD', KEYS[1]) >= limit then
  return tostring(tonumber(redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')[2]) + window - now)
end
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], math.ceil(window * 1000) + 1000)
return '0'
"""


class SlidingWindowRateLimiter:
    def __init__(self) -> None:
        self._windows: Dict[str, Tuple[Deque[float], float]] = {}
        self._next_sweep = 0.0

    async def check(self, key: str, max_events: int = 5, window_seconds: float = 10) -> Tuple[bool, int]:
        """Returns (allowed, whole seconds to wait)."""
        now = time.time()
        redis_client = hub.get_redis_client()
        if redis_client is not None:
            try:
                wait = float(await redis_client.eval(_LUA, 1, f"krikbuzz:rl:{key}", now, window_seconds, max_events, f"{now}:{uuid.uuid4().hex[:8]}"))
                return wait <= 0, max(0, math.ceil(wait))
            except Exception:
                pass  # fall back to this instance's own window

        self._sweep(now)
        stamps, _ = self._windows.setdefault(key, (deque(), window_seconds))
        self._windows[key] = (stamps, window_seconds)
        while stamps and stamps[0] <= now - window_seconds:
            stamps.popleft()
        if len(stamps) >= max_events:
            return False, max(1, math.ceil(window_seconds - (now - stamps[0])))
        stamps.append(now)
        return True, 0

    def _sweep(self, now: float) -> None:
        """Forgets idle keys so memory does not grow with every visitor."""
        if now < self._next_sweep:
            return
        self._next_sweep = now + 60
        for key in [k for k, (s, w) in self._windows.items() if not s or s[-1] <= now - w]:
            del self._windows[key]


rate_limiter = SlidingWindowRateLimiter()
