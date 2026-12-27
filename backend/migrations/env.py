"""Alembic environment. The app passes its own connection in; the CLI builds one from DATABASE_URL."""

import asyncio
import sys
from pathlib import Path

from alembic import context

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import models  # noqa: E402,F401
from app.database import Base, engine  # noqa: E402


def run(connection) -> None:
    context.configure(connection=connection, target_metadata=Base.metadata, render_as_batch=True, compare_type=False)
    with context.begin_transaction():
        context.run_migrations()


async def run_from_cli() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(run)


connection = context.config.attributes.get("connection")
if connection is not None:
    run(connection)
else:
    asyncio.run(run_from_cli())
