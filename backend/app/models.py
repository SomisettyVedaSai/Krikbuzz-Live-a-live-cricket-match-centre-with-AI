from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False, default="fan")  # "fan" | "admin"
    is_bot: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0")
    prefs_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}", server_default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Match(Base):
    __tablename__ = "matches"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    series: Mapped[str] = mapped_column(String(160), nullable=False, default="Krikbuzz Premier Series")
    venue: Mapped[str] = mapped_column(String(160), nullable=False, default="Wankhede Stadium, Mumbai")
    format: Mapped[str] = mapped_column(String(32), nullable=False, default="T20")
    team_a: Mapped[str] = mapped_column(String(80), nullable=False)
    team_a_short: Mapped[str] = mapped_column(String(10), nullable=False)
    team_a_color: Mapped[str] = mapped_column(String(16), nullable=False, default="#2563eb")
    team_b: Mapped[str] = mapped_column(String(80), nullable=False)
    team_b_short: Mapped[str] = mapped_column(String(10), nullable=False)
    team_b_color: Mapped[str] = mapped_column(String(16), nullable=False, default="#f97316")
    overs_per_innings: Mapped[int] = mapped_column(Integer, nullable=False, default=6)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="live")  # live | innings_break | completed | paused
    current_innings: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    loop_number: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    last_seq: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    toss_text: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    batting_first: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    target_runs: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    result_text: Mapped[Optional[str]] = mapped_column(String(240), nullable=True)
    is_looping: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Where this match comes from. simulated | replay (real, historical) | live (real, now)
    mode: Mapped[str] = mapped_column(String(16), nullable=False, default="simulated", server_default="simulated")
    provider: Mapped[str] = mapped_column(String(32), nullable=False, default="simulator", server_default="simulator")
    provider_match_id: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    attribution: Mapped[str] = mapped_column(String(240), nullable=False, default="", server_default="")
    interval_seconds: Mapped[float] = mapped_column(Float, nullable=False, default=2.6, server_default="2.6")
    squads_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}", server_default="{}")
    info_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}", server_default="{}")
    is_paused: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class Ball(Base):
    __tablename__ = "balls"
    __table_args__ = (
        UniqueConstraint("match_id", "seq", name="uq_ball_match_seq"),
        Index("ix_balls_match_loop_innings", "match_id", "loop_number", "innings"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    match_id: Mapped[str] = mapped_column(String(64), ForeignKey("matches.id", ondelete="CASCADE"), nullable=False)
    seq: Mapped[int] = mapped_column(Integer, nullable=False)
    loop_number: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    innings: Mapped[int] = mapped_column(Integer, nullable=False)
    over_number: Mapped[int] = mapped_column(Integer, nullable=False)  # 1-indexed over (over 1 = 0.1..0.6)
    ball_in_over: Mapped[int] = mapped_column(Integer, nullable=False)  # 1..6 for legal balls; 0 or current for illegal
    display_over: Mapped[str] = mapped_column(String(12), nullable=False)  # e.g. "0.1", "0.6", "1.1"
    is_legal: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    batting_team: Mapped[str] = mapped_column(String(80), nullable=False)
    bowling_team: Mapped[str] = mapped_column(String(80), nullable=False)
    batsman: Mapped[str] = mapped_column(String(80), nullable=False)
    non_striker: Mapped[str] = mapped_column(String(80), nullable=False)
    bowler: Mapped[str] = mapped_column(String(80), nullable=False)

    runs_bat: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    extras: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    extra_type: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)  # wide | noball | bye | legbye
    total_runs: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    is_wicket: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    wicket_type: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)  # bowled | caught | lbw | runout | stumped
    dismissed_player: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    fielder: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)

    # Every extra on the ball. `extras`/`extra_type` stay as the headline value of the public contract.
    wides: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    noballs: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    byes: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    legbyes: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    penalty: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    is_free_hit: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0")
    retired_player: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    next_striker: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    next_non_striker: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)

    # How much is really known about this ball: tracked | event | estimated
    detail_level: Mapped[str] = mapped_column(String(12), nullable=False, default="event", server_default="event")
    source_ref: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    tracking_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    # Delivery detail. NULL means the source did not say, and nothing downstream may fill it in as fact.
    ball_speed_kph: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    shot_type: Mapped[Optional[str]] = mapped_column(String(48), nullable=True)
    shot_region: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    shot_angle: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)  # 0..359 deg for wagon wheel
    shot_distance: Mapped[Optional[float]] = mapped_column(Float, nullable=True)  # 0.1..1.0 radius fraction
    pitch_x: Mapped[Optional[float]] = mapped_column(Float, nullable=True)  # -1 leg .. 1 off, for the striker
    pitch_y: Mapped[Optional[float]] = mapped_column(Float, nullable=True)  # 0 (yorker) .. 1 (bouncer)

    # AI commentary (populated async, never blocks delivery)
    commentary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    commentary_provider: Mapped[str] = mapped_column(String(40), nullable=False, default="instant")
    commentary_ready: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    turning_point: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    # Snapshot cumulative totals at this exact ball
    score_runs: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    score_wickets: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    legal_balls_total: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    win_prob_a: Mapped[float] = mapped_column(Float, nullable=False, default=50.0)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Prediction(Base):
    __tablename__ = "predictions"
    __table_args__ = (
        UniqueConstraint("match_id", "loop_number", "user_id", "innings", "over", name="uq_prediction_one_per_over"),
        Index("ix_predictions_match_lookup", "match_id", "loop_number", "innings", "over"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    match_id: Mapped[str] = mapped_column(String(64), ForeignKey("matches.id", ondelete="CASCADE"), nullable=False)
    loop_number: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    innings: Mapped[int] = mapped_column(Integer, nullable=False)
    over: Mapped[int] = mapped_column(Integer, nullable=False)  # 1-indexed over
    bucket: Mapped[str] = mapped_column(String(12), nullable=False)  # "0-5" | "6-10" | "11+"
    actual_runs: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    actual_bucket: Mapped[Optional[str]] = mapped_column(String(12), nullable=True)
    points_awarded: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    scored: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class LeaderboardScore(Base):
    __tablename__ = "leaderboard_scores"
    __table_args__ = (
        UniqueConstraint("match_id", "user_id", name="uq_lb_match_user"),
        Index("ix_lb_match_points", "match_id", "points"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    match_id: Mapped[str] = mapped_column(String(64), ForeignKey("matches.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    points: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    exact_hits: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    close_hits: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_predictions: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    current_streak: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    best_streak: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class ChatMessage(Base):
    __tablename__ = "chat_messages"
    __table_args__ = (Index("ix_chat_match_created", "match_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    match_id: Mapped[str] = mapped_column(String(64), ForeignKey("matches.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    user_name: Mapped[str] = mapped_column(String(120), nullable=False)
    user_role: Mapped[str] = mapped_column(String(20), nullable=False, default="fan")
    text: Mapped[str] = mapped_column(String(500), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class InningsSummary(Base):
    __tablename__ = "innings_summaries"
    __table_args__ = (
        UniqueConstraint("match_id", "loop_number", "innings", name="uq_summary_match_loop_innings"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    match_id: Mapped[str] = mapped_column(String(64), ForeignKey("matches.id", ondelete="CASCADE"), nullable=False)
    loop_number: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    innings: Mapped[int] = mapped_column(Integer, nullable=False)
    batting_team: Mapped[str] = mapped_column(String(80), nullable=False)
    score_line: Mapped[str] = mapped_column(String(80), nullable=False)
    headline: Mapped[str] = mapped_column(String(220), nullable=False)
    highlights_json: Mapped[str] = mapped_column(Text, nullable=False)  # JSON list of 3 strings
    top_performer: Mapped[str] = mapped_column(String(160), nullable=False, default="")
    provider: Mapped[str] = mapped_column(String(40), nullable=False, default="deterministic")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PushSubscription(Base):
    __tablename__ = "push_subscriptions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    match_id: Mapped[str] = mapped_column(String(64), nullable=False, default="demo")
    user_id: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    endpoint: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    p256dh: Mapped[str] = mapped_column(Text, nullable=False)
    auth: Mapped[str] = mapped_column(Text, nullable=False)
    kinds: Mapped[str] = mapped_column(String(80), nullable=False, default="wicket", server_default="wicket")  # wicket,six,four
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Moment(Base):
    """A delivery a fan bookmarked. Points at the ball by its permanent sequence number."""

    __tablename__ = "moments"
    __table_args__ = (UniqueConstraint("user_id", "match_id", "seq", name="uq_moment_user_ball"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    match_id: Mapped[str] = mapped_column(String(64), ForeignKey("matches.id", ondelete="CASCADE"), nullable=False)
    seq: Mapped[int] = mapped_column(Integer, nullable=False)
    ball_json: Mapped[str] = mapped_column(Text, nullable=False)  # copy, so a moment outlives loop pruning
    note: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PollVote(Base):
    __tablename__ = "poll_votes"
    __table_args__ = (UniqueConstraint("match_id", "loop_number", "poll_key", "user_id", name="uq_poll_vote"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    match_id: Mapped[str] = mapped_column(String(64), ForeignKey("matches.id", ondelete="CASCADE"), nullable=False)
    loop_number: Mapped[int] = mapped_column(Integer, nullable=False)
    poll_key: Mapped[str] = mapped_column(String(40), nullable=False)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    option: Mapped[str] = mapped_column(String(80), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FoodOrder(Base):
    """Stadium Eats demo order. No payment is taken and nothing is cooked: status is simulated and says so."""

    __tablename__ = "food_orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    fulfilment: Mapped[str] = mapped_column(String(16), nullable=False)  # seat | pickup
    location: Mapped[str] = mapped_column(String(120), nullable=False)
    items_json: Mapped[str] = mapped_column(Text, nullable=False)
    total_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    cancelled_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class SuperOverGame(Base):
    """One go at the batting game. Guests can play; only signed-in fans are ranked."""

    __tablename__ = "superover_games"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    user_id: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    mode: Mapped[str] = mapped_column(String(8), nullable=False)  # daily | ladder
    day: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    level: Mapped[int] = mapped_column(Integer, nullable=False)
    seed: Mapped[str] = mapped_column(String(64), nullable=False)  # never sent to the browser
    target: Mapped[int] = mapped_column(Integer, nullable=False)
    runs: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    wickets: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    ball_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(8), nullable=False, default="live")  # live | won | lost
    balls_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class KeyValue(Base):
    """Small durable state: the AI phrase book and today's free-quota counters."""

    __tablename__ = "kv_store"

    key: Mapped[str] = mapped_column(String(120), primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
