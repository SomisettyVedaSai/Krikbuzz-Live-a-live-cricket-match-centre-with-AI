"""Super Over: the rules of the batting game. Pure functions, no database and no web.

The server bowls the ball and decides what the swing was worth. The browser only reports the shot and how many
milliseconds early or late it was. All names here are invented.

Angles are for a right-hander: 0 behind the wicket, 90 point, 180 straight, 270 square leg.
"""

import hashlib
import hmac
import random
from typing import Any, Dict, List, Optional, Tuple

BALLS, WICKETS = 6, 2
PERFECT, GOOD, OK, POOR = 45, 95, 165, 240  # milliseconds either side of contact

Slot = Tuple[str, int, float]
FIELDS: List[List[Slot]] = [
    [("Short third", 38, .42), ("Point", 84, .44), ("Extra cover", 134, .40), ("Midwicket", 226, .42), ("Deep cover", 108, .93), ("Long-off", 163, .92), ("Long-on", 198, .92), ("Deep midwicket", 244, .93), ("Deep square leg", 288, .93)],
    [("Third man", 40, .92), ("Point", 88, .42), ("Cover", 118, .40), ("Mid-off", 158, .38), ("Mid-on", 204, .38), ("Square leg", 272, .42), ("Deep midwicket", 240, .93), ("Fine leg", 326, .92), ("Long-on", 192, .93)],
    [("Short third", 32, .40), ("Deep point", 84, .93), ("Extra cover", 128, .40), ("Deep extra cover", 142, .93), ("Mid-off", 166, .36), ("Long-on", 204, .92), ("Midwicket", 236, .42), ("Deep square leg", 280, .93), ("Short fine leg", 324, .42)],
    [("Third man", 34, .92), ("Backward point", 68, .44), ("Deep cover", 112, .93), ("Mid-off", 156, .38), ("Long-off", 174, .93), ("Midwicket", 222, .42), ("Deep midwicket", 250, .93), ("Square leg", 278, .42), ("Fine leg", 322, .92)],
    [("Short third", 40, .42), ("Deep point", 92, .93), ("Cover", 116, .40), ("Long-off", 160, .92), ("Mid-on", 200, .38), ("Midwicket", 230, .42), ("Deep midwicket", 252, .93), ("Deep square leg", 290, .93), ("Short fine leg", 330, .42)],
]
BOWLERS = [("Ravish Tandel", "pace", "R"), ("Neil Cardew", "pace", "L"), ("Omar Falak", "spin", "R"), ("Tobias Wren", "pace", "R"), ("Jatin Solkar", "spin", "L")]

# (first angle, last angle, along the ground, in the air)
SHOTS = [(0, 22, "ramp", "ramp"), (22, 62, "late cut", "ramp"), (62, 104, "square cut", "square cut"), (104, 148, "cover drive", "lofted drive"), (148, 188, "straight drive", "lofted drive"),
         (188, 218, "on drive", "lofted drive"), (218, 256, "flick", "slog sweep"), (256, 302, "pull", "pull"), (302, 361, "glance", "ramp")]


def shot_name(angle: float, lofted: bool) -> str:
    return next((air if lofted else ground) for lo, hi, ground, air in SHOTS if lo <= angle % 360 < hi)


def seed_for(secret: str, key: str) -> str:
    """Daily deliveries are the same for everyone, and nobody can work out tomorrow's."""
    return hmac.new(secret.encode(), key.encode(), hashlib.sha256).hexdigest()


def target_for(mode: str, level: int, seed: str) -> int:
    return random.Random(f"{seed}:target").randint(14, 19) if mode == "daily" else min(28, 6 + 2 * level)


def bowl(seed: str, ball: int, level: int) -> Dict[str, Any]:
    over = random.Random(f"{seed}:over")
    name, kind, arm = over.choice(BOWLERS)
    r = random.Random(f"{seed}:ball:{ball}")
    quick = min(12, level)
    speed = round(r.uniform(112, 124) + quick * 1.6, 1) if kind == "pace" else round(r.uniform(74, 84) + quick, 1)
    line, length = round(r.uniform(-0.55, 0.85), 2), round(r.choice([r.uniform(.12, .3), r.uniform(.3, .5), r.uniform(.62, .85)]), 2)
    where = "outside off" if line > .32 else "at the pads" if line < -.18 else "at the stumps"
    what = "Short" if length > .6 else "Full" if length < .3 else "Good length"
    field = r.choice(FIELDS)
    return {"ball": ball, "bowler": name, "kind": kind, "arm": arm, "speed": speed, "line": line, "length": length, "hint": f"{what}, {where}",
            "field": [{"name": n, "angle": a, "frac": f} for n, a, f in field]}


def _apart(a: float, b: float) -> float:
    return abs((a - b + 180) % 360 - 180)


def suits(d: Dict[str, Any], angle: float) -> float:
    """How well a shot in that direction fits the ball that was bowled, from about 0.55 to 1."""
    short, full, off = d["length"] > .6, d["length"] < .3, 0 < angle % 360 < 180
    fit = .86
    square = min(_apart(angle, 90), _apart(angle, 270)) < 34
    straight = _apart(angle, 180) < 48
    if short:
        fit += .14 if square else -.2 if straight else 0
    if full:
        fit += .14 if straight else -.16 if square else 0
    if abs(d["line"] - .1) > .28 and not straight:
        fit += .08 if (d["line"] > 0) == off else -.22
    return max(.5, min(1.0, fit))


def swing(seed: str, d: Dict[str, Any], angle: Optional[int], lofted: bool, offset_ms: Optional[int]) -> Dict[str, Any]:
    """What one swing is worth. The same ball, shot and timing always give the same answer."""
    r = random.Random(f"{seed}:play:{d['ball']}:{angle}:{lofted}:{None if offset_ms is None else offset_ms // 15}")
    out: Dict[str, Any] = {"ball": d["ball"], "runs": 0, "wicket": None, "fielder": None, "angle": None, "distance": None, "shot": "leave", "timing": "left", "offset_ms": offset_ms}
    at_stumps = abs(d["line"] - .02) < .34 and d["length"] < .72
    if angle is None or offset_ms is None:
        if at_stumps:
            return {**out, "wicket": "bowled", "text": "No shot offered, and it hits the stumps."}
        return {**out, "text": "Left alone."}
    late = abs(offset_ms)
    side = "early" if offset_ms < 0 else "late"
    timing = "perfect" if late <= PERFECT else "good" if late <= GOOD else side
    if late > POOR:
        base = {**out, "shot": "play and miss", "timing": "miss"}
        if at_stumps and r.random() < .7:
            return {**base, "wicket": "bowled", "text": f"Much too {side}. Bowled."}
        return {**base, "text": f"Much too {side}. Nothing but air."}

    # An early swing drags the ball to leg, a late one slides it to off
    went = (angle - max(-26, min(26, offset_ms * .13)) + r.uniform(-4, 4)) % 360
    power = {True: 1.0}.get(late <= PERFECT, .84 if late <= GOOD else .6 if late <= OK else .34) * suits(d, angle)
    out.update(angle=round(went), shot=shot_name(went, lofted), timing=timing)
    near = min(d["field"], key=lambda f: _apart(went, f["angle"]))
    deep = min((f for f in d["field"] if f["frac"] > .7), key=lambda f: _apart(went, f["angle"]))
    ring = min((f for f in d["field"] if f["frac"] <= .7), key=lambda f: _apart(went, f["angle"]))
    to_deep, to_ring = _apart(went, deep["angle"]), _apart(went, ring["angle"])
    feel = {"perfect": "Perfectly timed", "good": "Well timed", "early": "Early on it", "late": "Late on it"}[timing]
    if power < .66 and timing in ("perfect", "good"):
        feel = "Timed it, but that was the wrong ball for the shot"

    def caught(f: Dict[str, Any], why: str) -> Dict[str, Any]:
        return {**out, "wicket": "caught", "fielder": f["name"], "angle": f["angle"], "distance": f["frac"], "text": f"{why} Caught at {f['name'].lower()}."}

    def scored(runs: int, distance: float, text: str) -> Dict[str, Any]:
        return {**out, "runs": runs, "distance": round(distance, 2), "text": f"{feel}. {text}"}

    if lofted:
        if power >= .83:
            return scored(6, r.uniform(1.08, 1.28), "It's gone, six!")
        if power >= .66:
            if to_deep < 13:
                return caught(deep, f"{feel}, straight at the fielder in the deep.") if r.random() < .62 else scored(1, deep["frac"], f"It drops just short of {deep['name'].lower()}.")
            return scored(6, 1.06, "Just clears the rope for six!") if r.random() < power - .3 else scored(4, 1.0, "One bounce and over the rope for four.")
        if to_ring < 24 or to_deep < 16:
            f = ring if to_ring < 24 else deep
            if r.random() < .6:
                return caught(f, f"{feel}. It goes straight up.")
        return scored(r.choice([1, 1, 2]), .62, "Skied, but it lands safely.")
    if power < .32 and r.random() < .3:
        return caught(near, f"{feel}. It loops off the edge.")
    if to_ring < 9 and power < .97:
        return scored(0, ring["frac"], f"Straight to {ring['name'].lower()}.")
    if to_ring < 9:
        return scored(1, ring["frac"], f"Hit so hard that {ring['name'].lower()} can only knock it down.")
    if to_deep > 15 and power >= .66:
        return scored(4, 1.0, "Through the gap for four!")
    if power >= .5:
        return scored(2 if to_deep > 9 else 1, deep["frac"] if to_deep <= 15 else .82, "Into the gap and they come back for two." if to_deep > 9 else f"{deep['name']} keeps it to one.")
    return scored(1 if to_ring > 15 else 0, .4 if to_ring > 15 else ring["frac"] * .8, "Dropped into space for a single." if to_ring > 15 else "It dribbles into the ring.")
