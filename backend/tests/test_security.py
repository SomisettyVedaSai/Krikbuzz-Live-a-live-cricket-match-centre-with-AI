import asyncio
import base64
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import httpx
import pytest
from fastapi import FastAPI

from app.main import serve_frontend
from app.push_service import PushService, is_push_endpoint


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/..%2f..%2f.env", "/%2e%2e/%2e%2e/.env", "/..%5c..%5c.env", "/....//....//.env", "/assets/..%2f..%2f..%2f.env", "/%2fetc%2fpasswd"])
async def test_no_path_leaves_the_web_folder(tmp_path, path):
    """Version 1.0 served its .env and its database to anyone who asked this way."""
    (tmp_path / ".env").write_text("SECRET_KEY=top-secret")
    dist = tmp_path / "frontend" / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<p>app</p>")
    app = FastAPI()
    assert serve_frontend(app, dist)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
        r = await c.get(path)
    assert "top-secret" not in r.text and "root:" not in r.text


@pytest.mark.asyncio
async def test_password_guessing_is_slowed(client):
    from app.rate_limit import rate_limiter

    rate_limiter._windows.clear()
    codes = [(await client.post("/api/auth/login", json={"email": "admin@krikbuzz.live", "password": f"guess-{i}"})).status_code for i in range(14)]
    rate_limiter._windows.clear()
    assert codes[0] == 401 and codes[-1] == 429


@pytest.mark.asyncio
async def test_admin_doors_are_locked_on_the_server(client, anyone):
    _, fan = await anyone(client)
    for method, url, body in (("POST", "/api/matches/ipl-clasico/simulate", {}), ("POST", "/api/world/follow", {"provider": "cricketdata", "provider_match_id": "1"}),
                              ("POST", "/api/matches/ipl-clasico/balls/1/tracking", {"source": "xx", "ball": [[0, 0, 0, 0], [1, 0, 0, 0], [2, 0, 0, 0]]})):
        assert (await client.request(method, url, json=body)).status_code == 401
        assert (await client.request(method, url, json=body, headers=fan)).status_code == 403
        assert (await client.request(method, url, json=body, headers={"Authorization": "Bearer nonsense"})).status_code == 401


def test_production_refuses_a_known_secret(monkeypatch):
    from app.config import DEFAULT_SECRETS, get_settings

    monkeypatch.setenv("APP_ENV", "production")
    for bad in (*DEFAULT_SECRETS, "short"):
        monkeypatch.setenv("SECRET_KEY", bad)
        get_settings.cache_clear()
        with pytest.raises(RuntimeError):
            get_settings()
    monkeypatch.undo()
    get_settings.cache_clear()


def test_the_server_only_calls_real_push_services():
    assert is_push_endpoint("https://fcm.googleapis.com/fcm/send/abc")
    assert is_push_endpoint("https://updates.push.services.mozilla.com/wpush/v2/abc")
    for bad in ("http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/latest", "https://fcm.googleapis.com.evil.test/x", "file:///etc/passwd"):
        assert not is_push_endpoint(bad)


@pytest.mark.asyncio
async def test_a_push_alert_is_signed_and_sent():
    """Version 1.0 never sent one: its key was in a format the signer could not read."""
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    seen = []

    class Service(BaseHTTPRequestHandler):
        def do_POST(self):
            seen.append((dict(self.headers), self.rfile.read(int(self.headers["Content-Length"]))))
            self.send_response(410 if self.path == "/gone" else 201)
            self.end_headers()

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Service)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    b64 = lambda raw: base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
    browser = ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    push = PushService()
    push._new_keys()
    sub = {"endpoint": f"http://127.0.0.1:{server.server_port}/sub", "keys": {"p256dh": b64(browser), "auth": b64(b"0123456789abcdef")}}
    assert await asyncio.to_thread(push._send_one, sub, '{"title": "Wicket"}') is True
    assert await asyncio.to_thread(push._send_one, {**sub, "endpoint": sub["endpoint"].replace("/sub", "/gone")}, "{}") is False  # expired: delete it
    server.shutdown()
    headers = {k.lower(): v for k, v in seen[0][0].items()}
    assert headers["authorization"].startswith("vapid") and push.public_key in headers["authorization"]
    assert b"Wicket" not in seen[0][1], "the alert is encrypted for the browser"


@pytest.mark.asyncio
async def test_push_test_endpoint_validates_and_checks_subscription(client):
    assert (await client.post("/api/push/test", json={"endpoint": "https://evil.example/push", "match_id": "demo"})).status_code == 422
    assert (await client.post("/api/push/test", json={"endpoint": "https://fcm.googleapis.com/fcm/send/missing", "match_id": "demo"})).status_code == 404
