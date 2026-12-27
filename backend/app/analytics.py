"""Match analytics, computed only from stored balls. Estimates carry an `estimate` flag."""

from collections import Counter, defaultdict
from typing import Any, Dict, List, Optional, Sequence

from .model import model_card
from .models import Ball, Match
from .stats_engine import build_innings_stats, compute_run_rate, extras_by_type, phase_overs, runs_off_bowler

DEFINITIONS = {
    "momentum": "Change in win probability for the batting side over the last 12 balls, in percentage points. Estimate.",
    "turning_point": "The balls and overs that moved win probability the most. Estimate.",
    "dot_ball": "A legal ball from which no run of any kind was scored.",
    "pressure": "Required rate minus current rate in a chase.",
    "win_probability": "Estimate from a logistic model trained on T20 internationals. It is not a forecast of the result.",
}


def _batting_side_prob(match: Match, ball: Ball) -> float:
    return ball.win_prob_a if ball.batting_team == match.team_a else 100.0 - ball.win_prob_a


def matchups(balls: Sequence[Ball]) -> List[Dict[str, Any]]:
    table: Dict[tuple, Dict[str, Any]] = {}
    for b in balls:
        row = table.setdefault((b.innings, b.batsman, b.bowler), {
            "innings": b.innings, "batter": b.batsman, "bowler": b.bowler, "runs": 0, "balls": 0, "dots": 0, "fours": 0, "sixes": 0, "outs": 0, "seqs": [],
        })
        row["runs"] += b.runs_bat
        row["balls"] += not extras_by_type(b)["wide"]
        row["dots"] += bool(b.runs_bat == 0 and not extras_by_type(b)["wide"])
        row["fours"] += b.runs_bat == 4
        row["sixes"] += b.runs_bat == 6
        row["seqs"].append(b.seq)
        if b.is_wicket and b.wicket_type not in ("runout", "retired out") and (b.dismissed_player or b.batsman) == b.batsman:
            row["outs"] += 1
    for r in table.values():
        r["strike_rate"] = round(r["runs"] * 100 / r["balls"], 1) if r["balls"] else 0.0
    return sorted(table.values(), key=lambda r: (r["innings"], -r["balls"]))


def over_swings(match: Match, balls: Sequence[Ball]) -> List[Dict[str, Any]]:
    """Win-probability change across each over, for the side batting."""
    out, prev = [], None
    groups: Dict[tuple, List[Ball]] = defaultdict(list)
    for b in balls:
        groups[(b.innings, b.over_number)].append(b)
    for (inn, over), group in groups.items():
        start = 50.0 if prev is None else prev.win_prob_a
        delta_a = group[-1].win_prob_a - start
        side = group[0].batting_team
        delta = delta_a if side == match.team_a else -delta_a
        out.append({
            "innings": inn, "over": over, "bowler": group[0].bowler, "batting_team": side, "swing": round(delta, 1),
            "for_team": side if delta >= 0 else group[0].bowling_team, "runs": sum(b.total_runs for b in group),
            "wickets": sum(b.is_wicket for b in group), "first_seq": group[0].seq, "last_seq": group[-1].seq, "estimate": True,
        })
        prev = group[-1]
    return out


def turning_balls(match: Match, balls: Sequence[Ball], top: int = 5) -> List[Dict[str, Any]]:
    rows, before = [], 50.0
    for b in balls:
        delta = b.win_prob_a - before
        before = b.win_prob_a
        side = match.team_a if delta >= 0 else match.team_b
        rows.append({"seq": b.seq, "innings": b.innings, "over": b.display_over, "swing": round(abs(delta), 1), "for_team": side,
                     "what": f"{b.dismissed_player} out, {b.wicket_type}".replace("runout", "run out") if b.is_wicket else f"{b.runs_bat} by {b.batsman}" if b.runs_bat else f"dot ball by {b.bowler}",
                     "batter": b.batsman, "bowler": b.bowler, "estimate": True})
    return sorted(rows, key=lambda r: -r["swing"])[:top]


def _innings(match: Match, balls: List[Ball]) -> Dict[str, Any]:
    stats = build_innings_stats(balls, match.overs_per_innings)
    phases = []
    for name, (lo, hi) in phase_overs(match.overs_per_innings).items():
        group = [b for b in balls if lo <= b.over_number <= hi]
        legal = sum(b.is_legal for b in group)
        phases.append({
            "phase": name, "from": lo, "to": hi, "runs": sum(b.total_runs for b in group), "wickets": sum(b.is_wicket for b in group), "balls": legal,
            "run_rate": compute_run_rate(sum(b.total_runs for b in group), legal) if legal else None,
            "boundaries": sum(b.runs_bat in (4, 6) for b in group),
            "dot_pct": round(sum(b.is_legal and b.total_runs == 0 for b in group) * 100 / legal, 1) if legal else None,
        })
    by_bowler: Dict[str, List[Dict[str, int]]] = defaultdict(list)
    for o in stats["over_summary"]:
        by_bowler[o["bowler"]].append({"over": o["over"], "runs": o["charged"], "wickets": o["wickets"]})
    shots: Dict[str, Dict[str, int]] = {}
    for b in balls:
        if b.shot_type and b.runs_bat:
            row = shots.setdefault(b.shot_type, {"runs": 0, "balls": 0})
            row["runs"] += b.runs_bat
            row["balls"] += 1
    zones: Counter = Counter()
    for b in balls:
        if b.shot_region and b.runs_bat:
            zones[b.shot_region] += b.runs_bat
    return {
        **{k: stats[k] for k in ("batting_team", "bowling_team", "runs", "wickets", "overs", "legal_balls", "run_rate", "fours", "sixes", "dots", "dot_pct",
                                 "boundary_pct", "extras", "batting_card", "bowling_card", "partnerships", "over_summary", "last_five", "fall_of_wickets")},
        "phases": phases,
        "run_rate_by_over": [{"over": o["over"], "run_rate": round(o["cum_runs"] / o["over"], 2)} for o in stats["over_summary"] if o["completed"]],
        "bowler_overs": by_bowler,
        "dismissals": Counter(b.wicket_type for b in balls if b.is_wicket),
        "shots": sorted(({"shot": k, **v} for k, v in shots.items()), key=lambda r: -r["runs"]),
        "zones": [{"region": k, "runs": v} for k, v in zones.most_common()],
        "has_shot_data": any(b.shot_angle is not None for b in balls),
        "has_speed_data": any(b.ball_speed_kph is not None for b in balls),
    }


def momentum(match: Match, balls: Sequence[Ball], window: int = 12) -> List[Dict[str, Any]]:
    out = []
    for i, b in enumerate(balls):
        j = max(0, i - window)
        base = 50.0 if i < window else balls[j].win_prob_a
        out.append({"seq": b.seq, "innings": b.innings, "label": b.display_over, "value": round(b.win_prob_a - base, 1)})
    return out


def chase_pressure(match: Match, balls: Sequence[Ball]) -> List[Dict[str, Any]]:
    if match.target_runs is None:
        return []
    out, total = [], match.overs_per_innings * 6
    for b in balls:
        left = total - b.legal_balls_total
        if b.innings == 2 and b.is_legal and b.ball_in_over == 6 and left > 0:
            need = max(0, match.target_runs - b.score_runs)
            out.append({"over": b.over_number, "required": round(need * 6 / left, 2), "scoring": compute_run_rate(b.score_runs, b.legal_balls_total), "need": need, "balls": left})
    return out


def same_stage(match: Match, balls: Sequence[Ball]) -> Optional[Dict[str, Any]]:
    """Both innings after the same number of legal balls."""
    second = [b for b in balls if b.innings == 2]
    if not second:
        return None
    n = second[-1].legal_balls_total
    first = [b for b in balls if b.innings == 1 and b.legal_balls_total <= n]
    if not first or not n:
        return None
    return {"balls": n, "overs": f"{n // 6}.{n % 6}",
            "first": {"team": first[-1].batting_team, "runs": first[-1].score_runs, "wickets": first[-1].score_wickets},
            "second": {"team": second[-1].batting_team, "runs": second[-1].score_runs, "wickets": second[-1].score_wickets}}


def build_analytics(match: Match, balls: List[Ball]) -> Dict[str, Any]:
    return {
        "match_id": match.id, "loop_number": match.loop_number, "last_seq": match.last_seq, "mode": match.mode,
        "innings": {str(n): _innings(match, [b for b in balls if b.innings == n]) for n in (1, 2)},
        "momentum": momentum(match, balls),
        "overs": over_swings(match, balls),
        "turning_points": turning_balls(match, balls),
        "chase": chase_pressure(match, balls),
        "matchups": matchups(balls),
        "same_stage": same_stage(match, balls),
        "definitions": DEFINITIONS,
        "model": model_card(),
    }


__all__ = ["build_analytics", "matchups", "over_swings", "runs_off_bowler", "same_stage", "turning_balls"]
