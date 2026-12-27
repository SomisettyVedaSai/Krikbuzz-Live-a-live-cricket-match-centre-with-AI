"""Super Over: one ball, one answer, whoever asks and however often."""

import asyncio

import pytest

from app import superover as rules


def aim(d):
    """The widest gap between the fielders."""
    return max(range(0, 360, 15), key=lambda a: min(rules._apart(a, f["angle"]) for f in d["field"]))


def test_the_same_swing_is_always_worth_the_same():
    d = rules.bowl("seed", 1, 3)
    assert d == rules.bowl("seed", 1, 3)
    assert rules.swing("seed", d, 120, False, 20) == rules.swing("seed", d, 120, False, 20)
    assert d != rules.bowl("another", 1, 3)


def test_timing_and_shot_choice_are_what_win():
    def average(offset, picker):
        total = 0
        for n in range(400):
            d = rules.bowl(str(n), 1, 3)
            total += rules.swing(str(n), d, picker(d), False, offset)["runs"]
        return total / 400

    into_gap, at_fielder = aim, lambda d: d["field"][1]["angle"]
    assert average(0, into_gap) > average(130, into_gap) > average(230, into_gap) > average(400, into_gap) == 0
    assert average(0, into_gap) > average(0, at_fielder) + 1


def test_every_result_is_possible_cricket():
    names = set()
    for n in range(600):
        d = rules.bowl(str(n), 1 + n % 6, 1 + n % 9)
        for lofted in (True, False):
            r = rules.swing(str(n), d, (n * 45) % 360, lofted, (n * 37) % 700 - 350)
            assert r["runs"] in (0, 1, 2, 4, 6) and not (r["wicket"] and r["runs"])
            assert r["wicket"] in (None, "caught", "bowled") and (r["fielder"] is not None) == (r["wicket"] == "caught")
            assert lofted or r["runs"] != 6
            names.add(r["shot"])
    assert len(names) > 6


@pytest.mark.asyncio
async def test_a_game_from_first_ball_to_last(client, anyone):
    _, me = await anyone(client, "Batter")
    g = (await client.post("/api/superover", json={"mode": "daily"}, headers=me)).json()
    assert g["status"] == "live" and g["balls_left"] == 6 and "seed" not in g
    while g["status"] == "live":
        d = g["next"]
        before = g["runs"]
        g = (await client.post(f"/api/superover/{g['id']}/swing", json={"ball": d["ball"], "angle": aim(d), "lofted": False, "offset_ms": 10}, headers=me)).json()
        assert g["runs"] == before + g["last"]["runs"]
    assert g["next"] is None and g["runs"] == sum(b["runs"] for b in g["balls"])
    board = (await client.get("/api/superover/leaderboard?mode=daily", headers=me)).json()["leaderboard"]
    assert [r for r in board if r["you"]][0]["runs"] == g["runs"]


@pytest.mark.asyncio
async def test_a_ball_cannot_be_played_twice(client):
    g = (await client.post("/api/superover", json={"mode": "daily"})).json()
    body = [{"ball": 1, "angle": a, "lofted": True, "offset_ms": 0} for a in (90, 180, 240, 270, 120)]
    got = await asyncio.gather(*[client.post(f"/api/superover/{g['id']}/swing", json=b) for b in body])
    states = [r.json() for r in got]
    assert all(r.status_code == 200 for r in got) and all(len(s["balls"]) == 1 for s in states)
    assert len({str(s["balls"]) for s in states}) == 1, "every tap hears about the same ball"


@pytest.mark.asyncio
async def test_todays_over_is_the_same_for_everyone_and_games_are_private(client, anyone):
    _, me = await anyone(client, "Mine")
    a = (await client.post("/api/superover", json={"mode": "daily"}, headers=me)).json()
    b = (await client.post("/api/superover", json={"mode": "daily"})).json()
    assert (a["target"], a["next"]) == (b["target"], b["next"])
    assert (await client.post(f"/api/superover/{a['id']}/swing", json={"ball": 1})).status_code == 404
    # a second try does not replace the first on the board
    for angle in (0, None):
        g = (await client.post("/api/superover", json={"mode": "daily"}, headers=me)).json()
        while g["status"] == "live":
            g = (await client.post(f"/api/superover/{g['id']}/swing", json={"ball": g["next"]["ball"], "angle": aim(g["next"]) if angle == 0 else None, "offset_ms": 0 if angle == 0 else None}, headers=me)).json()
        if angle == 0:
            first = g["runs"]
    mine = [r for r in (await client.get("/api/superover/leaderboard?mode=daily", headers=me)).json()["leaderboard"] if r["you"]]
    assert len(mine) == 1 and mine[0]["runs"] == first


@pytest.mark.asyncio
async def test_the_ladder_gets_harder_only_after_a_win(client):
    g = (await client.post("/api/superover", json={"mode": "ladder"})).json()
    cheat = (await client.post("/api/superover", json={"mode": "ladder", "after": g["id"]})).json()
    assert g["level"] == cheat["level"] == 1
    for _ in range(12):
        while g["status"] == "live":
            g = (await client.post(f"/api/superover/{g['id']}/swing", json={"ball": g["next"]["ball"], "angle": aim(g["next"]), "offset_ms": 0})).json()
        if g["status"] == "won":
            break
        g = (await client.post("/api/superover", json={"mode": "ladder"})).json()
    up = (await client.post("/api/superover", json={"mode": "ladder", "after": g["id"]})).json()
    assert g["status"] == "won" and up["level"] == 2 and up["target"] > g["target"]


@pytest.mark.asyncio
async def test_rewriting_a_ball_changes_the_picture_but_not_the_match(client, admin):
    mid = "ind-pak-2022"
    await client.post(f"/api/matches/{mid}/simulate", json={"action": "bowl", "count": 5}, headers=admin)
    balls = [b for b in (await client.get(f"/api/matches/{mid}/balls")).json()["balls"] if b["is_legal"]]
    b = balls[-1]
    then = (await client.get(f"/api/matches/{mid}?at={b['seq']}")).json()
    get = lambda q: client.get(f"/api/matches/{mid}/rewrite?seq={b['seq']}&{q}")
    six, out = (await get("runs=6")).json(), (await get("wicket=true")).json()
    assert six["imagined"] and six["rewritten_pct"] > out["rewritten_pct"]
    same = (await get(f"runs={b['runs_bat']}&wicket={str(b['is_wicket']).lower()}")).json()
    if not b["extras"]:
        assert same["change"] == 0
    side = "team_a" if b["batting_team"] == then["team_a"]["name"] else "team_b"
    assert abs(same["actual_pct"] - then["win_prob"][side]) < 0.11, "must agree with the figure on the match page"
    assert (await client.get(f"/api/matches/{mid}?at={b['seq']}")).json()["score"] == then["score"]
    assert (await client.get(f"/api/matches/{mid}/rewrite?seq=99999999&runs=1")).status_code == 404
