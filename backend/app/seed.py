"""Creates the rooms, test logins and house bots. Safe to run on every start."""

import json
import logging
import secrets

from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import hash_password
from .bots import BOTS
from .config import get_settings
from .database import AsyncSessionLocal
from .engine import engine
from .models import LeaderboardScore, Match, Prediction, User
from .players import SIM_SQUADS, sim_card
from .providers.cricsheet import REPLAYS, replay


logger = logging.getLogger(__name__)


async def seed_database() -> None:
    async with AsyncSessionLocal() as db:
        if db.bind.dialect.name == "postgresql":  # two instances may start together
            await db.execute(text("SELECT pg_advisory_xact_lock(7421191)"))
        await _matches(db)
        await _users(db)
        await db.commit()


async def _users(db: AsyncSession) -> None:
    s = get_settings()
    if s.is_production and s.seed_admin_password == type(s).model_fields["seed_admin_password"].default:
        logger.warning("The admin account uses the password printed in the README. Set SEED_ADMIN_PASSWORD before the first start of a public site.")
    rows = [(s.seed_admin_email.lower(), "Match Admin", s.seed_admin_password, "admin", False), (s.seed_fan_email.lower(), "Aarav Fan", s.seed_fan_password, "fan", False)]
    rows += [(email, name, secrets.token_urlsafe(24), "fan", True) for email, name in BOTS.items()]  # nobody can log in as a bot
    for email, name, password, role, bot in rows:
        if not (await db.execute(select(User.id).where(User.email == email))).scalar_one_or_none():
            db.add(User(email=email, name=name, password_hash=hash_password(password), role=role, is_bot=bot))
    # Version 1.0 seeded two accounts with invented points. A leaderboard should only hold earned ones.
    fake = (await db.execute(select(User.id).where(User.email.in_(("priya@krikbuzz.live", "rohit@krikbuzz.live"))))).scalars().all()
    for uid in fake:
        if not (await db.execute(select(Prediction.id).where(Prediction.user_id == uid).limit(1))).scalar_one_or_none():
            await db.execute(delete(LeaderboardScore).where(LeaderboardScore.user_id == uid))


def _sim_squads(a: str, b: str) -> str:
    return json.dumps({t: [{**sim_card(p), "keeper": p[1] == "wk"} for p in SIM_SQUADS[t]] for t in (a, b)})


async def _matches(db: AsyncSession) -> None:
    s = get_settings()
    rooms = [Match(
        id="demo", title="Mumbai Mavericks v Bengaluru Blazers", series="Krikbuzz Super Blitz", venue="Krikbuzz Arena, Mumbai", format="T6 Blitz",
        team_a="Mumbai Mavericks", team_a_short="MMV", team_a_color="#2563c9", team_b="Bengaluru Blazers", team_b_short="BBL", team_b_color="#c93a3a",
        overs_per_innings=s.demo_overs_per_innings, batting_first="Mumbai Mavericks", toss_text="Mumbai Mavericks won the toss and chose to bat",
        interval_seconds=s.demo_ball_interval_seconds, squads_json=_sim_squads("Mumbai Mavericks", "Bengaluru Blazers"),
    )]
    if s.second_match_enabled:
        rooms.append(Match(
            id="ipl-clasico", title="Chennai Kings v Kolkata Knights", series="Krikbuzz Clasico", venue="Krikbuzz Oval, Chennai", format="T20",
            team_a="Chennai Kings", team_a_short="CHK", team_a_color="#d9a514", team_b="Kolkata Knights", team_b_short="KKN", team_b_color="#6d4bc4",
            overs_per_innings=20, batting_first="Chennai Kings", toss_text="Chennai Kings won the toss and chose to bat",
            interval_seconds=s.second_match_ball_interval_seconds, squads_json=_sim_squads("Chennai Kings", "Kolkata Knights"),
        ))
    if s.replays_enabled:
        for room in REPLAYS:
            rooms.append(Match(id=room, mode="replay", interval_seconds=s.replay_ball_interval_seconds, **replay(room).match_fields()))
    refreshed = ("title", "series", "venue", "team_a_color", "team_b_color", "interval_seconds", "squads_json", "info_json", "attribution", "mode", "provider", "provider_match_id")
    for room in rooms:
        room.status, room.current_innings, room.loop_number, room.last_seq, room.is_looping, room.is_paused = "live", 1, 1, 0, True, False
        have = (await db.execute(select(Match).where(Match.id == room.id))).scalar_one_or_none()
        if have is None:
            db.add(room)
        else:  # keep the state of play, refresh the description
            if have.mode == "simulated" and have.last_seq and room.squads_json != have.squads_json:
                engine._begin_loop(have)  # the teams have changed, so the old game can't go on with new names
            for field in refreshed:
                value = getattr(room, field)
                if value is not None:
                    setattr(have, field, value)
