"""Krikbuzz Live — FastAPI application entrypoint."""

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .config import get_settings
from .database import init_db
from .hub import hub
from .llm_router import llm_router
from .commentary import phrase_book
from .engine import engine
from .providers.live import follower
from .push_service import push_service
from .routers import ask, auth, chat, eats, fans, health, matches, players, predictions, push, superover, world, ws
from .seed import seed_database
from .simulator import simulator

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger(__name__)
settings = get_settings()

FRONTEND_DIST = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    logger.info("Starting Krikbuzz Live [%s]...", settings.instance_id)
    await init_db()
    await seed_database()
    await push_service.start()
    await llm_router.load_usage()
    await phrase_book.load()
    await hub.start()
    await simulator.start()
    await follower.start()
    yield
    await follower.stop()
    await simulator.stop()
    await engine.drain()
    await hub.stop()
    await llm_router.close()
    logger.info("Krikbuzz Live stopped cleanly.")


app = FastAPI(
    title="Krikbuzz Live API",
    description="Real-time cricket match centre with WebSocket replay, predictions, moderated chat, and grounded AI.",
    version="3.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,  # tokens travel in a header, not a cookie
    allow_methods=["*"],
    allow_headers=["*"],
)

app.add_middleware(GZipMiddleware, minimum_size=1200)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Permissions-Policy", "microphone=(self), camera=(), geolocation=()")
    return response


# Register routers
app.include_router(health.router)
app.include_router(auth.router)
app.include_router(matches.router)
app.include_router(predictions.router)
app.include_router(chat.router)
app.include_router(ask.router)
app.include_router(ask.rules_router)
app.include_router(players.router)
app.include_router(fans.router)
app.include_router(eats.router)
app.include_router(push.router)
app.include_router(superover.router)
app.include_router(world.router)
app.include_router(ws.router)


def serve_frontend(target: FastAPI, dist: Path) -> bool:
    """Serves the built web app, so one container is enough. Returns False when it has not been built."""
    if not (dist / "index.html").exists():
        return False
    for folder in ("assets", "icons", "models"):
        if (dist / folder).exists():
            target.mount(f"/{folder}", StaticFiles(directory=str(dist / folder)), name=folder)
    # The only other files a visitor may fetch, listed at start-up. A path from the URL is never joined to a
    # folder: that let "/..%2f..%2f.env" download the server's secrets in version 1.0.
    public = {p.name: p for p in dist.iterdir() if p.is_file()}

    @target.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        if full_path.startswith(("api/", "ws")):
            raise HTTPException(status_code=404, detail="Not found")
        name = full_path if full_path in public else "index.html"
        headers = {"Cache-Control": "no-cache"} if name in ("index.html", "sw.js") else None
        return FileResponse(str(public[name]), headers=headers)

    return True


if not serve_frontend(app, FRONTEND_DIST):
    @app.get("/")
    async def root():
        return {"service": "Krikbuzz Live API", "status": "ok", "docs": "/docs", "health": "/api/health"}
