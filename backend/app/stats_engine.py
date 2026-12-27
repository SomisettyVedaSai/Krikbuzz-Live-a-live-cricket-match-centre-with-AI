"""Deterministic cricket scoreboard, analytics, win probability & grounded fact engine.

All numbers served by the UI, API, and "Ask the match" AI derive strictly from
persisted ball-by-ball rows so nothing is ever fabricated or miscalculated.
"""

import json
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .model import batting_first_win_probability, next_ball_chances, projected_total
from .models import Ball, Match

BALLS_PER_OVER = 6

BUCKET_ORDER = ["0-5", "6-10", "11+"]


def runs_to_bucket(runs: int) -> str:
    if runs <= 5:
        return "0-5"
    if runs <= 10:
        return "6-10"
    return "11+"


def score_prediction(predicted_bucket: str, actual_bucket: str) -> int:
    """M4 scoring: 10 pts exact match, 3 pts adjacent bucket, 0 pts otherwise."""
    if predicted_bucket == actual_bucket:
        return 10
    p_idx = BUCKET_ORDER.index(predicted_bucket)
    a_idx = BUCKET_ORDER.index(actual_bucket)
    if abs(p_idx - a_idx) == 1:
        return 3
    return 0


def format_overs(legal_balls: int) -> str:
    return f"{legal_balls // 6}.{legal_balls % 6}"


def compute_run_rate(runs: int, legal_balls: int) -> float:
    if legal_balls <= 0:
        return 0.0
    return round(runs / (legal_balls / 6.0), 2)


def compute_win_probability(
    innings: int,
    overs_per_innings: int,
    runs: int,
    wickets: int,
    legal_balls: int,
    target_runs: Optional[int] = None,
) -> float:
    """Batting-first side's win probability, 0..100. An estimate from the trained T20 model."""
    p = batting_first_win_probability(innings, overs_per_innings, runs, wickets, legal_balls, target_runs)
    return round(p * 100.0, 1)


def compute_pressure_index(recent_balls: Sequence[Ball], innings: int, rrr: Optional[float], crr: float) -> Tuple[int, str]:
    """Calculates a 0-100 live tension/vibe index for broadcast banners."""
    if not recent_balls:
        return 35, "WARM UP"
    window = recent_balls[-6:]
    dots = sum(1 for b in window if b.is_legal and b.total_runs == 0 and not b.is_wicket)
    wickets = sum(1 for b in window if b.is_wicket)
    boundaries = sum(1 for b in window if b.runs_bat >= 4)
    runs_last = sum(b.total_runs for b in window)

    score = 38 + dots * 7 + wickets * 22 + boundaries * 9
    if innings == 2 and rrr is not None:
        gap = rrr - crr
        if gap > 4:
            score += 18
        elif gap > 1.5:
            score += 10
        elif gap < -2:
            score -= 8

    score = max(12, min(99, int(score)))
    if wickets >= 2:
        label = "COLLAPSE ALERT"
    elif boundaries >= 3 or runs_last >= 18:
        label = "CARNAGE"
    elif score >= 82:
        label = "PRESSURE COOKER"
    elif score >= 62:
        label = "NAIL-BITER"
    elif dots >= 4:
        label = "STRANGULATION"
    elif boundaries >= 2:
        label = "MOMENTUM SWING"
    else:
        label = "STEADY BUILD"
    return score, label


def _round(value: Optional[float], digits: int) -> Optional[float]:
    return None if value is None else round(value, digits)


def serialize_ball(ball: Ball) -> Dict[str, Any]:
    return {
        "id": ball.id,
        "matchId": ball.match_id,
        "match_id": ball.match_id,
        "seq": ball.seq,
        "loop_number": ball.loop_number,
        "innings": ball.innings,
        "over": ball.over_number,
        "over_number": ball.over_number,
        "ball_in_over": ball.ball_in_over,
        "display_over": ball.display_over,
        "is_legal": ball.is_legal,
        "batting_team": ball.batting_team,
        "bowling_team": ball.bowling_team,
        "batsman": ball.batsman,
        "non_striker": ball.non_striker,
        "bowler": ball.bowler,
        "runs_bat": ball.runs_bat,
        "extras": ball.extras,
        "extra_type": ball.extra_type,
        "wides": ball.wides or 0,
        "noballs": ball.noballs or 0,
        "byes": ball.byes or 0,
        "legbyes": ball.legbyes or 0,
        "penalty": ball.penalty or 0,
        "is_free_hit": bool(ball.is_free_hit),
        "total_runs": ball.total_runs,
        "runs": ball.total_runs,
        "is_wicket": ball.is_wicket,
        "wicket": ball.is_wicket,
        "wicket_type": ball.wicket_type,
        "dismissed_player": ball.dismissed_player,
        "fielder": ball.fielder,
        "retired_player": ball.retired_player,
        "next_striker": ball.next_striker,
        "next_non_striker": ball.next_non_striker,
        "detail_level": ball.detail_level or "event",
        "tracking": json.loads(ball.tracking_json) if ball.tracking_json else None,
        "ball_speed_kph": _round(ball.ball_speed_kph, 1),
        "shot_type": ball.shot_type,
        "shot_region": ball.shot_region,
        "shot_angle": ball.shot_angle,
        "shot_distance": ball.shot_distance,
        "pitch_x": _round(ball.pitch_x, 2),
        "pitch_y": _round(ball.pitch_y, 2),
        "commentary": ball.commentary,
        "commentary_provider": ball.commentary_provider,
        "commentary_ready": ball.commentary_ready,
        "turning_point": ball.turning_point,
        "score_runs": ball.score_runs,
        "score_wickets": ball.score_wickets,
        "legal_balls_total": ball.legal_balls_total,
        "overs": format_overs(ball.legal_balls_total),
        "run_rate": compute_run_rate(ball.score_runs, ball.legal_balls_total),
        "win_prob_a": round(ball.win_prob_a, 1),
        "timestamp": ball.created_at.isoformat() if ball.created_at else None,
        "badge": _ball_badge(ball),
    }


def _ball_badge(ball: Ball) -> str:
    if ball.is_wicket:
        return "W"
    if ball.extra_type == "wide":
        return f"{ball.total_runs}Wd" if ball.total_runs > 1 else "Wd"
    if ball.extra_type == "noball":
        return f"{ball.total_runs - 1}Nb" if ball.total_runs > 1 else "Nb"
    if ball.extra_type == "bye":
        return f"{ball.extras}B"
    if ball.extra_type == "legbye":
        return f"{ball.extras}Lb"
    if ball.extra_type == "penalty":
        return f"{ball.total_runs}P"
    return str(ball.runs_bat)


def extras_by_type(ball: Ball) -> Dict[str, int]:
    """Per-type extras. Rows written before 1.1 only carry the headline type."""
    row = {"wide": ball.wides or 0, "noball": ball.noballs or 0, "bye": ball.byes or 0, "legbye": ball.legbyes or 0, "penalty": ball.penalty or 0}
    if not any(row.values()) and ball.extras and ball.extra_type in row:
        row[ball.extra_type] = ball.extras
    return row


def runs_off_bowler(ball: Ball) -> int:
    """Byes, leg byes and penalty runs are not charged to the bowler."""
    ex = extras_by_type(ball)
    return ball.runs_bat + ex["wide"] + ex["noball"]


NOT_CREDITED_TO_BOWLER = {"runout", "run out", "obstructing the field", "retired out", "timed out"}


def dismissal_text(ball: Ball) -> str:
    kind, b, f = ball.wicket_type or "out", ball.bowler, ball.fielder
    if kind == "caught":
        return f"c & b {b}" if f == b else f"c {f} b {b}" if f else f"c ? b {b}"
    if kind in ("bowled", "lbw", "hit wicket"):
        return {"bowled": f"b {b}", "lbw": f"lbw b {b}", "hit wicket": f"hit wicket b {b}"}[kind]
    if kind == "stumped":
        return f"st {f or 'keeper'} b {b}"
    if kind in ("runout", "run out"):
        return f"run out ({f})" if f else "run out"
    return kind


def phase_overs(overs: int) -> Dict[str, Tuple[int, int]]:
    """First and last over of each phase. T20: 1-6, 7-16, 17-20. Shorter games scale."""
    power = 10 if overs == 50 else max(1, round(overs * 0.3))
    death = max(1, round(overs * 0.2))
    phases = {"powerplay": (1, power)}
    if overs - death > power:
        phases["middle"] = (power + 1, overs - death)
    phases["death"] = (max(power + 1, overs - death + 1), overs)
    return phases


def next_pair(ball: Ball) -> Tuple[Optional[str], Optional[str]]:
    """Who faces the next ball. Uses the recorded pair when known, otherwise the Laws. None means a new batter is due."""
    if ball.next_striker or ball.next_non_striker:
        return ball.next_striker, ball.next_non_striker
    a, b = ball.batsman, ball.non_striker
    ex = extras_by_type(ball)
    ran = (ball.runs_bat if ball.runs_bat not in (4, 6) else 0) + ex["bye"] + ex["legbye"] + max(0, ex["wide"] - 1)
    if ran % 2:
        a, b = b, a
    if ball.is_wicket:
        a, b = (None if a == ball.dismissed_player else a), (None if b == ball.dismissed_player else b)
    if ball.is_legal and ball.ball_in_over == BALLS_PER_OVER:
        a, b = b, a
    return a, b


def _new_batter(name: str, position: int) -> Dict[str, Any]:
    return {
        "name": name, "position": position, "runs": 0, "balls": 0, "fours": 0, "sixes": 0, "dots": 0,
        "strike_rate": 0.0, "out": False, "dismissal": "not out", "boundary_pct": 0.0,
    }


def _new_bowler(name: str) -> Dict[str, Any]:
    return {
        "name": name, "legal_balls": 0, "overs": "0.0", "maidens": 0, "runs": 0, "wickets": 0, "dots": 0,
        "fours": 0, "sixes": 0, "wides": 0, "noballs": 0, "economy": 0.0, "dot_pct": 0.0,
    }


def build_innings_stats(balls: Sequence[Ball], overs_per_innings: int) -> Dict[str, Any]:
    runs = wickets = legal_balls = extras_total = fours = sixes = dots = 0
    extras_breakdown = {"wide": 0, "noball": 0, "bye": 0, "legbye": 0, "penalty": 0}
    batting: Dict[str, Dict[str, Any]] = {}
    bowling: Dict[str, Dict[str, Any]] = {}
    overs_map: Dict[int, Dict[str, Any]] = {}
    fow: List[Dict[str, Any]] = []
    partnerships: List[Dict[str, Any]] = []
    stand: Optional[Dict[str, Any]] = None

    def batter(name: str) -> Dict[str, Any]:
        if name not in batting:
            batting[name] = _new_batter(name, len(batting) + 1)
        return batting[name]

    for b in balls:
        ex = extras_by_type(b)
        charged = runs_off_bowler(b)
        runs += b.total_runs
        extras_total += b.extras
        for kind, n in ex.items():
            extras_breakdown[kind] += n
        legal_balls += bool(b.is_legal)
        is_dot = bool(b.is_legal and b.total_runs == 0)
        dots += is_dot
        fours += b.runs_bat == 4
        sixes += b.runs_bat == 6

        # The opener on strike for ball one bats at 1, and so on in order of arrival
        bat = batter(b.batsman)
        batter(b.non_striker)
        bat["runs"] += b.runs_bat
        bat["balls"] += not ex["wide"]
        bat["fours"] += b.runs_bat == 4
        bat["sixes"] += b.runs_bat == 6
        bat["dots"] += bool(b.runs_bat == 0 and not ex["wide"])

        bowl = bowling.setdefault(b.bowler, _new_bowler(b.bowler))
        bowl["legal_balls"] += bool(b.is_legal)
        bowl["runs"] += charged
        bowl["wides"] += ex["wide"]
        bowl["noballs"] += ex["noball"]
        bowl["dots"] += bool(b.is_legal and charged == 0)
        bowl["fours"] += b.runs_bat == 4
        bowl["sixes"] += b.runs_bat == 6

        pair = frozenset((b.batsman, b.non_striker))
        if stand is None or stand["pair"] != pair:
            if stand is not None:  # someone retired without a wicket falling
                partnerships.append(stand)
            stand = {"pair": pair, "runs": 0, "balls": 0, "from_score": runs - b.total_runs, "by": {n: [0, 0] for n in (b.batsman, b.non_striker)}}
        stand["runs"] += b.total_runs
        stand["balls"] += bool(b.is_legal)
        stand["by"][b.batsman][0] += b.runs_bat
        stand["by"][b.batsman][1] += not ex["wide"]

        if b.is_wicket:
            wickets += 1
            dismissed = b.dismissed_player or b.batsman
            row = batter(dismissed)
            row["out"], row["dismissal"] = True, dismissal_text(b)
            if (b.wicket_type or "") not in NOT_CREDITED_TO_BOWLER:
                bowl["wickets"] += 1
            fow.append({
                "wicket": wickets, "score": runs, "overs": format_overs(legal_balls), "seq": b.seq,
                "player": dismissed, "player_runs": row["runs"], "dismissal": row["dismissal"],
            })
            partnerships.append(stand)
            stand = None
        elif b.retired_player:
            batter(b.retired_player)["dismissal"] = "retired hurt"

        ov = overs_map.setdefault(b.over_number, {
            "over": b.over_number, "runs": 0, "wickets": 0, "legal_balls": 0, "cum_runs": 0, "cum_wickets": 0,
            "badges": [], "bowler": b.bowler, "charged": 0, "first_seq": b.seq, "last_seq": b.seq, "boundaries": 0, "dots": 0,
        })
        ov["runs"] += b.total_runs
        ov["charged"] += charged
        ov["wickets"] += bool(b.is_wicket)
        ov["legal_balls"] += bool(b.is_legal)
        ov["boundaries"] += b.runs_bat in (4, 6)
        ov["dots"] += is_dot
        ov["cum_runs"], ov["cum_wickets"], ov["last_seq"] = runs, wickets, b.seq
        ov["badges"].append(_ball_badge(b))
        ov["completed"] = ov["legal_balls"] >= BALLS_PER_OVER
        ov["bucket"] = runs_to_bucket(ov["runs"])

    if stand is not None:
        stand["active"] = True
        partnerships.append(stand)
    partnerships = [{
        "players": " & ".join(p["by"]), "runs": p["runs"], "balls": p["balls"], "from_score": p["from_score"],
        "contributions": [{"name": n, "runs": r, "balls": bl} for n, (r, bl) in p["by"].items()],
        **({"active": True} if p.get("active") else {}),
    } for p in partnerships]

    for ov in overs_map.values():
        if ov["completed"] and ov["charged"] == 0:
            bowling[ov["bowler"]]["maidens"] += 1
    for p in batting.values():
        p["strike_rate"] = round(p["runs"] * 100.0 / p["balls"], 1) if p["balls"] else 0.0
        p["boundary_pct"] = round((p["fours"] * 4 + p["sixes"] * 6) * 100.0 / p["runs"], 1) if p["runs"] else 0.0
    for bw in bowling.values():
        bw["overs"] = format_overs(bw["legal_balls"])
        bw["economy"] = compute_run_rate(bw["runs"], bw["legal_balls"])
        bw["dot_pct"] = round(bw["dots"] * 100.0 / bw["legal_balls"], 1) if bw["legal_balls"] else 0.0

    bat_list = list(batting.values())
    bowl_order = list(bowling.values())
    bowl_list = sorted(bowl_order, key=lambda x: (-x["wickets"], x["economy"], -x["legal_balls"]))
    top_scorers = sorted(bat_list, key=lambda x: (-x["runs"], x["balls"]))
    overs_list = [overs_map[k] for k in sorted(overs_map)]
    done = [o for o in overs_list if o["completed"]]
    last5 = done[-5:]
    last_ball = balls[-1] if balls else None
    first, last = phase_overs(overs_per_innings)["powerplay"]
    pp = [o for o in overs_list if first <= o["over"] <= last]
    boundary_runs = fours * 4 + sixes * 6

    return {
        "runs": runs,
        "wickets": wickets,
        "legal_balls": legal_balls,
        "overs": format_overs(legal_balls),
        "overs_float": round(legal_balls / 6.0, 2),
        "completed_overs": legal_balls // BALLS_PER_OVER,
        "run_rate": compute_run_rate(runs, legal_balls),
        "batting_team": last_ball.batting_team if last_ball else "",
        "bowling_team": last_ball.bowling_team if last_ball else "",
        "extras": extras_total,
        "extras_breakdown": extras_breakdown,
        "fours": fours,
        "sixes": sixes,
        "dots": dots,
        "dot_pct": round(dots * 100.0 / legal_balls, 1) if legal_balls else 0.0,
        "boundary_pct": round(boundary_runs * 100.0 / runs, 1) if runs else 0.0,
        "batting_card": bat_list,
        "top_scorers": top_scorers,
        "bowling_card": bowl_list,
        "bowling_order": [b["name"] for b in bowl_order],
        "fall_of_wickets": fow,
        "partnerships": partnerships,
        "over_summary": overs_list,
        "powerplay": {
            "from": first, "to": last, "runs": sum(o["runs"] for o in pp), "wickets": sum(o["wickets"] for o in pp),
            "complete": legal_balls >= last * BALLS_PER_OVER,
        },
        "last_five": {
            "overs": len(last5), "runs": sum(o["runs"] for o in last5), "wickets": sum(o["wickets"] for o in last5),
            "run_rate": round(sum(o["runs"] for o in last5) / len(last5), 2) if last5 else None,
        },
        "max_overs": overs_per_innings,
        "last_started_over": overs_list[-1]["over"] if overs_list else 0,
        "last_striker": last_ball.batsman if last_ball else None,
        "last_non_striker": last_ball.non_striker if last_ball else None,
        "last_bowler_name": last_ball.bowler if last_ball else None,
    }


def _crease(balls: Sequence[Ball], inn: Dict[str, Any], opening: Optional[List[str]] = None) -> Tuple[List[Dict[str, Any]], bool]:
    """Batters who will be in the middle for the NEXT ball, and whether a new batter is still walking out."""
    rows = {p["name"]: p for p in inn["batting_card"]}
    if not balls:
        return [{**_new_batter(n, i + 1), "on_strike": i == 0} for i, n in enumerate((opening or [])[:2])], False
    striker, other = next_pair(balls[-1])
    crease = []
    for name, on_strike in ((striker, True), (other, False)):
        if name:
            crease.append({**rows.get(name, _new_batter(name, len(rows) + 1)), "on_strike": on_strike})
    return crease, striker is None or other is None


def build_match_snapshot(match: Match, loop_balls: Sequence[Ball], compact: bool = False) -> Dict[str, Any]:
    inn1_balls = [b for b in loop_balls if b.innings == 1]
    inn2_balls = [b for b in loop_balls if b.innings == 2]
    inn1 = build_innings_stats(inn1_balls, match.overs_per_innings)
    inn2 = build_innings_stats(inn2_balls, match.overs_per_innings)

    num = match.current_innings
    active_balls, active = (inn2_balls, inn2) if num == 2 else (inn1_balls, inn1)
    total_balls = match.overs_per_innings * BALLS_PER_OVER
    balls_remaining = max(0, total_balls - active["legal_balls"])
    runs_needed = rrr = None
    if num == 2 and match.target_runs is not None:
        runs_needed = max(0, match.target_runs - active["runs"])
        rrr = compute_run_rate(runs_needed, balls_remaining) if balls_remaining > 0 else None

    last_started_over = active["last_started_over"]
    next_open_over = 1 if match.status == "innings_break" else last_started_over + 1

    batting_first = match.batting_first or match.team_a
    batting_second = match.team_b if batting_first == match.team_a else match.team_a
    for inn, bat, bowl in ((inn1, batting_first, batting_second), (inn2, batting_second, batting_first)):
        inn["batting_team"] = inn["batting_team"] or bat
        inn["bowling_team"] = inn["bowling_team"] or bowl

    first_prob = compute_win_probability(num, match.overs_per_innings, active["runs"], active["wickets"], active["legal_balls"], match.target_runs)
    win_prob_a = first_prob if batting_first == match.team_a else round(100.0 - first_prob, 1)
    pressure_score, vibe_label = compute_pressure_index(active_balls, num, rrr, active["run_rate"])

    last_ball = active_balls[-1] if active_balls else None
    squads = json.loads(match.squads_json or "{}")
    opening = [p["name"] for p in squads.get(active["batting_team"], [])[:2]] if match.mode == "simulated" else None
    on_crease, new_batter_due = ([], False) if match.status == "completed" else _crease(active_balls, active, opening)
    cur_bowler = next((dict(p) for p in active["bowling_card"] if last_ball and p["name"] == last_ball.bowler), None)
    over_done = bool(last_ball and last_ball.is_legal and last_ball.ball_in_over == BALLS_PER_OVER)
    free_hit = bool(last_ball and (last_ball.extra_type == "noball" or (last_ball.is_free_hit and not last_ball.is_legal)))

    snap: Dict[str, Any] = {
        "id": match.id,
        "title": match.title,
        "series": match.series,
        "venue": match.venue,
        "format": match.format,
        "mode": match.mode,
        "provider": match.provider,
        "attribution": match.attribution,
        "interval_seconds": match.interval_seconds,
        "status": match.status,
        "is_looping": match.is_looping,
        "is_paused": match.is_paused,
        "loop_number": match.loop_number,
        "overs_per_innings": match.overs_per_innings,
        "current_innings": num,
        "last_seq": match.last_seq,
        "toss_text": match.toss_text,
        "batting_first": batting_first,
        "target_runs": match.target_runs,
        "runs_needed": runs_needed,
        "balls_remaining": balls_remaining,
        "required_run_rate": rrr,
        "result_text": match.result_text,
        "team_a": {"name": match.team_a, "short": match.team_a_short, "color": match.team_a_color},
        "team_b": {"name": match.team_b, "short": match.team_b_short, "color": match.team_b_color},
        "score": {
            "runs": active["runs"],
            "wickets": active["wickets"],
            "overs": active["overs"],
            "legal_balls": active["legal_balls"],
            "run_rate": active["run_rate"],
            "required_run_rate": rrr,
            "batting_team": active["batting_team"],
            "bowling_team": active["bowling_team"],
            "completed_overs": active["completed_overs"],
            "current_over": max(1, last_started_over),
            "last_started_over": last_started_over,
            "next_open_over": next_open_over,
            "prediction_innings": 2 if match.status == "innings_break" else num,
        },
        "innings": {"1": inn1, "2": inn2},
        "on_crease": on_crease,
        "new_batter_due": new_batter_due,
        "current_bowler": cur_bowler,
        "over_complete": over_done,
        "free_hit_next": free_hit,
        "win_prob": {"team_a": win_prob_a, "team_b": round(100.0 - win_prob_a, 1), "team_a_short": match.team_a_short, "team_b_short": match.team_b_short},
        "projection": None if num == 2 or match.status != "live" else projected_total(match.overs_per_innings, active["runs"], active["wickets"], active["legal_balls"]),
        "next_ball": None if match.status != "live" else next_ball_chances(match.overs_per_innings, active["wickets"], active["legal_balls"]),
        "pressure": {"index": pressure_score, "label": vibe_label},
        "total_balls_in_loop": len(loop_balls),
        "updated_at": match.updated_at.isoformat() if match.updated_at else None,
    }
    if compact:  # what goes over the socket: clients already hold every ball
        return snap

    snap["squads"] = squads
    snap["info"] = json.loads(match.info_json or "{}")
    snap["recent_balls"] = [serialize_ball(b) for b in active_balls[-12:]]
    snap["worm"] = [
        {
            "seq": b.seq, "innings": b.innings, "over_label": f"I{b.innings} {b.display_over}", "score": b.score_runs,
            "wickets": b.score_wickets, "win_prob_a": round(b.win_prob_a, 1), "is_wicket": b.is_wicket, "runs": b.total_runs,
        }
        for b in loop_balls
    ]
    snap["wagon_wheel"] = [
        {"seq": b.seq, "runs": b.runs_bat, "angle": b.shot_angle, "distance": b.shot_distance, "batsman": b.batsman, "shot_type": b.shot_type, "is_wicket": b.is_wicket}
        for b in active_balls
        if b.shot_angle is not None and b.shot_distance is not None and (b.runs_bat > 0 or b.is_wicket)
    ]
    snap["pitch_map"] = [
        {"seq": b.seq, "x": _round(b.pitch_x, 2), "y": _round(b.pitch_y, 2), "runs": b.total_runs, "is_wicket": b.is_wicket, "speed": _round(b.ball_speed_kph, 1), "bowler": b.bowler}
        for b in active_balls[-36:]
        if b.pitch_x is not None and b.pitch_y is not None
    ]
    return snap


def build_fact_packet(match: Match, loop_balls: Sequence[Ball]) -> Dict[str, Any]:
    """Every number the AI is allowed to use, computed from stored balls.

    Rows are per player per innings, so two players who share a name are never added together.
    """
    snap = build_match_snapshot(match, loop_balls, compact=True)
    inn1, inn2 = snap["innings"]["1"], snap["innings"]["2"]
    bat_rows, bowl_rows = [], []
    for num, inn in ((1, inn1), (2, inn2)):
        for p in inn["batting_card"]:
            bat_rows.append({"team": inn["batting_team"], "innings": num, **{k: p[k] for k in ("name", "runs", "balls", "fours", "sixes", "strike_rate", "dismissal")}})
        for b in inn["bowling_card"]:
            bowl_rows.append({"team": inn["bowling_team"], "innings": num, **{k: b[k] for k in ("name", "overs", "legal_balls", "maidens", "runs", "wickets", "economy", "dots", "wides", "noballs")}})
    top_bat = sorted(bat_rows, key=lambda x: (-x["runs"], x["balls"]))
    top_bowl = sorted(bowl_rows, key=lambda x: (-x["wickets"], x["economy"], -x["legal_balls"]))
    timed = [b for b in loop_balls if b.ball_speed_kph is not None]
    fastest = max(timed, key=lambda b: b.ball_speed_kph) if timed else None

    def side(inn: Dict[str, Any]) -> Dict[str, Any]:
        keys = ("runs", "wickets", "overs", "run_rate", "fours", "sixes", "extras", "extras_breakdown", "dots", "dot_pct", "boundary_pct", "fall_of_wickets", "powerplay", "last_five")
        return {
            "team": inn["batting_team"], **{k: inn[k] for k in keys},
            "over_summary": [{k: o[k] for k in ("over", "runs", "wickets", "bowler", "cum_runs", "cum_wickets")} for o in inn["over_summary"]],
            "partnerships": inn["partnerships"],
        }

    return {
        "match_title": match.title,
        "match_id": match.id,
        "mode": match.mode,
        "series": match.series,
        "venue": match.venue,
        "status": match.status,
        "toss": match.toss_text,
        "overs_per_innings": match.overs_per_innings,
        "current_innings": match.current_innings,
        "target_runs": match.target_runs,
        "runs_needed": snap["runs_needed"],
        "balls_remaining": snap["balls_remaining"],
        "required_run_rate": snap["required_run_rate"],
        "result_text": match.result_text,
        "total_balls_recorded": len(loop_balls),
        "win_probability": snap["win_prob"],
        "projection": snap["projection"],
        "current_score": {k: snap["score"][k] for k in ("batting_team", "bowling_team", "runs", "wickets", "overs", "run_rate")},
        "innings_1": side(inn1),
        "innings_2": side(inn2),
        "top_scorers": top_bat,
        "top_bowlers": top_bowl,
        "total_fours": inn1["fours"] + inn2["fours"],
        "total_sixes": inn1["sixes"] + inn2["sixes"],
        "total_extras": inn1["extras"] + inn2["extras"],
        "total_wickets": inn1["wickets"] + inn2["wickets"],
        "fastest_delivery": fastest and {"speed_kph": round(fastest.ball_speed_kph, 1), "bowler": fastest.bowler, "batsman": fastest.batsman, "over": fastest.display_over},
        "partnerships_active_innings": snap["innings"][str(match.current_innings)]["partnerships"][-4:],
        "last_6_balls": [
            {"over": b.display_over, "innings": b.innings, "batsman": b.batsman, "bowler": b.bowler, "runs": b.total_runs, "extra_type": b.extra_type,
             "is_wicket": b.is_wicket, "wicket_type": b.wicket_type, "speed_kph": _round(b.ball_speed_kph, 1)}
            for b in loop_balls[-6:]
        ],
        "on_crease": [{k: p[k] for k in ("name", "runs", "balls", "fours", "sixes", "on_strike")} for p in snap["on_crease"]],
        "current_bowler": snap["current_bowler"] and {k: snap["current_bowler"][k] for k in ("name", "overs", "runs", "wickets", "economy")},
        "player_of_match": json.loads(match.info_json or "{}").get("player_of_match") if match.status == "completed" else None,
    }
