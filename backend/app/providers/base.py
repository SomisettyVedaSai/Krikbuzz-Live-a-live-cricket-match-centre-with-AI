"""The contract for real live-match providers.

A provider turns its own API into `LiveMatch` and `Delivery` objects. Nothing else in the app knows
which provider is in use. Add one by subclassing `CricketProvider` and listing it in live.py.
"""

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

from ..engine import Delivery


@dataclass
class Capabilities:
    """What a source can really tell us. The 3D scene labels itself from this."""

    ball_by_ball: bool = False
    shot_direction: bool = False
    tracking: bool = False

    @property
    def detail_level(self) -> str:
        return "tracked" if self.tracking else "event" if self.shot_direction else "estimated"


@dataclass
class LiveMatch:
    provider_id: str
    name: str
    format: str  # T20 | ODI | T10 | TEST | ...
    status: str
    venue: str
    teams: Tuple[str, str]
    shorts: Tuple[str, str]
    is_live: bool
    ball_by_ball: bool
    raw: Dict[str, Any] = field(default_factory=dict)

    @property
    def overs(self) -> Optional[int]:
        return {"T20": 20, "T20I": 20, "ODI": 50, "T10": 10}.get(self.format.upper())


@dataclass
class LiveFeed:
    """Every ball so far, in order, one list per innings."""

    batting: List[str]
    innings: List[List[Delivery]]
    status: str = ""
    finished: bool = False
    toss: str = ""
    official_scores: List[Tuple[int, int]] = field(default_factory=list)


class CricketProvider:
    key = "provider"
    label = "Provider"
    capabilities = Capabilities()
    calls_per_day = 1000

    def configured(self) -> bool:
        raise NotImplementedError

    async def live_matches(self) -> List[LiveMatch]:
        raise NotImplementedError

    async def feed(self, match: LiveMatch) -> LiveFeed:
        raise NotImplementedError
