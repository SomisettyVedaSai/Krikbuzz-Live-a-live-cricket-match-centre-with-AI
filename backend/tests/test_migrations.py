"""A database from version 1.0 is kept, not replaced."""

import os
import sqlite3
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def test_a_version_1_database_is_upgraded_in_place(tmp_path):
    path = tmp_path / "old.db"
    db = sqlite3.connect(path)
    db.executescript((HERE / "fixtures" / "v1_schema.sql").read_text(encoding="utf-8"))
    db.execute("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (77, 'old@fan.test', 'Old Fan', 'x', 'fan', '2026-12-01')")
    db.commit()
    db.close()
    code = "import asyncio; from app.database import init_db; from app.seed import seed_database\nasync def go():\n await init_db(); await seed_database(); await init_db()\nasyncio.run(go())"
    env = {**os.environ, "DATABASE_URL": f"sqlite+aiosqlite:///{path.as_posix()}", "PYTHONPATH": str(HERE.parent)}
    done = subprocess.run([sys.executable, "-c", code], env=env, cwd=HERE.parent, capture_output=True, text=True)
    assert done.returncode == 0, done.stderr[-2000:]
    db = sqlite3.connect(path)
    assert db.execute("SELECT name FROM users WHERE id = 77").fetchone() == ("Old Fan",)
    assert db.execute("SELECT count(*) FROM alembic_version").fetchone() == (1,)
    assert db.execute("SELECT count(*) FROM matches WHERE mode = 'replay'").fetchone()[0] == 4
    assert {"moments", "poll_votes", "food_orders", "superover_games"} <= {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
