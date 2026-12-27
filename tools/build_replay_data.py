"""Copies the bundled real matches from Cricsheet and computes the player statistics shown in profiles.

Usage: python tools/build_replay_data.py <dir-of-cricsheet-json> backend/app/data
The match files are copied unmodified, next to Cricsheet's own LICENSE.txt (ODC-BY 1.0).
To add another match: put its Cricsheet id in REPLAYS here and in app/providers/cricsheet.py, then rerun.
"""
import glob
import json
import shutil
import sys
from collections import defaultdict
from pathlib import Path

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
REPLAYS = ["1120094", "1512773", "1298150", "1415755"]
NOT_BOWLER = {"run out", "retired hurt", "retired out", "retired not out", "obstructing the field"}

(OUT / "replays").mkdir(parents=True, exist_ok=True)
wanted = {}
for mid in REPLAYS:
    shutil.copyfile(SRC / f"{mid}.json", OUT / "replays" / f"{mid}.json")
    info = json.load(open(SRC / f"{mid}.json"))["info"]
    for team, names in info["players"].items():
        for n in names:
            wanted[info["registry"]["people"][n]] = (n, team)
shutil.copyfile(SRC / "LICENSE.txt", OUT / "replays" / "LICENSE-cricsheet-ODC-BY-1.0.txt")

bat = defaultdict(lambda: dict(matches=0, innings=0, runs=0, balls=0, fours=0, sixes=0, outs=0, high=0, high_not_out=False, fifties=0, hundreds=0))
bowl = defaultdict(lambda: dict(innings=0, balls=0, runs=0, wickets=0, best=(0, 0)))
last = ""
n_matches = 0
for path in glob.glob(str(SRC / "*.json")):
    d = json.load(open(path)); info = d["info"]
    people = info["registry"]["people"]
    inside = {people[p] for ps in info["players"].values() for p in ps if p in people} & set(wanted)
    n_matches += 1; last = max(last, info["dates"][-1])
    for pid in inside:
        bat[pid]["matches"] += 1
    if not inside:
        continue
    for inn in d["innings"]:
        if inn.get("super_over"):
            continue
        b_in, o_in = defaultdict(lambda: [0, 0, 0]), defaultdict(lambda: [0, 0, 0])
        for ov in inn["overs"]:
            for b in ov["deliveries"]:
                ex = b.get("extras", {})
                s, bw = people.get(b["batter"]), people.get(b["bowler"])
                r = b["runs"]["batter"]
                b_in[s][0] += r; b_in[s][1] += "wides" not in ex
                b_in[people.get(b["non_striker"])]
                if s in wanted and not b["runs"].get("non_boundary"):
                    bat[s]["fours"] += r == 4; bat[s]["sixes"] += r == 6
                o_in[bw][0] += not ("wides" in ex or "noballs" in ex)
                o_in[bw][1] += r + ex.get("wides", 0) + ex.get("noballs", 0)
                for w in b.get("wickets", []):
                    out = people.get(w["player_out"])
                    if not w["kind"].startswith("retired hurt") and w["kind"] != "retired not out":
                        b_in[out][2] = 1
                    if w["kind"] not in NOT_BOWLER:
                        o_in[bw][2] += 1
        for pid, (r, balls, out) in b_in.items():
            if pid in wanted:
                t = bat[pid]; t["innings"] += 1; t["runs"] += r; t["balls"] += balls; t["outs"] += out
                t["fifties"] += 50 <= r < 100; t["hundreds"] += r >= 100
                if r > t["high"] or (r == t["high"] and not out):
                    t["high"], t["high_not_out"] = r, not out
        for pid, (balls, r, w) in o_in.items():
            if pid in wanted:
                t = bowl[pid]; t["innings"] += 1; t["balls"] += balls; t["runs"] += r; t["wickets"] += w
                if (w, -r) > (t["best"][0], -t["best"][1]):
                    t["best"] = (w, r)

out = {}
for pid, (name, team) in wanted.items():
    b, o = bat[pid], bowl[pid]
    out[name] = {
        "id": pid, "team": team,
        "batting": {"matches": b["matches"], "innings": b["innings"], "runs": b["runs"], "balls": b["balls"],
                    "average": round(b["runs"] / b["outs"], 1) if b["outs"] else None,
                    "strike_rate": round(b["runs"] * 100 / b["balls"], 1) if b["balls"] else None,
                    "high": f"{b['high']}{'*' if b['high_not_out'] else ''}", "fifties": b["fifties"], "hundreds": b["hundreds"],
                    "fours": b["fours"], "sixes": b["sixes"]},
        "bowling": None if not o["balls"] else {
            "innings": o["innings"], "overs": f"{o['balls'] // 6}.{o['balls'] % 6}", "runs": o["runs"], "wickets": o["wickets"],
            "economy": round(o["runs"] * 6 / o["balls"], 2), "average": round(o["runs"] / o["wickets"], 1) if o["wickets"] else None,
            "best": f"{o['best'][0]}/{o['best'][1]}"},
    }
json.dump({
    "scope": "Men's T20 internationals in the Cricsheet archive",
    "caveat": "Cricsheet withholds matches involving Afghanistan, so totals can be lower than official career records.",
    "through": last, "matches_scanned": n_matches, "license": "ODC-BY 1.0, https://cricsheet.org", "players": out,
}, open(OUT / "player_stats.json", "w"), indent=1, ensure_ascii=False)
for n in ("V Kohli", "RG Sharma", "JJ Bumrah", "TA Boult", "FH Allen"):
    print(n, out[n]["batting"], out[n]["bowling"])
print(len(out), "players through", last)
