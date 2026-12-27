"""M4: the over is the deadline."""

import asyncio

import pytest

from app.engine import engine
from app.simulator import simulator

ROOM = "ipl-clasico"


async def _pick(client, headers, over, bucket="6-10", innings=1):
    return await client.post(f"/api/matches/{ROOM}/predictions", json={"innings": innings, "over": over, "bucket": bucket}, headers=headers)


@pytest.mark.asyncio
async def test_a_pick_racing_the_first_ball(client, anyone):
    """However close they come, a pick is stored before the over's first ball or not at all."""
    fans = [await anyone(client, f"Racer {i}") for i in range(12)]
    await engine.reset_loop(ROOM)
    for _ in range(5):
        await simulator.bowl(ROOM, {"runs": 0})

    async def later(i, headers):
        await asyncio.sleep(0.002 * i)
        return await _pick(client, headers, 2)

    async def bowl():
        await asyncio.sleep(0.008)
        await simulator.bowl(ROOM, {"runs": 0})
        return await simulator.bowl(ROOM, {"runs": 1})  # over 2 begins

    results = await asyncio.gather(bowl(), *[later(i, h) for i, (_, h) in enumerate(fans)])
    codes = [r.status_code for r in results[1:]]
    assert set(codes) <= {201, 409}
    for _ in range(5):
        await simulator.bowl(ROOM, {"runs": 1})
    for (_, h), code in zip(fans, codes):
        mine = (await client.get(f"/api/matches/{ROOM}/predictions", headers=h)).json()["my_predictions"]
        assert len(mine) == (code == 201) and all(p["scored"] and p["points_awarded"] == 10 for p in mine)


@pytest.mark.asyncio
async def test_two_taps_make_one_pick(client, anyone):
    _, h = await anyone(client)
    await engine.reset_loop(ROOM)
    codes = sorted(r.status_code for r in await asyncio.gather(*[_pick(client, h, 3) for _ in range(5)]))
    assert codes == [201, 409, 409, 409, 409]


@pytest.mark.asyncio
async def test_an_over_cut_short_by_a_win_is_still_scored(client, anyone):
    _, h = await anyone(client)
    await engine.reset_loop(ROOM)
    for _ in range(10):
        await simulator.bowl(ROOM, {"wicket": "bowled"})
    await engine.start_second_innings(ROOM)
    assert (await _pick(client, h, 1, "0-5", innings=2)).status_code == 201
    await simulator.bowl(ROOM, {"runs": 4})  # all out for 0, so any run wins it
    mine = (await client.get(f"/api/matches/{ROOM}/predictions", headers=h)).json()["my_predictions"]
    assert mine[0]["scored"] and mine[0]["actual_runs"] == 4 and mine[0]["points_awarded"] == 10
    assert (await _pick(client, h, 2, innings=2)).status_code == 409


@pytest.mark.asyncio
async def test_scoring_rules(client, anyone):
    trio = [(await anyone(client))[1] for _ in range(3)]
    await engine.reset_loop(ROOM)
    for h, bucket in zip(trio, ("0-5", "6-10", "11+")):
        assert (await _pick(client, h, 1, bucket)).status_code == 201
    for runs in (6, 6, 0, 0, 0, 0):
        await simulator.bowl(ROOM, {"runs": runs})
    points = [(await client.get(f"/api/matches/{ROOM}/predictions", headers=h)).json()["my_predictions"][0]["points_awarded"] for h in trio]
    assert points == [0, 3, 10]


@pytest.mark.asyncio
async def test_bad_picks(client, anyone):
    _, h = await anyone(client)
    assert (await _pick(client, h, 21)).status_code == 400
    assert (await _pick(client, h, 5, "12-99")).status_code == 422
    assert (await client.post(f"/api/matches/{ROOM}/predictions", json={"innings": 1, "over": 5, "bucket": "0-5"})).status_code == 401
