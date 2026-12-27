"""Checks that stop an LLM from stating what the stored data does not say.

`verify_answer` binds each number to the thing it is said about. Checking only that a number exists
somewhere in the facts would let "Sharma has 38 runs" through when 38 is the team total.
"""

import re
from typing import Any, Dict, Iterable, List, Optional, Set

_NUM = re.compile(r"(?<![A-Za-z\d.])\d+(?:\.\d+)?")
_WORD_NUM = {w: float(i) for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve".split())}

# Claims a ball record cannot support unless the matching field is present
_CLAIMS = {
    "speed": (r"\b(?:kph|km/?h|mph|pace of|rapid|express pace|thunderbolt)\b", "ball_speed_kph"),
    "length": (r"\b(?:yorker|bouncer|full toss|short ball|half[- ]volley|good length|back of a length|slower ball|googly|doosra|carrom|off[- ]?break|leg[- ]?break|in-?swing\w*|out-?swing\w*|seam\w*)\b", None),
    "place": (r"\b(?:cover|covers|point|mid-?wicket|mid-?on|mid-?off|long-?on|long-?off|square leg|fine leg|third man|slip|slips|gully|leg side|off side|straight down)\b", "shot_region"),
    "scene": (r"\b(?:crowd|fans|stadium|stands|weather|rain|sun|record|career|century|fifty|history|captain|umpire)\b", None),
}
_EVENTS = {
    "six": r"\b(?:six|maximum|sixer)\b", "four": r"\b(?:four|boundary)\b",
    "wicket": r"\b(?:out!|wicket|bowled (?:him|her|them)|dismiss\w*|departs|gone!)\b",
}


def numbers_in(text: str) -> Set[float]:
    return {float(x) for x in _NUM.findall(text)}


def words_not_supported(text: str, category: str, ball: Optional[Dict[str, Any]] = None) -> List[str]:
    """Names the unsupported claims in a line of commentary. Empty means the line is safe."""
    low, bad = text.lower(), []
    for name, (pattern, needs) in _CLAIMS.items():
        hit = re.search(pattern, low)
        if not hit:
            continue
        if needs and ball and ball.get(needs):
            known = f"{ball.get('shot_region') or ''} {ball.get('shot_type') or ''}".lower()
            if name != "place" or hit.group(0).rstrip("s") in known:
                continue
        bad.append(name)
    if re.search(_EVENTS["six"], low) and category != "six" and not (ball and ball["runs_bat"] == 6):
        bad.append("six")
    if re.search(_EVENTS["four"], low) and category not in ("four", "six") and not (ball and ball["runs_bat"] == 4):
        bad.append("four")
    if re.search(_EVENTS["wicket"], low) and category not in ("caught", "bowled", "lbw", "runout", "stumped"):
        bad.append("wicket")
    return bad


_PROPER = re.compile(r"(?<![.!?] )(?<!^)\b[A-Z][a-z]{2,}\b")


def names_supported(text: str, source: str) -> bool:
    """A capitalised word in mid-sentence is a name. It has to be somewhere in the source text."""
    known = set(re.findall(r"[a-z]{3,}", source.lower()))
    return all(w.lower() in known for w in _PROPER.findall(text.strip()))


# ---------- answers ----------
def _walk(obj: Any) -> Iterable[float]:
    if isinstance(obj, bool) or obj is None:
        return
    if isinstance(obj, (int, float)):
        yield float(obj)
    elif isinstance(obj, str):
        yield from numbers_in(obj)
    elif isinstance(obj, dict):
        for v in obj.values():
            yield from _walk(v)
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            yield from _walk(v)


def _close(x: float, allowed: Iterable[float]) -> bool:
    return any(abs(x - a) < 1e-6 or (x == int(x) and round(a) == x and abs(a - x) < 0.5 and a != int(a)) or abs(x - round(a, 1)) < 1e-6 for a in allowed)


# phrase after (or before) a number -> the fields it must match for a player
_UNITS = [
    (r"(?:runs?\b|\(\d+\)|off\b|not out)", ("runs",)), (r"balls?\b", ("balls", "legal_balls")), (r"(?:fours?\b|x ?4\b)", ("fours",)),
    (r"(?:sixes\b|six\b|x ?6\b)", ("sixes",)), (r"wickets?\b", ("wickets",)), (r"overs?\b", ("overs",)), (r"(?:dots?|dot balls?)\b", ("dots",)),
    (r"maidens?\b", ("maidens",)),
]


def _surname(name: str) -> str:
    return re.sub(r"[^\w' -]", "", name).split()[-1].lower()


def verify_answer(answer: str, facts: Dict[str, Any], extra: Any = None) -> bool:
    """True when every number exists in the evidence and every player statistic belongs to that player."""
    everything = set(_walk(facts)) | set(_walk(extra))
    everything |= {round(n) * 1.0 for n in everything if n != int(n)}
    for n in numbers_in(answer):
        if not _close(n, everything):
            return False

    players: Dict[str, List[Dict[str, Any]]] = {}
    for row in [*facts.get("top_scorers", []), *facts.get("top_bowlers", [])]:
        players.setdefault(_surname(row["name"]), []).append(row)
    for clause in re.split(r"(?<=[.!?;])\s+|,\s+(?=while|but|and [A-Z])|\bwhile\b|\bwhereas\b", answer):
        low = clause.lower()
        named = [s for s in players if re.search(rf"\b{re.escape(s)}\b", low)]
        if len(named) != 1:
            continue  # a sentence about two players is covered by the existence check above
        rows = players[named[0]]
        for m in _NUM.finditer(clause):
            tail = clause[m.end():m.end() + 12].lstrip().lower()
            for pattern, fields in _UNITS:
                if re.match(pattern, tail):
                    own = {float(r[f]) for r in rows for f in fields if isinstance(r.get(f), (int, float)) or str(r.get(f, "")).replace(".", "", 1).isdigit()}
                    own |= set(_walk(extra))
                    if own and not _close(float(m.group()), own):
                        return False
                    break
    return True
