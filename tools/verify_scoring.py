"""Scores a folder of real Cricsheet matches with this app's engine and compares each result with the official one.

Usage: python tools/verify_scoring.py <dir-of-cricsheet-json>
"""
import glob
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
from app.engine import engine  # noqa: E402
from app.models import Match  # noqa: E402
from app.providers.cricsheet import official_result, parse_innings  # noqa: E402
from app.stats_engine import build_innings_stats, next_pair  # noqa: E402

ok = wrong = skipped = balls_seen = pair_ok = pair_all = 0
problems = []
for path in sorted(glob.glob(sys.argv[1] + "/*.json")):
    raw = json.load(open(path)); info = raw["info"]; out = info["outcome"]
    innings = [i for i in raw["innings"] if not i.get("super_over")]
    if ("winner" not in out and out.get("result") != "tie") or out.get("method") or len(innings) != 2 or info.get("balls_per_over", 6) != 6 or any(i.get("forfeited") for i in innings):
        skipped += 1  # no result, or a rain rule changed the target
        continue
    if innings[1].get("target", {}).get("runs") is None:
        skipped += 1
        continue
    first = innings[0]["team"]; second = next(t for t in info["teams"] if t != first)
    m = Match(id="x", loop_number=1, last_seq=0, current_innings=1, status="live", overs_per_innings=info["overs"], team_a=first, team_b=second, batting_first=first, target_runs=None, mode="replay")
    stored = []
    for n, inn in enumerate(innings, 1):
        m.current_innings = n
        for d in parse_innings(inn):
            hint = (d.next_striker, d.next_non_striker)
            ball = engine._score(m, stored, d); m.last_seq = ball.seq; stored.append(ball); balls_seen += 1
            if hint[0] and not (ball.is_wicket or ball.retired_player) and ball.wides < 2:  # does our strike rotation agree with what really happened next?
                ball.next_striker = ball.next_non_striker = None
                pair_all += 1; pair_ok += next_pair(ball) == hint
                ball.next_striker, ball.next_non_striker = hint
            engine._close_innings_if_over(m, ball, [b for b in stored if b.innings == n])
        if n == 1:
            m.target_runs = stored[-1].score_runs + 1
            s = build_innings_stats(stored, info["overs"])
            assert s["runs"] == sum(p["runs"] for p in s["batting_card"]) + s["extras"], path
            assert s["runs"] == sum(p["runs"] for p in s["partnerships"]), path
            assert s["target_ok"] if "target_ok" in s else m.target_runs == innings[1]["target"]["runs"] or info.get("missing") or problems.append((path, "target", m.target_runs, innings[1]["target"])) is None
    if m.status != "completed":  # an innings that ended early, e.g. a batter absent hurt
        short = m.target_runs - 1 - stored[-1].score_runs
        m.result_text = f"{first} won by {short} runs" if short > 0 else "Match tied"
    want = official_result(info)
    got = m.result_text.split(" with ")[0]
    if got.replace("runs", "run") == want.replace("runs", "run") or (out.get("result") == "tie" and got == "Match tied"):
        ok += 1
    else:
        wrong += 1; problems.append((Path(path).name, got, want))
print(f"{ok} of {ok + wrong} results match the official result ({balls_seen:,} balls, {skipped} matches skipped)")
print(f"strike rotation agreed on {pair_ok:,} of {pair_all:,} balls ({pair_ok / pair_all:.2%})")
for p in problems[:25]:
    print("  ", p)
