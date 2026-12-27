"""Measures the live feed under load, against one server or several.

    python tools/load_test.py ws://localhost:8000 --clients 50 --seconds 30
    python tools/load_test.py ws://localhost:8001 ws://localhost:8002 --clients 1000 --drop 0.2

Every client must receive the same balls, in order, with none missing and none twice. `--drop` makes that
share of clients hang up part way through and come back with their last seq, as a phone in a tunnel would.
Delay is measured from the moment the server hands a ball to its hub until the client has it. Server and
clients must share a clock, so run this on the same machine or keep both on NTP.
"""

import argparse
import asyncio
import json
import random
import time

import websockets

ap = argparse.ArgumentParser()
ap.add_argument("servers", nargs="+", help="ws:// addresses")
ap.add_argument("--match", default="demo")
ap.add_argument("--clients", type=int, default=50)
ap.add_argument("--seconds", type=float, default=30)
ap.add_argument("--drop", type=float, default=0.1, help="share of clients that disconnect once and catch up")
ap.add_argument("--limit-ms", type=float, default=1000, help="fail if any live ball takes longer")
args = ap.parse_args()

delays, failures = [], []
got = [[] for _ in range(args.clients)]
caught_up = 0


async def listen(i: int, since: int, until: float) -> None:
    server = args.servers[i % len(args.servers)]
    while time.time() < until:
        try:
            async with websockets.connect(f"{server}/ws?matchId={args.match}&since={since}", max_queue=None, compression=None, open_timeout=30) as ws:
                async with asyncio.timeout_at(asyncio.get_running_loop().time() + until - time.time()):
                    async for raw in ws:
                        if '"type":"ball"' not in raw[:40]:
                            continue
                        m = json.loads(raw)
                        since = m["seq"]
                        got[i].append(since)
                        if not m.get("replayed"):
                            delays.append(time.time() * 1000 - m["server_ts_ms"])
            return
        except TimeoutError:
            return
        except (OSError, websockets.WebSocketException) as exc:
            failures.append(type(exc).__name__)
            await asyncio.sleep(0.5 * random.random())


async def client(i: int, start: int, until: float, gone_for: float) -> None:
    global caught_up
    await asyncio.sleep(random.random() * min(5, args.clients / 200))  # nobody arrives in the same microsecond
    if i >= args.clients * args.drop:
        return await listen(i, start, until)
    leave = time.time() + (until - time.time()) * (0.3 + 0.2 * random.random())
    await listen(i, start, leave)
    await asyncio.sleep(gone_for)
    caught_up += 1
    await listen(i, got[i][-1] if got[i] else start, until)


async def main() -> int:
    async with websockets.connect(f"{args.servers[0]}/ws?matchId={args.match}&since=999999999") as ws:
        start = json.loads(await ws.recv())["last_seq"]
    until = time.time() + args.seconds + min(5, args.clients / 200)
    await asyncio.gather(*[client(i, start, until, min(6, args.seconds / 5)) for i in range(args.clients)])
    last = min(g[-1] for g in got if g) if all(got) else start
    want = list(range(start + 1, last + 1))
    perfect = sum(g[: len(want)] == want for g in got)
    d = sorted(delays) or [float("inf")]
    pick = lambda q: d[min(len(d) - 1, int(len(d) * q))]
    print(f"{args.clients} clients on {len(args.servers)} server(s), {len(want)} balls, {len(delays):,} live deliveries")
    print(f"delay ms: median {pick(.5):.1f}   95% {pick(.95):.1f}   99% {pick(.99):.1f}   worst {d[-1]:.1f}")
    print(f"complete, ordered, no repeats: {perfect}/{args.clients} clients   ({caught_up} dropped out and caught up)   connection errors: {len(failures)}")
    ok = perfect == args.clients and want and d[-1] < args.limit_ms
    print("PASS" if ok else "FAIL")
    return 0 if ok else 1


raise SystemExit(asyncio.run(main()))
