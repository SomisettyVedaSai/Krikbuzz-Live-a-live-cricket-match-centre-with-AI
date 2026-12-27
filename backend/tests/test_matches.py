"""The scorer, on real matches from start to finish and on invented ones."""

import json

import pytest
from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.engine import Delivery, engine
from app.models import Ball, Match
from app.providers.cricsheet import DATA, REPLAYS, replay
from app.simulator import simulator


async def _state(room):
    async with AsyncSessionLocal() as db:
        match = (await db.execute(select(Match).where(Match.id == room))).scalar_one()
        return match, list((await db.execute(select(Ball).where(Ball.match_id == room, Ball.loop_number == match.loop_number).order_by(Ball.seq))).scalars())


async def _play_out(room, limit=400):
    await engine.reset_loop(room)
    for _ in range(limit):
        await simulator.bowl(room)
        match, _ = await _state(room)
        if match.status == "completed":
            break
    return await _state(room)


@pytest.mark.asyncio
@pytest.mark.parametrize("room", list(REPLAYS))
async def test_a_real_match_ends_as_it_did(world, room):
    raw = json.loads((DATA / f"{REPLAYS[room]['file']}.json").read_text(encoding="utf-8"))
    match, balls = await _play_out(room)
    out = raw["info"]["outcome"]
    assert match.status == "completed"
    assert out["winner"] in match.result_text
    kind, by = next(iter(out["by"].items()))
    assert f"{by} {kind.rstrip('s')}" in match.result_text
    for n, inn in enumerate(raw["innings"][:2], 1):
        total = sum(b["runs"]["total"] for o in inn["overs"] for b in o["deliveries"])
        last = [b for b in balls if b.innings == n][-1]
        assert last.score_runs == total and last.batting_team == inn["team"]
    assert [b.seq for b in balls] == list(range(balls[0].seq, balls[0].seq + len(balls)))
    assert all(b.detail_level == "estimated" and b.shot_type is None and b.ball_speed_kph is None for b in balls), "nothing may be invented for a real ball"


def test_kohli_really_faced_boult():
    faced = [d for inn in replay("ind-nz-2017").innings for d in inn if d.striker == "V Kohli" and d.bowler == "TA Boult"]
    assert faced


@pytest.mark.asyncio
async def test_an_invented_match_obeys_the_laws(world):
    for _ in range(3):
        match, balls = await _play_out("ipl-clasico")
        assert match.status == "completed" and match.result_text
        for n in (1, 2):
            inn = [b for b in balls if b.innings == n]
            gone, last_over_bowler = set(), {}
            for i, b in enumerate(inn):
                assert b.batsman != b.non_striker
                assert not {b.batsman, b.non_striker} & gone, "a dismissed batter came back"
                if b.is_wicket:
                    gone.add(b.dismissed_player)
                last_over_bowler.setdefault(b.over_number, set()).add(b.bowler)
                if i:
                    assert b.is_free_hit == (bool(inn[i - 1].noballs) or (inn[i - 1].is_free_hit and not inn[i - 1].is_legal))
                    assert b.batsman == inn[i - 1].next_striker and b.non_striker == inn[i - 1].next_non_striker
                if b.is_free_hit and b.is_wicket:
                    assert b.wicket_type == "runout"
            assert all(len(x) == 1 for x in last_over_bowler.values()), "one bowler per over"
            overs = [next(iter(last_over_bowler[k])) for k in sorted(last_over_bowler)]
            assert all(a != b for a, b in zip(overs, overs[1:])), "nobody bowls two overs running"
            assert max(overs.count(x) for x in overs) <= 4
            assert inn[-1].score_wickets <= 10 and inn[-1].legal_balls_total <= 120


@pytest.mark.asyncio
async def test_seq_keeps_rising_when_a_match_starts_again(world):
    _, before = await _state("ipl-clasico")
    await engine.reset_loop("ipl-clasico")
    ball = await simulator.bowl("ipl-clasico")
    assert ball["seq"] == before[-1].seq + 1


@pytest.mark.asyncio
async def test_time_machine(client):
    await engine.reset_loop("ind-pak-2022")
    balls = [await simulator.bowl("ind-pak-2022") for _ in range(150)]
    now = (await client.get("/api/matches/ind-pak-2022")).json()
    for b in (balls[7], balls[60], balls[-20]):
        then = (await client.get(f"/api/matches/ind-pak-2022?at={b['seq']}")).json()
        assert (then["score"]["runs"], then["score"]["wickets"], then["current_innings"]) == (b["score_runs"], b["score_wickets"], b["innings"])
        assert then["as_of"]["seq"] == b["seq"] and then["result_text"] is None
        assert sum(x["runs"] for x in then["innings"][str(b["innings"])]["batting_card"]) + then["innings"][str(b["innings"])]["extras"] == b["score_runs"]
    after = (await client.get("/api/matches/ind-pak-2022")).json()
    assert after["score"] == now["score"], "looking back must not change the match"
    assert (await client.get("/api/matches/ind-pak-2022?at=99999999")).status_code == 404


@pytest.mark.asyncio
async def test_what_if_moves_the_right_way(client):
    good = (await client.get("/api/matches/ind-pak-2022/what-if?runs=20&wickets=0")).json()
    bad = (await client.get("/api/matches/ind-pak-2022/what-if?runs=2&wickets=3")).json()
    assert good["hypothetical"] and good["change"] > 0 > bad["change"]
    before = (await client.get("/api/matches/ind-pak-2022")).json()["last_seq"]
    assert before == (await client.get("/api/matches/ind-pak-2022")).json()["last_seq"]


@pytest.mark.asyncio
async def test_analytics_agree_with_the_scorecard(client):
    snap = (await client.get("/api/matches/ind-pak-2022")).json()
    a = (await client.get("/api/matches/ind-pak-2022/analytics")).json()
    for n in ("1", "2"):
        assert sum(o["runs"] for o in a["innings"][n]["over_summary"]) == snap["innings"][n]["runs"] == sum(p["runs"] for p in a["innings"][n]["partnerships"])
        assert sum(p["runs"] for p in a["innings"][n]["phases"]) == snap["innings"][n]["runs"]
    assert a["innings"]["1"]["has_shot_data"] is False


@pytest.mark.asyncio
async def test_a_real_match_cannot_be_rewritten(client, admin):
    r = await client.post("/api/matches/ind-pak-2022/simulate", json={"runs": 6}, headers=admin)
    assert r.status_code == 409
    assert (await client.post("/api/matches/ind-pak-2022/simulate", json={}, headers=admin)).status_code == 200


@pytest.mark.asyncio
async def test_only_supplied_tracking_earns_the_tracked_label(client, admin):
    ball = await simulator.bowl("ipl-clasico")
    assert ball["detail_level"] == "event"
    url = f"/api/matches/ipl-clasico/balls/{ball['seq']}/tracking"
    path = {"source": "Test rig", "ball": [[0, 0, 2.1, 9], [0.3, 0, 0.1, -4], [0.5, 0.1, 0.7, -8.9]]}
    assert (await client.post(url, json=path)).status_code == 401
    assert (await client.post(url, json={**path, "ball": [[1, 0, 0, 0], [0, 0, 0, 0], [2, 0, 0, 0]]}, headers=admin)).status_code == 422
    assert (await client.post(url, json=path, headers=admin)).status_code == 200
    stored = (await client.get(f"/api/matches/ipl-clasico/balls?since={ball['seq'] - 1}")).json()["balls"][0]
    assert stored["detail_level"] == "tracked" and stored["tracking"]["source"] == "Test rig"


@pytest.mark.asyncio
async def test_every_kind_of_extra_is_counted_where_it_belongs(world):
    await engine.reset_loop("ipl-clasico")
    pair = {"striker": "A", "non_striker": "B", "bowler": "C"}
    rows = [
        await engine.record("ipl-clasico", d) for d in (
            Delivery(**pair, wides=2), Delivery(**pair, noballs=1, runs_bat=4), Delivery(**pair, noballs=1, legbyes=2), Delivery(**pair, byes=3), Delivery(**pair, legbyes=1), Delivery(**pair, penalty=5),
        )
    ]
    assert [r["total_runs"] for r in rows] == [2, 5, 3, 3, 1, 5]
    assert [r["is_legal"] for r in rows] == [False, False, False, True, True, True]
    from app.stats_engine import build_innings_stats

    _, balls = await _state("ipl-clasico")
    s = build_innings_stats(balls, 20)
    assert s["runs"] == 19 and s["extras"] == 15 and s["legal_balls"] == 3
    assert s["bowling_card"][0]["runs"] == 8, "wides, no-balls and bat runs count against the bowler; byes, leg byes and penalties do not"
