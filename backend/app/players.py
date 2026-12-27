"""Player facts: names, roles, handedness and bowling style, plus open-data T20I statistics.

Style facts are hand-entered public knowledge. Anything not listed is reported as unknown, never guessed.
No photographs are bundled: the app shows a drawn kit avatar unless a licensed image is supplied
(see docs/ASSETS.md) or a data provider returns one with its own licence.
"""

import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Optional

_STATS = Path(__file__).resolve().parent / "data" / "player_stats.json"

# name: (full name, role, bat hand, bowling arm, bowling kind, bowling style)
# role: bat | wk | all | bowl    kind: pace | spin | None
_P: Dict[str, tuple] = {}


def _add(block: str) -> None:
    for line in block.strip().splitlines():
        name, full, role, bat, arm, kind, style = [c.strip() or None for c in line.split("|")]
        _P[name] = (full, role, bat, arm, kind, style)


_add("""
KL Rahul|KL Rahul|wk|R||| 
Ishan Kishan|Ishan Kishan|wk|L|||
RG Sharma|Rohit Sharma|bat|R|R|spin|Right-arm off break
V Kohli|Virat Kohli|bat|R|R|pace|Right-arm medium
RR Pant|Rishabh Pant|wk|L|||
HH Pandya|Hardik Pandya|all|R|R|pace|Right-arm fast-medium
RA Jadeja|Ravindra Jadeja|all|L|L|spin|Slow left-arm orthodox
SN Thakur|Shardul Thakur|bowl|R|R|pace|Right-arm medium
Mohammed Shami|Mohammed Shami|bowl|R|R|pace|Right-arm fast
JJ Bumrah|Jasprit Bumrah|bowl|R|R|pace|Right-arm fast
CV Varun|Varun Chakravarthy|bowl|R|R|spin|Leg break googly
SV Samson|Sanju Samson|wk|R|||
Abhishek Sharma|Abhishek Sharma|all|L|L|spin|Slow left-arm orthodox
SA Yadav|Suryakumar Yadav|bat|R|R|spin|Right-arm off break
Tilak Varma|Tilak Varma|bat|L|R|spin|Right-arm off break
S Dube|Shivam Dube|all|L|R|pace|Right-arm medium
AR Patel|Axar Patel|all|L|L|spin|Slow left-arm orthodox
Arshdeep Singh|Arshdeep Singh|bowl|L|L|pace|Left-arm fast-medium
KD Karthik|Dinesh Karthik|wk|R|||
R Ashwin|Ravichandran Ashwin|all|R|R|spin|Right-arm off break
B Kumar|Bhuvneshwar Kumar|bowl|R|R|pace|Right-arm medium-fast
Kuldeep Yadav|Kuldeep Yadav|bowl|L|L|spin|Left-arm wrist spin
MJ Guptill|Martin Guptill|bat|R|R|spin|Right-arm off break
DJ Mitchell|Daryl Mitchell|all|R|R|pace|Right-arm medium
KS Williamson|Kane Williamson|bat|R|R|spin|Right-arm off break
DP Conway|Devon Conway|wk|L|||
GD Phillips|Glenn Phillips|all|R|R|spin|Right-arm off break
JDS Neesham|James Neesham|all|L|R|pace|Right-arm medium-fast
MJ Santner|Mitchell Santner|all|L|L|spin|Slow left-arm orthodox
AF Milne|Adam Milne|bowl|R|R|pace|Right-arm fast
TG Southee|Tim Southee|bowl|R|R|pace|Right-arm fast-medium
IS Sodhi|Ish Sodhi|bowl|R|R|spin|Leg break googly
TA Boult|Trent Boult|bowl|R|L|pace|Left-arm fast-medium
C Munro|Colin Munro|bat|L|R|pace|Right-arm medium
TC Bruce|Tom Bruce|bat|R|R|spin|Right-arm off break
C de Grandhomme|Colin de Grandhomme|all|R|R|pace|Right-arm fast-medium
HM Nicholls|Henry Nicholls|bat|L|||
S Dhawan|Shikhar Dhawan|bat|L|||
SS Iyer|Shreyas Iyer|bat|R|||
MS Dhoni|MS Dhoni|wk|R|||
Mohammed Siraj|Mohammed Siraj|bowl|R|R|pace|Right-arm fast
YS Chahal|Yuzvendra Chahal|bowl|R|R|spin|Leg break googly
TL Seifert|Tim Seifert|wk|R|||
FH Allen|Finn Allen|bat|R|||
R Ravindra|Rachin Ravindra|all|L|L|spin|Slow left-arm orthodox
MS Chapman|Mark Chapman|bat|L|L|spin|Slow left-arm orthodox
MJ Henry|Matt Henry|bowl|R|R|pace|Right-arm fast-medium
LH Ferguson|Lockie Ferguson|bowl|R|R|pace|Right-arm fast
JA Duffy|Jacob Duffy|bowl|R|R|pace|Right-arm fast-medium
Mohammad Rizwan|Mohammad Rizwan|wk|R|||
Babar Azam|Babar Azam|bat|R|R|spin|Right-arm off break
Shan Masood|Shan Masood|bat|L|R|pace|Right-arm medium
Iftikhar Ahmed|Iftikhar Ahmed|all|R|R|spin|Right-arm off break
Shadab Khan|Shadab Khan|all|R|R|spin|Leg break googly
Haider Ali|Haider Ali|bat|R|||
Mohammad Nawaz|Mohammad Nawaz|all|L|L|spin|Slow left-arm orthodox
Asif Ali|Asif Ali|bat|R|||
Shaheen Shah Afridi|Shaheen Shah Afridi|bowl|L|L|pace|Left-arm fast
Haris Rauf|Haris Rauf|bowl|R|R|pace|Right-arm fast
Naseem Shah|Naseem Shah|bowl|R|R|pace|Right-arm fast
RR Hendricks|Reeza Hendricks|bat|R|||
Q de Kock|Quinton de Kock|wk|L|||
AK Markram|Aiden Markram|all|R|R|spin|Right-arm off break
T Stubbs|Tristan Stubbs|bat|R|R|spin|Right-arm off break
H Klaasen|Heinrich Klaasen|wk|R|||
DA Miller|David Miller|bat|L|||
M Jansen|Marco Jansen|all|R|L|pace|Left-arm fast
KA Maharaj|Keshav Maharaj|bowl|R|L|spin|Slow left-arm orthodox
K Rabada|Kagiso Rabada|bowl|L|R|pace|Right-arm fast
A Nortje|Anrich Nortje|bowl|R|R|pace|Right-arm fast
T Shamsi|Tabraiz Shamsi|bowl|R|L|spin|Left-arm wrist spin
""")

# Simulated squads. Same column order, minus the full name: these are game characters in a made-up league.
SIM_SQUADS: Dict[str, List[tuple]] = {
    # Invented people. Made-up runs should never sit beside a real cricketer's name.
    "Mumbai Mavericks": [
        ("Aarush Kelkar", "bat", "R", "R", "spin"), ("Nikhil Barve", "wk", "L", None, None), ("Rohan Satpute", "bat", "R", None, None),
        ("Ishaan Wagle", "bat", "L", "R", "spin"), ("Dev Marathe", "all", "R", "R", "pace"), ("Kunal Phadke", "all", "R", "R", "spin"),
        ("Tobias Hallett", "all", "R", "R", "pace"), ("Mitchell Ferrow", "all", "L", "L", "spin"), ("Sameer Bhosle", "bowl", "R", "R", "pace"),
        ("Yash Gokhale", "bowl", "R", "R", "pace"), ("Lachlan Dreyer", "bowl", "R", "L", "pace"),
    ],
    "Bengaluru Blazers": [
        ("Vihaan Hegde", "bat", "R", None, None), ("Oliver Prynne", "wk", "R", None, None), ("Karthik Bellary", "bat", "R", None, None),
        ("Gareth Linwood", "all", "R", "R", "spin"), ("Arjun Shenoy", "bat", "R", None, None), ("Marcus Tully", "bat", "R", None, None),
        ("Pranav Udupa", "all", "L", "L", "spin"), ("Naveen Gowdar", "bowl", "R", "R", "pace"), ("Joel Strand", "bowl", "L", "R", "pace"),
        ("Adil Savanur", "bowl", "L", "L", "pace"), ("Suhas Kamath", "bowl", "R", "R", "spin"),
    ],
    "Chennai Kings": [
        ("Surya Raghavan", "bat", "R", None, None), ("Daniel Coxon", "bat", "L", None, None), ("Rhys Tamihana", "all", "L", "L", "spin"),
        ("Shivam Elango", "all", "L", "R", "pace"), ("Hari Subbiah", "all", "L", "L", "spin"), ("Madhav Selvam", "wk", "R", None, None),
        ("Sam Ollerton", "all", "L", "L", "pace"), ("Bala Murugesan", "all", "R", "R", "spin"), ("Dilan Weeraman", "bowl", "R", "R", "pace"),
        ("Faiz Marican", "bowl", "R", "L", "pace"), ("Zahir Mangal", "bowl", "L", "L", "spin"),
    ],
    "Kolkata Knights": [
        ("Shane Baptist", "all", "L", "R", "spin"), ("Ruan Viljee", "wk", "L", None, None), ("Anirban Lahkar", "bat", "R", None, None),
        ("Vedant Dutta", "all", "L", "R", "pace"), ("Ritwik Sanyal", "bat", "L", None, None), ("Andre Cumberbatch", "all", "R", "R", "pace"),
        ("Jevon Prescod", "bat", "R", None, None), ("Harsh Bagchi", "bowl", "R", "R", "pace"), ("Varun Mitter", "bowl", "R", "R", "spin"),
        ("Anton Groenewald", "bowl", "R", "R", "pace"), ("Sourav Patra", "bowl", "R", "R", "pace"),
    ],
}

ROLE_LABEL = {"bat": "Batter", "wk": "Wicketkeeper-batter", "all": "All-rounder", "bowl": "Bowler"}


@lru_cache
def _stats() -> Dict[str, Any]:
    return json.loads(_STATS.read_text(encoding="utf-8")) if _STATS.exists() else {"players": {}}


def _key(name: str) -> str:
    """Archive data says "V Kohli", live feeds say "Virat Kohli"."""
    return name if name in _P else next((k for k, v in _P.items() if v[0] == name), name)


def card(name: str) -> Dict[str, Any]:
    """Compact facts for a squad list. Unknown values are None."""
    full, role, bat, arm, kind, style = _P.get(_key(name), (name, None, None, None, None, None))
    return {"name": name, "full_name": full, "role": role, "bat_hand": bat, "bowl_arm": arm, "bowl_kind": kind, "bowl_style": style}


def sim_card(row: tuple) -> Dict[str, Any]:
    name, role, bat, arm, kind = row
    return {"name": name, "full_name": name, "role": role, "bat_hand": bat, "bowl_arm": arm, "bowl_kind": kind, "bowl_style": None}


def profile(name: str) -> Optional[Dict[str, Any]]:
    name = _key(name)
    if name not in _P:
        return None
    s = _stats()
    row = s["players"].get(name)
    return {
        **card(name),
        "role_label": ROLE_LABEL.get(_P[name][1] or "", "Player"),
        "team": row["team"] if row else None,
        "t20i": row and {"batting": row["batting"], "bowling": row["bowling"], "scope": s["scope"], "through": s["through"],
                          "caveat": s["caveat"], "license": s["license"]},
        "style_source": "Hand-entered public facts",
    }
