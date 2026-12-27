"""Real matches from Cricsheet's open ball-by-ball archive (ODC-BY 1.0, https://cricsheet.org).

The archive records who faced, who bowled, the runs, extras and dismissals of every ball. It does not
record shot type, direction or speed, so those stay None here and the 3D scene marks them as estimated.
"""

import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List

from ..engine import Delivery, plural
from ..players import card

DATA = Path(__file__).resolve().parent.parent / "data" / "replays"
ATTRIBUTION = "Ball-by-ball data: Cricsheet (cricsheet.org), Open Data Commons Attribution License 1.0"

# room id -> Cricsheet id, wicketkeepers, and where a brand new installation joins the match as (innings, over).
# Keepers are not in the archive; they are public facts added by hand.
REPLAYS: Dict[str, Dict[str, Any]] = {
    "ind-nz-2017": {"file": "1120094", "keepers": ("MS Dhoni", "GD Phillips"), "join": (2, 5)},  # Kohli has just faced Boult
    "ind-nz-final-2026": {"file": "1512773", "keepers": ("Ishan Kishan", "TL Seifert"), "join": (2, 4)},
    "ind-pak-2022": {"file": "1298150", "keepers": ("KD Karthik", "Mohammad Rizwan"), "join": (2, 16)},
    "ind-sa-final-2024": {"file": "1415755", "keepers": ("RR Pant", "Q de Kock"), "join": (2, 14)},
}
TEAMS = {
    "India": ("IND", "#1f6fd6"), "New Zealand": ("NZ", "#3b4147"), "Pakistan": ("PAK", "#1c8a4e"), "South Africa": ("SA", "#0b7d60"),
    "Australia": ("AUS", "#e0b21c"), "England": ("ENG", "#c8313f"), "Sri Lanka": ("SL", "#1c3f94"), "West Indies": ("WI", "#8a1538"),
    "Bangladesh": ("BAN", "#0b6b4f"), "Afghanistan": ("AFG", "#2554c7"), "Ireland": ("IRE", "#2f9e44"), "Zimbabwe": ("ZIM", "#d0342c"),
}
_KIND = {"run out": "runout", "caught and bowled": "caught"}


def parse_innings(raw: Dict[str, Any]) -> List[Delivery]:
    """One Cricsheet innings as deliveries, with the next pair filled in from the ball that followed."""
    out: List[Delivery] = []
    for over in raw["overs"]:
        for b in over["deliveries"]:
            ex = b.get("extras", {})
            d = Delivery(
                striker=b["batter"], non_striker=b["non_striker"], bowler=b["bowler"], runs_bat=b["runs"]["batter"],
                wides=ex.get("wides", 0), noballs=ex.get("noballs", 0), byes=ex.get("byes", 0), legbyes=ex.get("legbyes", 0), penalty=ex.get("penalty", 0),
                detail_level="estimated",
            )
            for w in b.get("wickets", []):
                if w["kind"] in ("retired hurt", "retired not out"):
                    d.retired = w["player_out"]
                elif d.wicket_type is None:
                    d.wicket_type, d.player_out = _KIND.get(w["kind"], w["kind"]), w["player_out"]
                    named = [f["name"] for f in w.get("fielders", []) if "name" in f]
                    d.fielder = b["bowler"] if w["kind"] == "caught and bowled" else named[0] if named else None
            out.append(d)
    for this, following in zip(out, out[1:]):
        this.next_striker, this.next_non_striker = following.striker, following.non_striker
    return out


def official_result(info: Dict[str, Any]) -> str:
    o = info["outcome"]
    if "winner" not in o:
        return {"tie": "Match tied", "no result": "No result"}.get(o.get("result", ""), "")
    by = o.get("by", {})
    return f"{o['winner']} won by {plural(by['runs'], 'run') if 'runs' in by else plural(by.get('wickets', 0), 'wicket')}"


class Replay:
    def __init__(self, room: str) -> None:
        spec = REPLAYS[room]
        self.room = room
        self.file_id = spec["file"]
        self.raw = json.loads((DATA / f"{spec['file']}.json").read_text(encoding="utf-8"))
        self.info = self.raw["info"]
        self.innings = [parse_innings(i) for i in self.raw["innings"] if not i.get("super_over")]
        self.deliveries = [d for inn in self.innings for d in inn]
        self.batting_first = self.raw["innings"][0]["team"]
        self.keepers = set(spec["keepers"])

    def head_start(self) -> int:
        """Balls bowled before the joining point."""
        innings, over = REPLAYS[self.room]["join"]
        before = sum(len(i) for i in self.innings[: innings - 1])
        return before + sum(len(o["deliveries"]) for o in self.raw["innings"][innings - 1]["overs"][:over])

    def next(self, bowled: int) -> Delivery:
        return self.deliveries[min(bowled, len(self.deliveries) - 1)]

    def squads(self) -> Dict[str, List[Dict[str, Any]]]:
        return {team: [{**card(n), "keeper": n in self.keepers} for n in names] for team, names in self.info["players"].items()}

    def match_fields(self) -> Dict[str, Any]:
        i, ev = self.info, self.info.get("event", {})
        a = self.batting_first
        b = next(t for t in i["teams"] if t != a)
        stage = ev.get("stage") or (f"Match {ev['match_number']}" if ev.get("match_number") else "")
        toss = i["toss"]
        return {
            "title": f"{a} v {b}", "series": ", ".join(x for x in (ev.get("name"), stage, i["dates"][0][:4]) if x),
            "venue": i["venue"] if (i.get("city") or "") in i["venue"] else f"{i['venue']}, {i['city']}",
            "format": "T20I", "team_a": a, "team_a_short": TEAMS[a][0], "team_a_color": TEAMS[a][1],
            "team_b": b, "team_b_short": TEAMS[b][0], "team_b_color": TEAMS[b][1], "overs_per_innings": i["overs"], "batting_first": a,
            "toss_text": f"{toss['winner']} won the toss and chose to {'bat' if toss['decision'] == 'bat' else 'bowl'}",
            "attribution": ATTRIBUTION, "provider": "cricsheet", "provider_match_id": self.file_id,
            "squads_json": json.dumps(self.squads(), ensure_ascii=False),
            "info_json": json.dumps({
                "played_on": i["dates"][0], "official_result": official_result(i), "player_of_match": (i.get("player_of_match") or [None])[0],
                "umpires": i.get("officials", {}).get("umpires", []), "source_url": f"https://cricsheet.org/matches/{self.file_id}/",
            }, ensure_ascii=False),
        }


@lru_cache
def _load(room: str) -> Replay:
    return Replay(room)


def replay(match_or_room: Any) -> Replay:
    return _load(match_or_room if isinstance(match_or_room, str) else match_or_room.id)
