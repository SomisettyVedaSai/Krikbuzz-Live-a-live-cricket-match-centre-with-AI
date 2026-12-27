"""One vocabulary of cricket shots, shared by the simulator, commentary, analytics and the 3D scene.

Angles are measured around the striker for a RIGHT-hander: 0 is straight behind the wicket,
90 is square on the off side (point), 180 is straight back past the bowler, 270 is square leg.
A left-hander uses the same numbers; the 3D scene and wagon wheel mirror them.
"""

import random
from typing import Dict, List, NamedTuple, Optional, Tuple


class Shot(NamedTuple):
    label: str
    region: str
    lo: int
    hi: int
    air: bool  # may be hit in the air


REGIONS: List[Tuple[str, int, int]] = [
    ("behind the wicket", 0, 8), ("third man", 8, 48), ("backward point", 48, 78), ("point", 78, 100),
    ("cover", 100, 130), ("extra cover", 130, 148), ("mid-off", 148, 172), ("straight", 172, 188),
    ("mid-on", 188, 212), ("midwicket", 212, 254), ("square leg", 254, 284), ("backward square leg", 284, 314),
    ("fine leg", 314, 352), ("behind the wicket", 352, 361),
]


def region_for_angle(angle: float) -> str:
    a = angle % 360
    return next(name for name, lo, hi in REGIONS if lo <= a < hi)


SHOTS: Dict[str, Shot] = {
    "leave": Shot("leaves it alone", "", 0, 0, False),
    "play and miss": Shot("plays and misses", "", 0, 0, False),
    "forward defence": Shot("forward defence", "mid-off", 140, 200, False),
    "back-foot defence": Shot("back-foot defence", "point", 90, 200, False),
    "cover drive": Shot("cover drive", "cover", 106, 138, True),
    "straight drive": Shot("straight drive", "straight", 164, 194, True),
    "on drive": Shot("on drive", "mid-on", 194, 214, False),
    "lofted drive": Shot("lofted drive", "straight", 150, 206, True),
    "square cut": Shot("square cut", "point", 74, 100, False),
    "late cut": Shot("late cut", "third man", 26, 52, False),
    "back-foot punch": Shot("back-foot punch", "cover", 98, 128, False),
    "flick": Shot("flick", "midwicket", 224, 262, True),
    "pull": Shot("pull", "midwicket", 232, 274, True),
    "hook": Shot("hook", "backward square leg", 284, 322, True),
    "sweep": Shot("sweep", "square leg", 262, 304, True),
    "slog sweep": Shot("slog sweep", "midwicket", 226, 258, True),
    "ramp": Shot("ramp", "fine leg", 332, 358, True),
    "glance": Shot("leg glance", "fine leg", 304, 340, False),
    "edge": Shot("edge", "behind the wicket", 8, 34, True),
}

_BY_RUNS = {
    0: [("forward defence", 30), ("back-foot defence", 16), ("play and miss", 16), ("leave", 8), ("cover drive", 8),
        ("flick", 7), ("square cut", 6), ("straight drive", 5), ("sweep", 4)],
    1: [("flick", 20), ("cover drive", 14), ("back-foot punch", 13), ("on drive", 10), ("glance", 10), ("late cut", 9),
        ("pull", 9), ("sweep", 8), ("square cut", 7)],
    2: [("flick", 20), ("cover drive", 18), ("pull", 16), ("glance", 12), ("back-foot punch", 12), ("sweep", 12), ("on drive", 10)],
    3: [("cover drive", 30), ("straight drive", 25), ("flick", 25), ("square cut", 20)],
    4: [("cover drive", 22), ("pull", 16), ("square cut", 15), ("straight drive", 12), ("flick", 12), ("sweep", 7),
        ("late cut", 6), ("lofted drive", 6), ("ramp", 4)],
    6: [("lofted drive", 34), ("slog sweep", 22), ("pull", 22), ("flick", 8), ("hook", 7), ("ramp", 7)],
}
_CAUGHT = [("lofted drive", 34), ("pull", 22), ("slog sweep", 16), ("cover drive", 12), ("hook", 8), ("flick", 8)]
_MISSED = {"bowled": [("cover drive", 30), ("play and miss", 30), ("slog sweep", 20), ("forward defence", 20)],
           "lbw": [("flick", 40), ("sweep", 30), ("forward defence", 30)],
           "stumped": [("lofted drive", 60), ("play and miss", 40)]}


def _pick(rng: random.Random, table: List[Tuple[str, int]], spin: bool) -> str:
    # Sweeps belong to spin, hooks and ramps to pace
    skip = {"hook", "ramp"} if spin else {"sweep", "slog sweep"}
    rows = [(k, w * (0.15 if k in skip else 1)) for k, w in table]
    return rng.choices([k for k, _ in rows], weights=[w for _, w in rows])[0]


def simulate_shot(rng: random.Random, runs_bat: int, extra: Optional[str], wicket: Optional[str], keeper_catch: bool, spin: bool) -> dict:
    """Chooses a shot whose direction, distance and pitching point agree with the result of the ball."""
    if extra in ("wide",):
        return {"shot_type": "leave", "shot_region": None, "shot_angle": None, "shot_distance": None}
    if extra in ("bye", "legbye") or (wicket in _MISSED):
        key = _pick(rng, _MISSED.get(wicket or "lbw", _MISSED["lbw"]), spin)
        return {"shot_type": key, "shot_region": None, "shot_angle": None, "shot_distance": None}
    if wicket == "caught":
        key = "edge" if keeper_catch else _pick(rng, _CAUGHT, spin)
        dist = rng.uniform(0.18, 0.2) if keeper_catch else rng.uniform(0.42, 0.9)
    else:
        key = _pick(rng, _BY_RUNS.get(runs_bat, _BY_RUNS[2]), spin)
        dist = {0: rng.uniform(0.08, 0.34), 1: rng.uniform(0.4, 0.86), 2: rng.uniform(0.62, 0.9), 3: rng.uniform(0.86, 0.96),
                4: 1.0, 6: rng.uniform(1.05, 1.32)}.get(runs_bat, 0.7)
    if key in ("leave", "play and miss"):
        return {"shot_type": key, "shot_region": None, "shot_angle": None, "shot_distance": None}
    s = SHOTS[key]
    angle = 4 if keeper_catch and wicket == "caught" else rng.randint(s.lo, s.hi)
    return {"shot_type": key, "shot_region": region_for_angle(angle), "shot_angle": angle, "shot_distance": round(dist, 2)}


def simulate_pitch(rng: random.Random, shot: Optional[str], extra: Optional[str], spin: bool) -> Tuple[float, float]:
    """(line, length). Line -1 leg to 1 off. Length 0 yorker to 1 bouncer."""
    if extra == "wide":
        return round(rng.choice([-1.0, 1.0, 1.0]), 2), round(rng.uniform(0.3, 0.6), 2)
    short, full = ("pull", "hook", "square cut", "back-foot punch", "late cut", "back-foot defence"), ("cover drive", "straight drive", "on drive", "lofted drive", "sweep", "slog sweep", "flick")
    length = rng.uniform(0.62, 0.92) if shot in short else rng.uniform(0.12, 0.42) if shot in full else rng.uniform(0.35, 0.6)
    if spin:
        length = min(length, 0.7)
    off, leg = ("cover drive", "square cut", "late cut", "back-foot punch", "leave", "edge", "play and miss"), ("flick", "glance", "pull", "hook", "sweep", "on drive")
    line = rng.uniform(0.25, 0.7) if shot in off else rng.uniform(-0.45, 0.05) if shot in leg else rng.uniform(-0.15, 0.35)
    return round(line, 2), round(length, 2)
