"""50-client concurrent WebSocket load & <1s fan-out latency benchmark.

Usage:
    python backend/tests/load_test_ws.py --url ws://127.0.0.1:8000 --api http://127.0.0.1:8000 --clients 50
"""

import argparse
import asyncio
import json
import time

import httpx
import websockets


async def run_benchmark(ws_base: str, api_base: str, num_clients: int, admin_email: str, admin_password: str):
    async with httpx.AsyncClient() as http:
        login = await http.post(f"{api_base}/api/auth/login", json={"email": admin_email, "password": admin_password})
        login.raise_for_status()
        token = login.json()["token"]
        headers = {"Authorization": f"Bearer {token}"}

        match_resp = await http.get(f"{api_base}/api/matches/demo")
        start_seq = match_resp.json()["last_seq"]
        print(f"Starting 50-client benchmark at match 'demo' seq={start_seq}")

        latencies_ms = []
        ready_events = [asyncio.Event() for _ in range(num_clients)]
        received_events = [asyncio.Event() for _ in range(num_clients)]
        send_ts = {}

        async def client_task(idx: int):
            uri = f"{ws_base}/ws?matchId=demo&since={start_seq}"
            async with websockets.connect(uri) as ws:
                ready_events[idx].set()
                while True:
                    raw = await asyncio.wait_for(ws.recv(), timeout=15.0)
                    msg = json.loads(raw)
                    if msg.get("type") == "ball" and msg.get("seq", 0) > start_seq:
                        t_recv = time.perf_counter()
                        t0 = send_ts.get("t0", t_recv)
                        latencies_ms.append((t_recv - t0) * 1000.0)
                        received_events[idx].set()
                        return

        tasks = [asyncio.create_task(client_task(i)) for i in range(num_clients)]
        await asyncio.gather(*[e.wait() for e in ready_events])
        print(f"All {num_clients} WebSocket clients connected & synced.")

        send_ts["t0"] = time.perf_counter()
        sim_resp = await http.post(f"{api_base}/api/matches/demo/simulate", json={"runs": 4}, headers=headers)
        sim_resp.raise_for_status()
        target_seq = sim_resp.json()["ball"]["seq"]

        await asyncio.gather(*[e.wait() for e in received_events])
        await asyncio.gather(*tasks)

    latencies_ms.sort()
    p50 = latencies_ms[len(latencies_ms) // 2]
    p95 = latencies_ms[int(len(latencies_ms) * 0.95) - 1]
    p_max = latencies_ms[-1]
    print(f"Delivered seq={target_seq} to {len(latencies_ms)}/{num_clients} clients")
    print(f"Latency (from HTTP trigger -> WS receive): p50={p50:.1f}ms | p95={p95:.1f}ms | max={p_max:.1f}ms")
    assert len(latencies_ms) == num_clients
    assert p_max < 1000.0, f"Exceeded 1000ms SLA: max={p_max:.1f}ms"
    print("PASS: Every client received the ball in < 1 second!")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="ws://127.0.0.1:8000")
    parser.add_argument("--api", default="http://127.0.0.1:8000")
    parser.add_argument("--clients", type=int, default=50)
    parser.add_argument("--email", default="admin@krikbuzz.live")
    parser.add_argument("--password", default="AdminPass123!")
    args = parser.parse_args()
    asyncio.run(run_benchmark(args.url, args.api, args.clients, args.email, args.password))
