"""Trains the small, explainable T20 model used for win probability and projections.

Data: Cricsheet men's T20 internationals (ODC-BY 1.0, https://cricsheet.org).
Usage: python tools/train_match_model.py <dir-of-cricsheet-json> backend/app/model_data/t20_model.json

Two pieces, both evaluated on matches the model never saw (the most recent 20%):
  1. chase model   logistic regression: P(chasing side wins | runs needed, balls left, wickets in hand)
  2. resource model mean and spread of runs still to come | balls left, wickets in hand
Win probability in the first innings integrates (1) over the finish predicted by (2).
"""
import glob
import json
import math
import sys
from collections import defaultdict

import numpy as np

TOP = {"India", "Australia", "England", "New Zealand", "Pakistan", "South Africa", "Sri Lanka", "West Indies",
       "Bangladesh", "Zimbabwe", "Ireland", "Scotland", "Netherlands"}


def load(folder):
    out = []
    for path in glob.glob(folder + "/*.json"):
        d = json.load(open(path)); i = d["info"]
        if not (set(i["teams"]) <= TOP) or i.get("overs") != 20 or i.get("balls_per_over", 6) != 6:
            continue
        o = i["outcome"]
        if "winner" not in o or o.get("method") or len(d["innings"]) != 2:
            continue
        inns = []
        for inn in d["innings"]:
            rows, runs, wk, legal = [], 0, 0, 0
            for ov in inn["overs"]:
                for b in ov["deliveries"]:
                    ex = b.get("extras", {})
                    is_legal = not ("wides" in ex or "noballs" in ex)
                    w = sum(1 for x in b.get("wickets", []) if not x["kind"].startswith("retired"))
                    rows.append((runs, wk, legal, b["runs"]["total"], b["runs"]["batter"], w, is_legal))
                    runs += b["runs"]["total"]; wk += w; legal += is_legal
            inns.append((inn["team"], rows, runs, wk, legal))
        out.append((i["dates"][0], o["winner"], inns))
    return sorted(out, key=lambda m: m[0])


def chase_x(need, balls, wkts):
    need, balls, wkts = map(np.asarray, (need, balls, wkts))
    rr = need * 6 / np.maximum(balls, 1)
    lw = np.log(np.maximum(wkts, 0.3) / 10)
    lb = np.log(np.maximum(balls, 1) / 120)
    # required rate matters more the fewer balls remain; wickets matter more the more balls remain
    return np.stack([np.ones_like(rr, float), rr - 8, (rr - 8) * lb, lw, lw * lb, lb, need / 100.0,
                     np.maximum(rr - 12, 0)], -1)


def fit_logit(X, y, sw=None, l2=1.0, it=60):
    sw = np.ones(len(y)) if sw is None else sw
    b = np.zeros(X.shape[1]); R = np.eye(X.shape[1]) * l2; R[0, 0] = 0
    for _ in range(it):
        p = 1 / (1 + np.exp(-X @ b)); W = sw * p * (1 - p) + 1e-6
        b = b - np.linalg.solve((X * W[:, None]).T @ X + R, X.T @ (sw * (p - y)) + R @ b)
    return b


def main():
    ms = load(sys.argv[1]); cut = int(len(ms) * 0.8); tr, te = ms[:cut], ms[cut:]
    print("matches", len(ms), "train", len(tr), "test", len(te), "test from", te[0][0])

    def recency(matches):
        """Scoring rates have climbed, so a match loses half its weight every four years."""
        year = lambda d: int(d[:4]) + int(d[5:7]) / 12
        now = year(matches[-1][0])
        return {id(m): 0.5 ** ((now - year(m[0])) / 4) for m in matches}

    def chase_rows(matches):
        X, y, sw = [], [], []
        rec = recency(matches)
        for m in matches:
            _, winner, inns = m
            target = inns[0][2] + 1
            for r in inns[1][1]:
                need, balls, wk = target - r[0], 120 - r[2], 10 - r[1]
                if need > 0 and balls > 0 and wk > 0:
                    X.append((need, balls, wk)); y.append(winner == inns[1][0]); sw.append(rec[id(m)])
        return np.array(X, float), np.array(y, float), np.array(sw)

    Xt, yt, st = chase_rows(tr); Xe, ye, _ = chase_rows(te)
    beta = fit_logit(chase_x(*Xt.T), yt, st)
    sig = lambda z: 1 / (1 + np.exp(-z))
    pe = np.clip(sig(chase_x(*Xe.T) @ beta), 0.005, 0.995)
    brier = float(((pe - ye) ** 2).mean()); ll = float(-(ye * np.log(pe) + (1 - ye) * np.log(1 - pe)).mean())
    base = float(((yt.mean() - ye) ** 2).mean())
    calib = []
    for lo in np.arange(0, 1, 0.1):
        m = (pe >= lo) & (pe < lo + 0.1)
        if m.sum(): calib.append([round(float(pe[m].mean()), 3), round(float(ye[m].mean()), 3), int(m.sum())])

    # remaining first-innings runs by (balls left, wickets in hand), smoothed parametric fit
    def res_x(b, w):
        """b balls left, w wickets in hand; everything vanishes when either is zero"""
        t = b / 120
        f = 1 - np.exp(-0.42 * w)
        g = 1 - np.exp(-w / (0.9 + 6.0 * t))
        return np.stack([t * f, t * g, t * t * g, np.sqrt(t) * t * g, t * g * w / 10], -1)

    def fit_resource(matches):
        rec = recency(matches); B, Wk, Y, S = [], [], [], []
        for m in matches:
            for r in m[2][0][1]:
                B.append(120 - r[2]); Wk.append(10 - r[1]); Y.append(m[2][0][2] - r[0]); S.append(rec[id(m)])
        B, Wk, Y, S = (np.array(a, float) for a in (B, Wk, Y, S))
        q = np.sqrt(S)[:, None]
        coef, *_ = np.linalg.lstsq(res_x(B, Wk) * q, Y * q[:, 0], rcond=None)
        resid = Y - res_x(B, Wk) @ coef
        v, *_ = np.linalg.lstsq(np.stack([B / 120, (B / 120) ** 2], -1) * q, resid ** 2 * q[:, 0], rcond=None)
        return coef, v

    coef, v = fit_resource(tr)
    Be, We, Ye = [], [], []
    for _, _, inns in te:
        for r in inns[0][1]:
            Be.append(120 - r[2]); We.append(10 - r[1]); Ye.append(inns[0][2] - r[0])
    err = np.array(Ye) - res_x(np.array(Be, float), np.array(We, float)) @ coef
    ck = {k: round(float(np.abs(err[np.array(Be) == k]).mean()), 1) for k in (120, 84, 60, 36, 12)}

    # next-ball rates by phase and wickets lost, for live wicket and boundary chance
    phases = {"powerplay": (0, 36), "middle": (36, 90), "death": (90, 121)}
    rates = {}
    for ph, (a, b) in phases.items():
        for band, (wa, wb) in {"0-2": (0, 3), "3-5": (3, 6), "6-9": (6, 10)}.items():
            n = w = f = s = d = 0
            for _, _, inns in ms:
                for inn in inns:
                    for r in inn[1]:
                        if a <= r[2] < b and wa <= r[1] < wb:
                            n += 1; w += r[5] > 0; f += r[4] == 4; s += r[4] == 6; d += r[3] == 0
            rates[f"{ph}|{band}"] = {"n": n, "wicket": round(w / n, 4), "four": round(f / n, 4), "six": round(s / n, 4), "dot": round(d / n, 4)}

    # first-innings win probability check on held-out games
    def first_p(runs, balls, wk):
        mu = runs + float(res_x(np.array([balls], float), np.array([wk], float))[0] @ coef)
        sd = math.sqrt(max(1.0, v[0] * balls / 120 + v[1] * (balls / 120) ** 2))
        q = np.array([-1.645, -1.036, -0.674, -0.385, -0.126, 0.126, 0.385, 0.674, 1.036, 1.645])
        finals = np.maximum(mu + sd * q, runs)
        return 1 - float(sig(chase_x(finals + 1, np.full(10, 120.0), np.full(10, 10.0)) @ beta).mean())
    fb, fn = 0.0, 0
    for _, winner, inns in te:
        for r in inns[0][1][::12]:
            fb += (first_p(r[0], 120 - r[2], 10 - r[1]) - (winner == inns[0][0])) ** 2; fn += 1

    # metrics above are from the held-out split; the shipped coefficients are refitted on everything
    Xa, ya, sa = chase_rows(ms)
    beta = fit_logit(chase_x(*Xa.T), ya, sa)
    coef, v = fit_resource(ms)
    model = {
        "name": "krikbuzz-t20-v1",
        "source": "Cricsheet men's T20 internationals between 13 leading sides, ODC-BY 1.0",
        "matches": len(ms), "evaluated_with_train_matches": len(tr), "tested_on_matches": len(te), "last_match": ms[-1][0], "test_from": te[0][0],
        "chase_beta": [round(float(x), 6) for x in beta],
        "resource_coef": [round(float(x), 5) for x in coef],
        "resource_var": [round(float(x), 4) for x in v],
        "next_ball": rates,
        "metrics": {"chase_brier": round(brier, 4), "chase_log_loss": round(ll, 4), "coin_flip_brier": round(base, 4),
                    "first_innings_brier": round(fb / fn, 4), "projection_mae_by_balls_left": ck, "calibration": calib},
    }
    json.dump(model, open(sys.argv[2], "w"), indent=1)
    print(json.dumps(model["metrics"], indent=0)); print(beta, coef, v)
    for a in [(60, 36, 10), (150, 120, 10), (180, 120, 10), (30, 12, 5), (12, 6, 3), (90, 36, 10), (50, 36, 3)]:
        print(a, round(float(sig(chase_x(*[np.array([float(x)]) for x in a]) @ beta)[0]), 3))
    print("par 20ov", res_x(np.array([120.]), np.array([10.])) @ coef, "36 balls 10w", res_x(np.array([36.]), np.array([10.])) @ coef, "36b 1w", res_x(np.array([36.]), np.array([1.])) @ coef)


main()
