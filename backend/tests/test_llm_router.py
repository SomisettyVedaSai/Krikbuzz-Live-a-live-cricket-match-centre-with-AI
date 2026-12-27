"""Free tiers are small. The router must stay inside them and never need them."""

import json

import httpx
import pytest

from app.llm_router import FreeLLMRouter


def _router(handler, **keys):
    r = FreeLLMRouter()
    for name, lane in r.lanes.items():
        lane.configured = name in keys.get("lanes", ("groq", "groq-small", "gemini", "openrouter"))
    r._settings = r._settings.model_copy(update={"groq_api_key": "k-groq", "gemini_api_key": "k-gem", "openrouter_api_key": "k-or"})
    r._client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return r


reply = lambda text: httpx.Response(200, json={"choices": [{"message": {"content": text}}]})


@pytest.mark.asyncio
async def test_a_full_provider_is_skipped_and_rested(world):
    hits = []

    def handler(req):
        hits.append(req.url.host)
        if req.url.host == "api.groq.com":
            return httpx.Response(429, headers={"retry-after": "120"})
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "thinking", "thought": True}, {"text": "hello"}]}}]})

    r = _router(handler)
    assert (await r.generate("s", "u"))[:2] == ("hello", "gemini")
    assert hits == ["api.groq.com", "api.groq.com", "generativelanguage.googleapis.com"]
    hits.clear()
    await r.generate("s", "u")
    assert hits == ["generativelanguage.googleapis.com"], "a rested lane is not asked again"


@pytest.mark.asyncio
async def test_keys_never_travel_in_the_address(world):
    urls = []

    def handler(req):
        urls.append(str(req.url))
        return httpx.Response(500)

    r = _router(handler)
    assert await r.generate("s", "u") is None
    assert len(urls) == 4 and not any("k-" in u for u in urls)
    assert "k-" not in json.dumps(r.telemetry())


@pytest.mark.asyncio
async def test_commentary_leaves_room_for_questions(world):
    r = _router(lambda req: reply("ok"), lanes=("groq",))
    lane = r.lanes["groq"]
    lane.per_day, lane.per_minute = 20, 10**6
    spent = {"commentary": 0, "ask": 0}
    for purpose in ("commentary", "ask"):
        while await r.generate("s", "u", purpose=purpose):
            spent[purpose] += 1
    assert spent == {"commentary": 11, "ask": 9}


@pytest.mark.asyncio
async def test_a_restart_remembers_the_day(world):
    r = _router(lambda req: reply("ok"), lanes=("groq",))
    r._loaded = True
    await r.generate("s", "u")
    again = _router(lambda req: reply("ok"), lanes=("groq",))
    await again.load_usage()
    assert again.lanes["groq"].used_today >= 1


@pytest.mark.asyncio
async def test_with_no_keys_nothing_is_called(world):
    def handler(req):
        raise AssertionError("no call expected")

    assert await _router(handler, lanes=()).generate("s", "u") is None
