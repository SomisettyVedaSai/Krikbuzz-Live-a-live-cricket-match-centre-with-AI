"""Checks a site the way a judge would: from outside, with no account and nothing saved.

    pip install websockets
    python tools/check_live.py https://your-site.example

It walks through the contract in the brief, then watches the demo match and reconnects to it.
It makes one throwaway fan. Run tools/load_test.py for the 50-client test, and still open the link yourself in a
private window: this can't see what a page looks like.
"""

import asyncio
import json
import random
import re
import ssl
import sys
import time
import urllib.error
import urllib.request

import websockets

if len(sys.argv) != 2:
    sys.exit("Usage: python tools/check_live.py https://your-site.example")
BASE = sys.argv[1].rstrip("/")
WS = re.sub("^http", "ws", BASE)
passed, failed = 0, []


def call(path, body=None, token=None):
    req = urllib.request.Request(BASE + path, data=None if body is None else json.dumps(body).encode(), headers={"Content-Type": "application/json", "User-Agent": "krikbuzz-check", **({"Authorization": f"Bearer {token}"} if token else {})})
    try:
        with urllib.request.urlopen(req, timeout=75) as r:  # a sleeping free host can need a minute to wake
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def js(path, body=None, token=None):
    code, raw = call(path, body, token)
    try:
        return code, json.loads(raw)
    except ValueError:
        return code, {}


def check(name, ok, note=""):
    global passed
    print("ok   " if ok else "FAIL ", name, f"({note})" if note else "")
    if ok:
        passed += 1
    else:
        failed.append(name)


async def feed():
    opts = {"max_size": None, **({"ssl": ssl.create_default_context()} if WS.startswith("wss") else {})}
    seqs, at = [], []
    async with websockets.connect(f"{WS}/ws?matchId=demo&since=999999999", **opts) as ws:
        end = time.time() + 16
        while time.time() < end:
            try:
                m = json.loads(await asyncio.wait_for(ws.recv(), end - time.time()))
            except (asyncio.TimeoutError, ValueError):
                break
            if m.get("type") == "ball":
                seqs.append(m["seq"])
                at.append(time.time())
    gaps = [b - a for a, b in zip(at, at[1:])]
    check("demo match: a ball at least every 3 seconds", len(gaps) >= 4 and max(gaps) <= 3.3, f"{len(seqs)} balls, longest gap {max(gaps, default=0):.1f} s")
    if not seqs:
        return
    await asyncio.sleep(6)
    async with websockets.connect(f"{WS}/ws?matchId=demo&since={seqs[-1]}", **opts) as ws:
        got = []
        while len(got) < 4:
            m = json.loads(await asyncio.wait_for(ws.recv(), 12))
            if m.get("type") == "ball":
                got.append(m["seq"])
    check("coming back: every missed ball first, in order, none twice", got == list(range(seqs[-1] + 1, seqs[-1] + 5)), str(got))


t = time.time()
code, health = js("/api/health")
check("GET /api/health", code == 200 and health.get("status") == "ok", f"first answer in {time.time() - t:.1f} s")
code, page = call("/")
scripts = re.findall(rb'src="(/assets/[^"]+)"', page)
check("the web app opens without a login", code == 200 and bool(scripts) and call(scripts[0].decode())[0] == 200)
check("a shared link opens straight away", call("/m/demo/scorecard")[0] == 200)
check("secrets can't be downloaded", all(b"SECRET_KEY" not in call(p)[1] for p in ("/.env", "/..%2f.env", "/..%2f..%2f.env")))
who = {"email": f"check{random.randrange(10**10)}@example.com", "password": "check-123456", "name": "Live Check"}
code, me = js("/api/auth/signup", who)
token = me.get("token", "")
check("POST /api/auth/signup", code in (200, 201) and bool(token) and "user" in me)
check("POST /api/auth/login", bool(js("/api/auth/login", {k: who[k] for k in ("email", "password")})[1].get("token")))
code, listed = js("/api/matches")
demo = next((m for m in listed.get("matches", []) if m["id"] == "demo"), None)
check("GET /api/matches has the demo match", bool(demo))
balls = js("/api/matches/demo/balls?since=0")[1].get("balls", [])
later = js(f"/api/matches/demo/balls?since={balls[-3]['seq'] if len(balls) > 3 else 0}")[1].get("balls", [])
check("GET balls?since: only newer balls, in order", len(later) >= 2 and all(b["seq"] - a["seq"] == 1 for a, b in zip(later, later[1:])))
check("simulate is refused to a fan", js("/api/matches/demo/simulate", {"action": "bowl"}, token)[0] == 403)
code, now = js("/api/matches/demo")
if code == 200:
    s = now["score"]
    pick = {"innings": s["prediction_innings"], "over": s["next_open_over"] + 1, "bucket": "6-10"}
    first, again = js("/api/matches/demo/predictions", pick, token)[0], js("/api/matches/demo/predictions", pick, token)[0]
    check("a second pick for the same over is refused", first in (200, 201) and again == 409 or first == 409, f"{first}, then {again}")
check("GET leaderboard", isinstance(js("/api/matches/demo/leaderboard")[1].get("leaderboard"), list))
check("chat blocks abuse with 422", js("/api/matches/demo/chat", {"text": "you are a stupid idiot"}, token)[0] == 422)
codes = [js("/api/matches/demo/chat", {"text": f"Good over, number {i}"}, token)[0] for i in range(6)]
check("chat allows 5 in 10 seconds, then 429", 429 in codes and 201 in codes or 429 in codes and 200 in codes, str(codes))
answer = js("/api/matches/demo/ask", {"question": "Who is the top scorer?"}, token)[1]
check("ask answers from the match", bool(answer.get("answer")) and not answer.get("refused"), str(answer.get("answer"))[:90])
check("ask refuses what the data can't say", bool(js("/api/matches/demo/ask", {"question": "What is the weather in Paris?"}, token)[1].get("refused")))
code, game = js("/api/superover", {"mode": "daily"})
check("Super Over starts for a guest", code == 201 and bool(game.get("next")))
try:
    asyncio.run(feed())
except Exception as exc:
    check("WebSocket /ws", False, str(exc)[:160])

print(f"\n{passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
