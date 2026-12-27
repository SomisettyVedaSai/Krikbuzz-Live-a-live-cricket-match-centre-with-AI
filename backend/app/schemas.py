from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field, field_validator


# --- Auth ---
class SignupRequest(BaseModel):
    email: str = Field(..., min_length=4, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)
    name: str = Field(..., min_length=1, max_length=120)

    @field_validator("email")
    @classmethod
    def clean_email(cls, v: str) -> str:
        val = v.strip().lower()
        if "@" not in val or "." not in val.split("@")[-1]:
            raise ValueError("Please enter a valid email address.")
        return val

    @field_validator("name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        val = v.strip()
        if not val:
            raise ValueError("Name cannot be empty.")
        return val


class LoginRequest(BaseModel):
    email: str
    password: str

    @field_validator("email")
    @classmethod
    def clean_email(cls, v: str) -> str:
        return v.strip().lower()


class UserOut(BaseModel):
    id: int
    email: str
    name: str
    role: str
    prefs: Dict[str, Any] = Field(default_factory=dict)


class Preferences(BaseModel):
    """What a fan can personalise. Unknown keys are dropped."""

    model_config = {"extra": "ignore"}
    favourite_teams: List[str] = Field(default_factory=list, max_length=6)
    favourite_players: List[str] = Field(default_factory=list, max_length=12)
    commentary_language: Literal["en", "hi"] = "en"


class AuthResponse(BaseModel):
    token: str
    user: UserOut


# --- Predictions ---
PredictionBucket = Literal["0-5", "6-10", "11+"]


class PredictionRequest(BaseModel):
    innings: int = Field(..., ge=1, le=2)
    over: int = Field(..., ge=1, le=50)
    bucket: PredictionBucket


# --- Chat ---
class ChatRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=500)

    @field_validator("text")
    @classmethod
    def strip_text(cls, v: str) -> str:
        val = v.strip()
        if not val:
            raise ValueError("Message cannot be empty.")
        return val


# --- Ask the Match ---
class AskRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=400)

    @field_validator("question")
    @classmethod
    def strip_q(cls, v: str) -> str:
        val = v.strip()
        if len(val) < 2:
            raise ValueError("Question is too short.")
        return val


class AskResponse(BaseModel):
    answer: str
    grounded: bool = True
    refused: bool = False
    facts_used: List[str] = Field(default_factory=list)
    provider: str = "match-data"
    verified_numbers: bool = True
    latency_ms: int = 0
    tool: Optional[str] = None
    sections: List[Dict[str, str]] = Field(default_factory=list)
    evidence: List[Dict[str, Any]] = Field(default_factory=list)
    missing: str = ""
    as_of: Dict[str, Any] = Field(default_factory=dict)
    simulated: bool = False
    suggestions: List[str] = Field(default_factory=list)


# --- Admin Simulation ---
class SimulateRequest(BaseModel):
    action: Literal["bowl", "pause", "resume", "reset", "complete_over", "scenario"] = "bowl"
    scenario: Optional[Literal["boundary-burst", "collapse", "extras-lesson", "every-dismissal"]] = None
    count: int = Field(default=1, ge=1, le=12)
    runs: Optional[int] = Field(default=None, ge=0, le=6)
    extras: int = Field(default=0, ge=0, le=6)
    extra_type: Optional[Literal["wide", "noball", "bye", "legbye"]] = None
    wicket: bool = False
    wicket_type: Optional[Literal["bowled", "caught", "lbw", "runout", "stumped"]] = None
    batsman: Optional[str] = None
    bowler: Optional[str] = None
    commentary: Optional[str] = None


# --- Web Push ---
class PushSubscriptionKeys(BaseModel):
    p256dh: str
    auth: str


class PushSubscribeRequest(BaseModel):
    endpoint: str = Field(..., max_length=1000)
    keys: PushSubscriptionKeys
    match_id: str = "demo"
    kinds: List[Literal["wicket", "six", "four"]] = Field(default_factory=lambda: ["wicket"], min_length=1)


class PushUnsubscribeRequest(BaseModel):
    endpoint: str


class PushTestRequest(BaseModel):
    endpoint: str = Field(..., max_length=1000)
    match_id: str = "demo"


# --- Fan zone ---
class MomentRequest(BaseModel):
    seq: int = Field(..., ge=1)
    note: str = Field(default="", max_length=200)


class PollVoteRequest(BaseModel):
    option: str = Field(..., min_length=1, max_length=80)


# --- Stadium Eats (demo) ---
class OrderItem(BaseModel):
    item_id: str
    quantity: int = Field(..., ge=1, le=10)


class OrderRequest(BaseModel):
    items: List[OrderItem] = Field(..., min_length=1, max_length=20)
    fulfilment: Literal["seat", "pickup"]
    stand: str = Field(..., min_length=1, max_length=40)
    row: str = Field(default="", max_length=6)
    seat: str = Field(default="", max_length=6)


# --- Live matches ---
class FollowRequest(BaseModel):
    provider: Literal["cricketdata", "sportmonks"]
    provider_match_id: str = Field(..., min_length=1, max_length=60)


class TrackingRequest(BaseModel):
    """Verified ball-tracking for one ball, in metres. See docs/TRACKING_FORMAT.md."""

    source: str = Field(..., min_length=2, max_length=80)
    ball: List[List[float]] = Field(..., min_length=3, max_length=2000)  # [t, x, y, z]
    players: Dict[str, List[List[float]]] = Field(default_factory=dict, max_length=22)  # name -> [t, x, z]

    @field_validator("ball")
    @classmethod
    def ordered(cls, v: List[List[float]]) -> List[List[float]]:
        if any(len(p) != 4 for p in v) or any(b[0] <= a[0] for a, b in zip(v, v[1:])):
            raise ValueError("ball must be [t, x, y, z] rows with rising t")
        return v


class SuperOverStart(BaseModel):
    mode: Literal["daily", "ladder"] = "daily"
    after: Optional[str] = Field(default=None, max_length=32)


class SuperOverSwing(BaseModel):
    ball: int = Field(ge=1, le=6)
    angle: Optional[int] = Field(default=None, ge=0, le=359)
    lofted: bool = False
    offset_ms: Optional[int] = Field(default=None, ge=-3000, le=3000)
