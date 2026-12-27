"""Free-tier LLM router: several providers, strict daily budgets, never required.

Free plans are small (Groq: 100 requests per model per day, OpenRouter: 50 per day, checked 26 Dec 2026),
so every call names a purpose and low-value purposes stop early. A fan's question can still be answered
after commentary has used its share. When nothing is available `generate` returns None and the caller
uses its deterministic path.
"""

import json
import logging
import re
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx

from .config import get_settings

logger = logging.getLogger(__name__)
logging.getLogger("httpx").setLevel(logging.WARNING)  # its INFO lines print full URLs, query keys included

# Share of a lane's daily budget each purpose may use up to
PURPOSE_CEILING = {"ask": 1.0, "moderate": 0.9, "summary": 0.8, "phrasebook": 0.7, "commentary": 0.55}


@dataclass
class Lane:
    """One model at one provider, with its own free quota."""

    name: str
    model: str
    configured: bool
    per_day: int
    per_minute: int
    used_today: int = 0
    day: str = ""
    recent: List[float] = field(default_factory=list)
    cooldown_until: float = 0.0
    errors: int = 0
    last_latency_ms: int = 0
    last_error: str = ""


def today() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def extract_json(text: str) -> Optional[Any]:
    """Free models often wrap JSON in prose or fences."""
    for candidate in (text, *re.findall(r"```(?:json)?\s*(.*?)```", text, re.S), *re.findall(r"(\{.*\}|\[.*\])", text, re.S)):
        try:
            return json.loads(candidate)
        except (ValueError, TypeError):
            continue
    return None


class FreeLLMRouter:
    def __init__(self) -> None:
        s = self._settings = get_settings()
        self._client: Optional[httpx.AsyncClient] = None
        groq = bool(s.groq_api_key.strip())
        self.lanes: Dict[str, Lane] = {
            "groq": Lane("groq", s.groq_model, groq, s.groq_daily_limit, 9),
            "groq-small": Lane("groq-small", s.groq_fallback_model, groq and bool(s.groq_fallback_model.strip()), s.groq_daily_limit, 9),
            "gemini": Lane("gemini", s.gemini_model, bool(s.gemini_api_key.strip()), s.gemini_daily_limit, 10),
            "openrouter": Lane("openrouter", s.openrouter_model, bool(s.openrouter_api_key.strip()), s.openrouter_daily_limit, 15),
            "openai_compat": Lane("openai_compat", s.openai_compat_model or "default", bool(s.openai_compat_base_url.strip()), s.openai_compat_daily_limit, 30),
        }
        self._loaded = False

    # ---------- budget ----------
    def configured_providers(self) -> List[str]:
        return [k for k, lane in self.lanes.items() if lane.configured]

    def _open(self, lane: Lane, purpose: str) -> bool:
        now, day = time.monotonic(), today()
        if lane.day != day:
            lane.day, lane.used_today = day, 0
        lane.recent = [t for t in lane.recent if t > now - 60]
        return (lane.configured and now >= lane.cooldown_until and len(lane.recent) < lane.per_minute
                and lane.used_today < lane.per_day * PURPOSE_CEILING.get(purpose, 0.5))

    def can_spend(self, purpose: str) -> bool:
        return any(self._open(lane, purpose) for lane in self.lanes.values())

    async def load_usage(self) -> None:
        """A restart must not forget how much of today's quota is gone."""
        from . import store

        saved = await store.get_json("llm_usage") or {}
        if saved.get("day") == today():
            for name, used in saved.get("used", {}).items():
                if name in self.lanes:
                    self.lanes[name].day, self.lanes[name].used_today = today(), used
        self._loaded = True

    async def _save_usage(self) -> None:
        from . import store

        if self._loaded:
            await store.put_json("llm_usage", {"day": today(), "used": {n: lane.used_today for n, lane in self.lanes.items() if lane.used_today}})

    def telemetry(self) -> Dict[str, Any]:
        return {
            "configured_count": len(self.configured_providers()),
            "fallback_mode": "deterministic, grounded in stored balls",
            "providers": [{
                "name": lane.name, "configured": lane.configured, "available": self._open(lane, "ask"), "model": lane.model,
                "calls": lane.used_today if lane.day == today() else 0, "daily_limit": lane.per_day, "errors": lane.errors,
                "last_latency_ms": lane.last_latency_ms, "cooldown_sec": max(0, int(lane.cooldown_until - time.monotonic())), "last_error": lane.last_error[:120],
            } for lane in self.lanes.values()],
        }

    # ---------- calls ----------
    def _http(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(timeout=httpx.Timeout(20.0, connect=4.0))
        return self._client

    async def close(self) -> None:
        if self._client and not self._client.is_closed:
            await self._client.aclose()

    async def generate(
        self, system_prompt: str, user_prompt: str, purpose: str = "ask", max_tokens: int = 300,
        temperature: float = 0.2, json_mode: bool = False, timeout_sec: float = 8.0,
    ) -> Optional[Tuple[str, str, int]]:
        """Tries each lane with budget left. Returns (text, lane name, milliseconds) or None."""
        for lane in self.lanes.values():
            if not self._open(lane, purpose):
                continue
            started = time.perf_counter()
            lane.used_today += 1
            lane.recent.append(time.monotonic())
            try:
                call = self._gemini if lane.name == "gemini" else self._openai_style
                text = (await call(lane, system_prompt, user_prompt, max_tokens, temperature, json_mode, timeout_sec) or "").strip()
                lane.last_latency_ms = int((time.perf_counter() - started) * 1000)
                if text:
                    lane.last_error = ""
                    return text, lane.name, lane.last_latency_ms
                lane.errors += 1
                lane.last_error = "empty reply"
            except httpx.HTTPStatusError as exc:
                code = exc.response.status_code
                lane.errors += 1
                lane.last_error = f"HTTP {code}"
                lane.cooldown_until = time.monotonic() + self._cooldown(exc.response)
                logger.warning("LLM lane %s answered HTTP %s; trying the next one.", lane.name, code)
            except Exception as exc:
                lane.errors += 1
                lane.last_error = type(exc).__name__  # the message may contain a URL
                lane.cooldown_until = time.monotonic() + 10
                logger.warning("LLM lane %s failed (%s); trying the next one.", lane.name, type(exc).__name__)
            finally:
                try:
                    await self._save_usage()
                except Exception:
                    logger.debug("Could not save LLM usage", exc_info=True)
        return None

    @staticmethod
    def _cooldown(resp: httpx.Response) -> float:
        if resp.status_code == 429:
            try:
                return min(3600.0, max(5.0, float(resp.headers.get("retry-after", 30))))
            except ValueError:
                return 30.0
        return 900.0 if resp.status_code in (400, 401, 403, 404) else 15.0  # bad key or retired model: stop asking

    async def _openai_style(self, lane: Lane, system: str, user: str, max_tokens: int, temperature: float, json_mode: bool, timeout: float) -> str:
        s = self._settings
        url, key = {
            "groq": ("https://api.groq.com/openai/v1/chat/completions", s.groq_api_key),
            "groq-small": ("https://api.groq.com/openai/v1/chat/completions", s.groq_api_key),
            "openrouter": ("https://openrouter.ai/api/v1/chat/completions", s.openrouter_api_key),
        }.get(lane.name, (s.openai_compat_base_url.rstrip("/").removesuffix("/chat/completions") + "/chat/completions", s.openai_compat_api_key))
        body: Dict[str, Any] = {
            "model": lane.model, "temperature": temperature, "max_tokens": max_tokens,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        }
        if "gpt-oss" in lane.model:  # reasoning model: its thinking counts against the token limit
            body.update(reasoning_effort="low", max_tokens=max_tokens + 500)
        if lane.name == "openrouter":
            body["max_tokens"] = max_tokens + 500  # the free router may pick a reasoning model
        elif json_mode:
            body["response_format"] = {"type": "json_object"}
        headers = {"Authorization": f"Bearer {key.strip()}"} if key.strip() else {}
        resp = await self._http().post(url, json=body, headers=headers, timeout=timeout)
        resp.raise_for_status()
        return resp.json()["choices"][0]["message"].get("content") or ""

    async def _gemini(self, lane: Lane, system: str, user: str, max_tokens: int, temperature: float, json_mode: bool, timeout: float) -> str:
        cfg: Dict[str, Any] = {"maxOutputTokens": max_tokens + 500, "temperature": temperature}
        if json_mode:
            cfg["responseMimeType"] = "application/json"
        resp = await self._http().post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{lane.model}:generateContent",
            headers={"x-goog-api-key": self._settings.gemini_api_key.strip()},  # never in the URL, where logs would keep it
            json={"systemInstruction": {"parts": [{"text": system}]}, "contents": [{"role": "user", "parts": [{"text": user}]}], "generationConfig": cfg},
            timeout=timeout,
        )
        resp.raise_for_status()
        parts = ((resp.json().get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
        return "".join(p.get("text", "") for p in parts if not p.get("thought"))


llm_router = FreeLLMRouter()
