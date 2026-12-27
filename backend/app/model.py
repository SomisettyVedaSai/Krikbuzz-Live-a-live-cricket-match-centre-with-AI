"""Win probability, projections and next-ball chances.

A small logistic model trained on real T20 internationals (tools/train_match_model.py). Every number
it returns is an estimate and the API always labels it as one.
"""

import json
import math
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

_PATH = Path(__file__).resolve().parent / "model_data" / "t20_model.json"
# Ten equally likely points of a normal distribution
_DECILES = (-1.645, -1.036, -0.674, -0.385, -0.126, 0.126, 0.385, 0.674, 1.036, 1.645)


@lru_cache
def load_model() -> Dict[str, Any]:
    return json.loads(_PATH.read_text(encoding="utf-8"))


def _sigmoid(z: float) -> float:
    return 1.0 / (1.0 + math.exp(-max(-35.0, min(35.0, z))))


def chase_probability(need: float, balls_left: int, wickets_in_hand: int) -> float:
    """P(side batting second wins)."""
    if need <= 0:
        return 1.0
    if balls_left <= 0 or wickets_in_hand <= 0 or need > balls_left * 6:
        return 0.0
    # The model covers the last 20 overs of an innings; a longer chase is scaled to that window.
    scale = min(1.0, 120.0 / balls_left)
    b, n = balls_left * scale, need * scale
    rate = n * 6 / b
    lw = math.log(max(wickets_in_hand, 0.3) / 10)
    lb = math.log(b / 120)
    x = (1.0, rate - 8, (rate - 8) * lb, lw, lw * lb, lb, n / 100.0, max(rate - 12, 0.0))
    return _sigmoid(sum(c * v for c, v in zip(load_model()["chase_beta"], x)))


def runs_to_come(balls_left: int, wickets_in_hand: int) -> Tuple[float, float]:
    """Mean and standard deviation of the runs still to be scored in a first innings."""
    if balls_left <= 0 or wickets_in_hand <= 0:
        return 0.0, 0.0
    m = load_model()
    over_120 = max(0, balls_left - 120)
    b = min(balls_left, 120)
    t, w = b / 120, wickets_in_hand
    f, g = 1 - math.exp(-0.42 * w), 1 - math.exp(-w / (0.9 + 6.0 * t))
    x = (t * f, t * g, t * t * g, math.sqrt(t) * t * g, t * g * w / 10)
    mean = max(0.0, sum(c * v for c, v in zip(m["resource_coef"], x)))
    var = max(1.0, m["resource_var"][0] * t + m["resource_var"][1] * t * t)
    # Early overs of a longer format score near five an over
    return mean + over_120 * 5.0 / 6.0, math.sqrt(var + over_120 * 2.0)


def batting_first_win_probability(
    innings: int, overs: int, runs: int, wickets: int, legal_balls: int, target: Optional[int]
) -> float:
    """0..1 for the side that batted first."""
    total = overs * 6
    left, hand = max(0, total - legal_balls), max(0, 10 - wickets)
    if innings == 2:
        if target is None:
            return 0.5
        need = target - runs
        if need <= 0:
            return 0.0
        if left == 0 or hand == 0:
            return 0.5 if need == 1 else 1.0  # scores level at the end is a tie
        return min(0.99, max(0.01, 1 - chase_probability(need, left, hand)))
    def raw(r: int, balls: int, wk: int) -> float:
        mean, sd = runs_to_come(balls, wk)
        finals = [max(r, r + mean + sd * z) for z in _DECILES]
        return min(0.99, max(0.01, 1 - sum(chase_probability(f + 1, total, 10) for f in finals) / len(finals)))

    def logit(p: float) -> float:
        return math.log(p / (1 - p))

    # Neither side is ahead before a ball is bowled. The correction fades out as the innings is played.
    return _sigmoid(logit(raw(runs, left, hand)) - logit(raw(0, total, 10)) * left / total)


def projected_total(overs: int, runs: int, wickets: int, legal_balls: int) -> Dict[str, int]:
    mean, sd = runs_to_come(max(0, overs * 6 - legal_balls), max(0, 10 - wickets))
    return {
        "low": int(round(runs + max(0.0, mean - 0.8 * sd))),
        "mid": int(round(runs + mean)),
        "high": int(round(runs + mean + 0.8 * sd)),
    }


def next_ball_chances(overs: int, wickets: int, legal_balls: int) -> Dict[str, Any]:
    """How often this situation has produced a wicket or a boundary in real T20 internationals."""
    share = legal_balls / max(1, overs * 6)
    phase = "powerplay" if share < 0.3 else "death" if share >= 0.75 else "middle"
    band = "0-2" if wickets < 3 else "3-5" if wickets < 6 else "6-9"
    r = load_model()["next_ball"][f"{phase}|{band}"]
    return {
        "phase": phase, "wickets_down": band, "sample_balls": r["n"],
        "wicket_pct": round(r["wicket"] * 100, 1),
        "boundary_pct": round((r["four"] + r["six"]) * 100, 1),
        "six_pct": round(r["six"] * 100, 1), "dot_pct": round(r["dot"] * 100, 1),
    }


def model_card() -> Dict[str, Any]:
    m = load_model()
    return {k: m[k] for k in ("name", "source", "matches", "evaluated_with_train_matches", "tested_on_matches", "test_from", "last_match", "metrics")}
