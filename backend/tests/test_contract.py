"""End-to-end contract tests verifying EVERY endpoint & WS replay guarantee required by details.txt."""

from fastapi.testclient import TestClient

from app.main import app


def test_full_hackathon_contract():
    with TestClient(app) as client:
        # 1. Health check
        r = client.get("/api/health")
        assert r.status_code == 200
        assert r.json()["status"] == "ok"

        # 2. Signup & Login (Bearer token auth)
        signup = client.post(
            "/api/auth/signup",
            json={"email": "testfan1@example.com", "password": "Password123!", "name": "Test Fan"},
        )
        assert signup.status_code == 201
        fan_data = signup.json()
        assert "token" in fan_data and fan_data["user"]["role"] == "fan"
        fan_headers = {"Authorization": f"Bearer {fan_data['token']}"}

        # Duplicate signup rejected
        dup = client.post(
            "/api/auth/signup",
            json={"email": "testfan1@example.com", "password": "Password123!", "name": "Dup Fan"},
        )
        assert dup.status_code == 409

        # Admin login
        admin_login = client.post(
            "/api/auth/login",
            json={"email": "admin@krikbuzz.live", "password": "AdminPass123!"},
        )
        assert admin_login.status_code == 200
        admin_token = admin_login.json()["token"]
        admin_headers = {"Authorization": f"Bearer {admin_token}"}

        # 3. Role enforcement: POST /api/matches/:id/simulate is ADMIN ONLY
        assert client.post("/api/matches/demo/simulate", json={"runs": 4}).status_code == 401
        assert client.post("/api/matches/demo/simulate", json={"runs": 4}, headers=fan_headers).status_code == 403

        # 4. Matches list includes `demo`
        m_resp = client.get("/api/matches")
        assert m_resp.status_code == 200
        match_ids = [m["id"] for m in m_resp.json()["matches"]]
        assert "demo" in match_ids

        # 5. M4 Prediction BEFORE over 1 starts (allowed!)
        p1 = client.post(
            "/api/matches/demo/predictions",
            json={"innings": 1, "over": 1, "bucket": "6-10"},
            headers=fan_headers,
        )
        assert p1.status_code == 201

        # Duplicate prediction for same over -> 409
        p_dup = client.post(
            "/api/matches/demo/predictions",
            json={"innings": 1, "over": 1, "bucket": "0-5"},
            headers=fan_headers,
        )
        assert p_dup.status_code == 409

        # 6. Admin simulates 2 balls (4, then 2) -> over 1 started, locking prediction!
        b1 = client.post("/api/matches/demo/simulate", json={"runs": 4}, headers=admin_headers)
        assert b1.status_code == 200
        seq1 = b1.json()["ball"]["seq"]

        # Predict over 1 AFTER it started -> locked (409)!
        p_locked = client.post(
            "/api/matches/demo/predictions",
            json={"innings": 1, "over": 1, "bucket": "11+"},
            headers=fan_headers,
        )
        assert p_locked.status_code == 409

        # Finish over 1 (total 6+2=8 -> bucket "6-10" -> exact hit 10 pts!)
        b2 = client.post("/api/matches/demo/simulate", json={"runs": 2}, headers=admin_headers)
        assert b2.status_code == 200
        for _ in range(4):
            res = client.post("/api/matches/demo/simulate", json={"runs": 0}, headers=admin_headers)
            assert res.status_code == 200

        # Wait — let's check balls?since=<seq> contract
        since_resp = client.get(f"/api/matches/demo/balls?since={seq1}")
        assert since_resp.status_code == 200
        replayed = since_resp.json()["balls"]
        assert len(replayed) == 5
        seqs = [b["seq"] for b in replayed]
        assert seqs == sorted(seqs) and all(s > seq1 for s in seqs)

        # Wait — check leaderboard awarded +10 exact hit!
        lb_resp = client.get("/api/matches/demo/leaderboard")
        assert lb_resp.status_code == 200
        lb = lb_resp.json()["leaderboard"]
        fan_row = next((row for row in lb if row["user_id"] == fan_data["user"]["id"]), None)
        assert fan_row is not None
        assert fan_row["points"] == 10
        assert fan_row["exact_hits"] == 1

        # 7. WebSocket replay with `since=<seq1>` returns exact missed balls in order before live!
        with client.websocket_connect(f"/ws?matchId=demo&since={seq1}") as ws:
            hello = ws.receive_json()
            assert hello["type"] == "connected"
            ws_balls = []
            for _ in range(5):
                msg = ws.receive_json()
                assert msg["type"] == "ball"
                ws_balls.append(msg["seq"])
            assert ws_balls == seqs

            # Bowl a live ball and confirm immediate delivery with strictly higher seq
            live_resp = client.post("/api/matches/demo/simulate", json={"runs": 6}, headers=admin_headers)
            live_seq = live_resp.json()["ball"]["seq"]
            # Drain any score_update / commentary frames until we hit our ball event
            found = False
            for _ in range(8):
                frame = ws.receive_json()
                if frame.get("type") == "ball":
                    assert frame["seq"] == live_seq
                    assert frame["seq"] > ws_balls[-1]
                    found = True
                    break
            assert found is True

        # 8. M5 Chat moderation (422) & rate limit (5 msg / 10s -> 429)
        bad = client.post(
            "/api/matches/demo/chat",
            json={"text": "You fucking idiot shut up"},
            headers=fan_headers,
        )
        assert bad.status_code == 422

        # Send clean messages (note: blocked attempt may or may not count against RL depending on order)
        for i in range(4):
            ok = client.post(
                "/api/matches/demo/chat",
                json={"text": f"What a game! Cheer #{i}"},
                headers=fan_headers,
            )
            assert ok.status_code == 201
        rl = client.post(
            "/api/matches/demo/chat",
            json={"text": "Too fast message!"},
            headers=fan_headers,
        )
        assert rl.status_code == 429

        # 9. M6b Ask the match grounded Q&A & refusal
        ask_ok = client.post("/api/matches/demo/ask", json={"question": "Who is the top scorer?"})
        assert ask_ok.status_code == 200
        assert "answer" in ask_ok.json()
        assert ask_ok.json()["refused"] is False

        ask_refuse = client.post("/api/matches/demo/ask", json={"question": "What is Virat Kohli's salary?"})
        assert ask_refuse.status_code == 200
        assert ask_refuse.json()["refused"] is True
