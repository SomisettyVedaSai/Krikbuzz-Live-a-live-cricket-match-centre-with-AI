"""Sportmonks cricket API v2 (docs.sportmonks.com/v2/cricket-api). Ball by ball through the `balls` include.

Its free plan has covered T20 internationals, the Big Bash and the CSA T20 Challenge; check your account,
because plans change. No shot direction or tracking, so 3D scenes from it are estimated.
"""

from typing import Any, Dict, List

import httpx

from ..config import get_settings
from ..engine import Delivery
from .base import Capabilities, CricketProvider, LiveFeed, LiveMatch

BASE = "https://cricket.sportmonks.com/api/v2.0"
_BALL_INCLUDE = "balls.batsman,balls.bowler,balls.score,balls.batsmanone,balls.batsmantwo,balls.batsmanout,balls.catchstump,balls.runoutby,localteam,visitorteam,venue,runs,tosswon"


def _unwrap(x: Any) -> Any:
    return x["data"] if isinstance(x, dict) and set(x) == {"data"} else x


def _who(x: Any) -> str:
    x = _unwrap(x)
    return str(x.get("fullname") or "") if isinstance(x, dict) else ""


def parse_ball(b: Dict[str, Any]) -> Delivery:
    s = _unwrap(b.get("score")) or {}
    label = str(s.get("name") or "").lower()
    striker = _who(b.get("batsman"))
    pair = [_who(b.get("batsmanone")), _who(b.get("batsmantwo"))]
    runs, bye, legbye, noball = int(s.get("runs") or 0), int(s.get("bye") or 0), int(s.get("leg_bye") or 0), int(s.get("noball") or 0)
    wide = "wide" in label
    d = Delivery(
        striker=striker, non_striker=next((p for p in pair if p and p != striker), "Batting partner"), bowler=_who(b.get("bowler")),
        runs_bat=0 if wide else runs, wides=max(1, runs) if wide else 0, noballs=noball, byes=bye, legbyes=legbye, detail_level="estimated", source_ref=f"sm:{b.get('id')}",
    )
    if s.get("is_wicket") or s.get("out"):
        catcher, thrower = _who(b.get("catchstump")), _who(b.get("runoutby"))
        d.wicket_type = ("runout" if thrower or "run out" in label else "stumped" if "stump" in label else "lbw" if "lbw" in label else "caught" if catcher or "catch" in label else "bowled")
        d.player_out = _who(b.get("batsmanout")) or striker
        d.fielder = thrower or catcher or None
    return d


class SportmonksProvider(CricketProvider):
    key = "sportmonks"
    label = "Sportmonks"
    capabilities = Capabilities(ball_by_ball=True)
    calls_per_day = 180 * 24

    def __init__(self) -> None:
        self._token = get_settings().sportmonks_api_key.strip()

    def configured(self) -> bool:
        return bool(self._token)

    async def _get(self, path: str, include: str) -> Any:
        async with httpx.AsyncClient(timeout=12) as client:
            resp = await client.get(f"{BASE}/{path}", params={"api_token": self._token, "include": include})
            resp.raise_for_status()
            return resp.json()["data"]

    @staticmethod
    def to_live(m: Dict[str, Any]) -> LiveMatch:
        a, b, v = _unwrap(m.get("localteam")) or {}, _unwrap(m.get("visitorteam")) or {}, _unwrap(m.get("venue")) or {}
        names = (str(a.get("name") or "Home"), str(b.get("name") or "Away"))
        return LiveMatch(
            provider_id=str(m["id"]), name=f"{names[0]} v {names[1]}, {m.get('round') or m.get('type')}", format=str(m.get("type") or "").upper(), status=str(m.get("status") or ""),
            venue=str(v.get("name") or ""), teams=names, shorts=(str(a.get("code") or names[0][:3]).upper(), str(b.get("code") or names[1][:3]).upper()),
            is_live=bool(m.get("live")) and "Innings" in str(m.get("status")), ball_by_ball=True, raw=m,
        )

    async def live_matches(self) -> List[LiveMatch]:
        return [self.to_live(m) for m in await self._get("livescores", "localteam,visitorteam,venue,runs")]

    async def feed(self, match: LiveMatch) -> LiveFeed:
        m = await self._get(f"fixtures/{match.provider_id}", _BALL_INCLUDE)
        teams = {(_unwrap(m.get(k)) or {}).get("id"): (_unwrap(m.get(k)) or {}).get("name") for k in ("localteam", "visitorteam")}
        groups: Dict[str, List[Dict[str, Any]]] = {}
        for b in _unwrap(m.get("balls")) or []:
            groups.setdefault(str(b.get("scoreboard") or "S1"), []).append(b)
        order, innings = [], []
        for key in sorted(groups):
            rows = sorted(groups[key], key=lambda b: b["id"])
            order.append(str(teams.get(rows[0].get("team_id")) or match.teams[len(order) % 2]))
            innings.append([parse_ball(b) for b in rows])
        if len(order) == 1:
            order.append(next(t for t in match.teams if t != order[0]))
        toss = (_unwrap(m.get("tosswon")) or {}).get("name")
        return LiveFeed(
            batting=order or list(match.teams), innings=innings, status=str(m.get("note") or m.get("status") or ""), finished=str(m.get("status")) == "Finished",
            toss=f"{toss} won the toss and chose {m.get('elected')}" if toss else "",
            official_scores=[(int(r.get("score") or 0), int(r.get("wickets") or 0)) for r in sorted(_unwrap(m.get("runs")) or [], key=lambda r: r.get("inning", 0))],
        )
