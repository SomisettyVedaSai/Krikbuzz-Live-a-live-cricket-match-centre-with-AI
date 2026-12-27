"""CricketData.org (formerly CricAPI). Free plan: 100 requests a day, all endpoints.

`currentMatches` lists matches, `match_bbb` returns every ball so far for matches it marks as having
ball-by-ball data. It gives no shot direction, so 3D scenes from it are estimated.
"""

from typing import Any, Dict, List

import httpx

from ..config import get_settings
from ..engine import Delivery
from .base import Capabilities, CricketProvider, LiveFeed, LiveMatch

BASE = "https://api.cricapi.com/v1"
_DISMISSALS = {"catch": "caught", "caught": "caught", "bowled": "bowled", "lbw": "lbw", "runout": "runout", "run out": "runout", "stumped": "stumped", "stumping": "stumped", "hitwicket": "hit wicket"}


def _name(x: Any) -> str:
    return str(x.get("name") or "") if isinstance(x, dict) else str(x or "")


def parse_balls(rows: List[Dict[str, Any]]) -> List[List[Delivery]]:
    """Turns the provider's flat list into innings. The non-striker is not in the feed, so it is inferred from who has batted."""
    innings: Dict[int, List[Delivery]] = {}
    pair: Dict[int, List[str]] = {}
    for r in sorted(rows, key=lambda r: r.get("n", 0)):
        i = int(r.get("inning", 0))
        batter, bowler = _name(r.get("batsman") or r.get("batter")), _name(r.get("bowler"))
        if not batter or not bowler:
            continue
        mates = pair.setdefault(i, [])
        if batter not in mates:
            mates.append(batter)
            del mates[:-2]
        other = next((n for n in mates if n != batter), "Batting partner")
        kind, extras = str(r.get("penalty") or "").lower().replace(" ", "").replace("-", ""), int(r.get("extras") or 0)
        d = Delivery(striker=batter, non_striker=other, bowler=bowler, runs_bat=int(r.get("runs") or 0), detail_level="estimated", source_ref=f"cd:{i}:{r.get('n')}")
        if kind.startswith("wide"):
            d.wides = max(1, extras)
        elif kind.startswith("noball"):
            d.noballs = max(1, extras)
        elif kind.startswith("legbye"):
            d.legbyes = extras
        elif kind.startswith("bye"):
            d.byes = extras
        elif extras:
            d.penalty = extras
        out = str(r.get("dismissal") or r.get("wicket") or "").lower()
        if out and out not in ("false", "none", "0"):
            d.wicket_type = next((v for k, v in _DISMISSALS.items() if k in out), "out")
            d.player_out = _name(r.get("outBatsman")) or batter
            d.fielder = _name(r.get("catcher") or r.get("fielder")) or None
            if d.player_out in mates:
                mates.remove(d.player_out)
        innings.setdefault(i, []).append(d)
    return [innings[i] for i in sorted(innings)]


class CricketDataProvider(CricketProvider):
    key = "cricketdata"
    label = "CricketData.org"
    capabilities = Capabilities(ball_by_ball=True)

    def __init__(self) -> None:
        self._key = get_settings().cricketdata_api_key.strip()
        self.calls_per_day = get_settings().cricketdata_daily_limit

    def configured(self) -> bool:
        return bool(self._key)

    async def _get(self, path: str, **params: Any) -> Any:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(f"{BASE}/{path}", params={"apikey": self._key, **params})
            resp.raise_for_status()
            body = resp.json()
        if body.get("status") != "success":
            raise RuntimeError(f"CricketData: {str(body.get('reason') or body.get('status'))[:120]}")
        return body["data"]

    async def raw_matches(self) -> List[Dict[str, Any]]:
        return [m for m in await self._get("currentMatches", offset=0) if isinstance(m, dict)]

    @staticmethod
    def to_live(m: Dict[str, Any]) -> LiveMatch:
        teams = (list(m.get("teams") or []) + ["Team A", "Team B"])[:2]
        info = {t.get("name"): t for t in m.get("teamInfo") or [] if isinstance(t, dict)}
        return LiveMatch(
            provider_id=str(m.get("id")), name=str(m.get("name") or " v ".join(teams)), format=str(m.get("matchType") or "").upper(), status=str(m.get("status") or ""),
            venue=str(m.get("venue") or ""), teams=(teams[0], teams[1]), shorts=tuple(str((info.get(t) or {}).get("shortname") or t[:3]).upper() for t in teams),  # type: ignore[arg-type]
            is_live=bool(m.get("matchStarted")) and not m.get("matchEnded"), ball_by_ball=bool(m.get("bbbEnabled")), raw=m,
        )

    async def live_matches(self) -> List[LiveMatch]:
        return [self.to_live(m) for m in await self.raw_matches()]

    async def feed(self, match: LiveMatch) -> LiveFeed:
        data = await self._get("match_bbb", id=match.provider_id)
        order = [next((t for t in match.teams if t.lower() in str(s.get("inning", "")).lower()), "") for s in data.get("score") or []]
        if not order:
            winner, choice = str(data.get("tossWinner") or ""), str(data.get("tossChoice") or "")
            first = next((t for t in match.teams if t.lower() == winner.lower()), match.teams[0])
            order = [first if choice != "bowl" else next(t for t in match.teams if t != first)]
        if len(order) == 1:
            order.append(next(t for t in match.teams if t != order[0]))
        return LiveFeed(
            batting=order, innings=parse_balls(data.get("bbb") or []), status=str(data.get("status") or ""), finished=bool(data.get("matchEnded")),
            toss=f"{data['tossWinner'].title()} won the toss and chose to {data.get('tossChoice')}" if data.get("tossWinner") else "",
            official_scores=[(int(s.get("r") or 0), int(s.get("w") or 0)) for s in data.get("score") or []],
        )
