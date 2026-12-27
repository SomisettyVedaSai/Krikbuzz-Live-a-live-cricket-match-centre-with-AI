"""Unit tests for legal balls, run rate, scoring buckets & win probability."""

from app.models import Ball
from app.stats_engine import (
    build_innings_stats,
    compute_run_rate,
    compute_win_probability,
    format_overs,
    runs_to_bucket,
    score_prediction,
)


def _mk_ball(seq: int, over: int, ball_in_over: int, runs_bat: int, extras: int = 0, extra_type=None, is_legal=True, is_wicket=False, batsman="V. Kohli", bowler="J. Bumrah"):
    return Ball(
        match_id="demo",
        seq=seq,
        loop_number=1,
        innings=1,
        over_number=over,
        ball_in_over=ball_in_over,
        display_over=f"{over - 1}.{ball_in_over}",
        is_legal=is_legal,
        batting_team="BBL",
        bowling_team="MMV",
        batsman=batsman,
        non_striker="P. Salt",
        bowler=bowler,
        runs_bat=runs_bat,
        extras=extras,
        extra_type=extra_type,
        total_runs=runs_bat + extras,
        is_wicket=is_wicket,
        wicket_type="bowled" if is_wicket else None,
        dismissed_player=batsman if is_wicket else None,
    )


def test_legal_balls_only_for_overs_and_run_rate():
    balls = [
        _mk_ball(1, 1, 1, 4),
        _mk_ball(2, 1, 1, 0, extras=1, extra_type="wide", is_legal=False),  # illegal wide!
        _mk_ball(3, 1, 2, 1, extras=1, extra_type="noball", is_legal=False),  # illegal no-ball!
        _mk_ball(4, 1, 2, 6),
        _mk_ball(5, 1, 3, 0, is_wicket=True),
    ]
    stats = build_innings_stats(balls, overs_per_innings=6)
    assert stats["legal_balls"] == 3
    assert stats["overs"] == "0.3"
    assert stats["runs"] == 13  # 4 + 1 + 2 + 6 + 0
    assert stats["wickets"] == 1
    assert stats["extras"] == 2
    assert stats["run_rate"] == compute_run_rate(13, 3) == 26.0
    assert stats["fours"] == 1
    assert stats["sixes"] == 1


def test_prediction_bucket_and_scoring_matrix():
    assert runs_to_bucket(0) == "0-5"
    assert runs_to_bucket(5) == "0-5"
    assert runs_to_bucket(6) == "6-10"
    assert runs_to_bucket(10) == "6-10"
    assert runs_to_bucket(11) == "11+"
    assert runs_to_bucket(24) == "11+"

    # Exact = 10, Adjacent = 3, Opposite = 0
    assert score_prediction("0-5", "0-5") == 10
    assert score_prediction("6-10", "6-10") == 10
    assert score_prediction("11+", "11+") == 10

    assert score_prediction("0-5", "6-10") == 3
    assert score_prediction("6-10", "0-5") == 3
    assert score_prediction("6-10", "11+") == 3
    assert score_prediction("11+", "6-10") == 3

    assert score_prediction("0-5", "11+") == 0
    assert score_prediction("11+", "0-5") == 0


def test_format_overs_and_win_probability_bounds():
    assert format_overs(0) == "0.0"
    assert format_overs(5) == "0.5"
    assert format_overs(6) == "1.0"
    assert format_overs(19) == "3.1"

    assert compute_win_probability(2, 6, 60, 2, 20, target_runs=60) == 0.0
    assert compute_win_probability(2, 6, 40, 10, 20, target_runs=60) == 100.0
    p1 = compute_win_probability(1, 6, 80, 0, 18)
    assert 50.0 < p1 <= 96.0
