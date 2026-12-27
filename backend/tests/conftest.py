import os
import sys
import tempfile
from pathlib import Path

# Point tests at an isolated temporary SQLite database before importing app modules
_TMP_DB = Path(tempfile.gettempdir()) / "krikbuzz_pytest.db"
if _TMP_DB.exists():
    try:
        _TMP_DB.unlink()
    except OSError:
        pass

os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_TMP_DB.as_posix()}"
os.environ["SIMULATOR_ENABLED"] = "false"
os.environ["REDIS_URL"] = ""
os.environ["GROQ_API_KEY"] = ""
os.environ["GEMINI_API_KEY"] = ""
os.environ["OPENROUTER_API_KEY"] = ""

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

os.environ.setdefault("SECRET_KEY", "test-secret-that-is-long-enough-for-anything")
os.environ["CRICKETDATA_API_KEY"] = os.environ["SPORTMONKS_API_KEY"] = ""

import pytest  # noqa: E402
import pytest_asyncio  # noqa: E402


@pytest_asyncio.fixture(scope="session")
async def world():
    """A migrated, seeded database. Tests here leave the `demo` room alone: test_contract.py needs it untouched."""
    from app.database import init_db
    from app.seed import seed_database

    await init_db()
    await seed_database()
    yield


@pytest_asyncio.fixture(autouse=True)
async def finish_background_work():
    """Alerts and summaries run after a ball. Let them end inside the test that started them."""
    import asyncio

    from app.engine import engine

    yield
    await asyncio.gather(*[t for t in engine._background if t.get_loop() is asyncio.get_running_loop()], return_exceptions=True)


@pytest.fixture
def anyone():
    """Makes signed-in fans through the real sign-up endpoint. Returns (user, headers)."""
    import itertools
    import uuid

    counter = itertools.count()

    async def make(client, name="Fan"):
        from app.rate_limit import rate_limiter

        rate_limiter._windows.clear()
        r = await client.post("/api/auth/signup", json={"email": f"{uuid.uuid4().hex[:10]}-{next(counter)}@example.com", "password": "Secret123", "name": name})
        assert r.status_code == 201, r.text
        return r.json()["user"], {"Authorization": f"Bearer {r.json()['token']}"}

    return make


@pytest_asyncio.fixture
async def client(world):
    import httpx

    from app.main import app

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
        yield c


@pytest_asyncio.fixture
async def admin(client):
    from app.rate_limit import rate_limiter

    rate_limiter._windows.clear()
    r = await client.post("/api/auth/login", json={"email": "admin@krikbuzz.live", "password": "AdminPass123!"})
    return {"Authorization": f"Bearer {r.json()['token']}"}
