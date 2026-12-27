from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(ROOT_DIR / ".env"), str(BACKEND_DIR / ".env")),
        env_file_encoding="utf-8",
        env_ignore_empty=True,  # a line left blank in .env means the default
        extra="ignore",
    )

    app_name: str = "Krikbuzz Live"
    app_env: str = "development"
    secret_key: str = "dev-only-insecure-secret-change-me-in-production-krikbuzz-2026"
    token_expire_hours: int = 72
    instance_id: str = "api-1"
    cors_origins: str = "*"

    database_url: str = f"sqlite+aiosqlite:///{(BACKEND_DIR / 'data' / 'krikbuzz.db').as_posix()}"
    redis_url: str = ""

    simulator_enabled: bool = True
    # The brief asks for at least one ball every 3 seconds, forever: breaks obey the same limit.
    demo_ball_interval_seconds: float = 2.6
    demo_overs_per_innings: int = 6
    demo_post_match_pause_seconds: float = 2.6
    simulator_seed: str = ""  # set any value for a repeatable demo match
    second_match_enabled: bool = True
    second_match_ball_interval_seconds: float = 5.0

    # Real matches replayed ball by ball from bundled open data (Cricsheet, ODC-BY 1.0)
    replays_enabled: bool = True
    replay_ball_interval_seconds: float = 9.0
    keep_loops: int = 6  # finished loops kept in the database before they are pruned

    # Free LLM providers. Model IDs checked against provider docs on 26 Dec 2026.
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"
    groq_fallback_model: str = "openai/gpt-oss-20b"
    groq_daily_limit: int = 95  # free plan: 100 requests per model per day, 10 per minute

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    gemini_daily_limit: int = 400  # your real limit is shown in Google AI Studio

    openrouter_api_key: str = ""
    openrouter_model: str = "openrouter/free"
    openrouter_daily_limit: int = 45  # free plan: 50 requests per day

    openai_compat_base_url: str = ""
    openai_compat_api_key: str = ""
    openai_compat_model: str = ""
    openai_compat_daily_limit: int = 5000

    # Real live matches (free keys). Leave blank to use the public score feed only.
    cricketdata_api_key: str = ""  # cricketdata.org, 100 requests a day
    cricketdata_daily_limit: int = 95
    sportmonks_api_key: str = ""  # sportmonks.com, ball by ball
    live_auto_follow: bool = False  # follow the first live limited-overs match automatically
    live_poll_seconds: int = 0  # 0 = chosen from the provider's free quota
    world_cache_ttl_seconds: int = 900

    # Web Push VAPID
    vapid_private_key: str = ""
    vapid_public_key: str = ""
    vapid_subject: str = "mailto:admin@krikbuzz.live"

    # Seeded accounts
    seed_admin_email: str = "admin@krikbuzz.live"
    seed_admin_password: str = "AdminPass123!"
    seed_fan_email: str = "fan@krikbuzz.live"
    seed_fan_password: str = "FanPass123!"

    # Rate limit for chat (M5: 5 messages per 10 seconds)
    chat_rate_limit_max: int = 5
    chat_rate_limit_window_seconds: int = 10

    login_rate_limit_max: int = 10
    login_rate_limit_window_seconds: int = 60

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() in ("production", "prod")

    @property
    def cors_origin_list(self) -> List[str]:
        if not self.cors_origins or self.cors_origins.strip() == "*":
            return ["*"]
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")

    def normalize_database_url(self) -> str:
        url = self.database_url
        if url.startswith("postgres://"):
            return url.replace("postgres://", "postgresql+asyncpg://", 1)
        if url.startswith("postgresql://") and "+asyncpg" not in url:
            return url.replace("postgresql://", "postgresql+asyncpg://", 1)
        if url.startswith("sqlite+aiosqlite:///./"):
            rel = url.replace("sqlite+aiosqlite:///./", "", 1)
            return f"sqlite+aiosqlite:///{(BACKEND_DIR / rel).as_posix()}"
        return url


DEFAULT_SECRETS = {
    "dev-only-insecure-secret-change-me-in-production-krikbuzz-2026",
    "change-this-to-a-long-random-secret-in-production",
}


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    if settings.is_production and (settings.secret_key in DEFAULT_SECRETS or len(settings.secret_key) < 32):
        raise RuntimeError(
            "SECRET_KEY must be set to a private random value of 32+ characters when APP_ENV=production. "
            'Generate one with: python -c "import secrets; print(secrets.token_urlsafe(48))"'
        )
    return settings
