import pytest

from app.engine import engine
from app.simulator import simulator

ROOM = "ipl-clasico"


@pytest.mark.asyncio
async def test_poll_one_vote_each(client, anyone):
    await engine.reset_loop(ROOM)
    for _ in range(12):
        await simulator.bowl(ROOM, {"runs": 1})
    _, h = await anyone(client)
    polls = (await client.get(f"/api/matches/{ROOM}/polls", headers=h)).json()["polls"]
    win = polls[0]
    assert win["mine"] is None and len(polls) == 2
    url = f"/api/matches/{ROOM}/polls/winner"
    assert (await client.post(url, json={"option": win["options"][0]})).status_code == 401
    assert (await client.post(url, json={"option": "Nobody"}, headers=h)).status_code == 404
    assert (await client.post(url, json={"option": win["options"][0]}, headers=h)).status_code == 201
    assert (await client.post(url, json={"option": win["options"][1]}, headers=h)).status_code == 409
    after = (await client.get(f"/api/matches/{ROOM}/polls", headers=h)).json()["polls"][0]
    assert after["mine"] == win["options"][0] and after["total"] == win["total"] + 1


@pytest.mark.asyncio
async def test_moments_belong_to_their_owner(client, anyone):
    ball = await simulator.bowl(ROOM, {"runs": 6})
    _, a = await anyone(client)
    _, b = await anyone(client)
    url = f"/api/matches/{ROOM}/moments"
    assert (await client.post(url, json={"seq": ball["seq"]}, headers=a)).status_code == 201
    assert (await client.post(url, json={"seq": ball["seq"]}, headers=a)).status_code == 409
    assert (await client.post(url, json={"seq": 10**8}, headers=a)).status_code == 404
    saved = (await client.get("/api/moments", headers=a)).json()["moments"]
    assert saved[0]["ball"]["runs_bat"] == 6
    assert (await client.get("/api/moments", headers=b)).json()["moments"] == []
    assert (await client.delete(f"/api/moments/{saved[0]['id']}", headers=b)).status_code == 404
    assert (await client.delete(f"/api/moments/{saved[0]['id']}", headers=a)).status_code == 200


@pytest.mark.asyncio
async def test_badges_follow_what_was_done(client, anyone):
    _, h = await anyone(client)
    earned = lambda r: {b["name"] for b in r.json()["badges"] if b["earned"]}
    assert earned(await client.get("/api/me/badges", headers=h)) == set()
    await engine.reset_loop(ROOM)
    await client.post(f"/api/matches/{ROOM}/predictions", json={"innings": 1, "over": 1, "bucket": "0-5"}, headers=h)
    for _ in range(6):
        await simulator.bowl(ROOM, {"runs": 0})
    assert {"First pick", "Called it"} <= earned(await client.get("/api/me/badges", headers=h))


@pytest.mark.asyncio
async def test_food_orders_are_a_labelled_demo_with_server_prices(client, anyone):
    _, h = await anyone(client)
    _, other = await anyone(client)
    menu = (await client.get("/api/eats/menu")).json()
    assert menu["is_demo"] and not menu["home_delivery"]["available"]
    item = menu["items"][0]
    body = {"items": [{"item_id": item["id"], "quantity": 3, "price_paise": 1}], "fulfilment": "seat", "stand": menu["stands"][0], "row": "B", "seat": "7"}
    assert (await client.post("/api/eats/orders", json=body)).status_code == 401
    assert (await client.post("/api/eats/orders", json={**body, "seat": " "}, headers=h)).status_code == 422
    assert (await client.post("/api/eats/orders", json={**body, "items": [{"item_id": "gold", "quantity": 1}]}, headers=h)).status_code == 422
    order = (await client.post("/api/eats/orders", json=body, headers=h)).json()
    assert order["total_paise"] == item["price_paise"] * 3 and order["is_demo"] and "No payment" in order["note"] and order["status"]["key"] == "placed"
    assert (await client.post(f"/api/eats/orders/{order['id']}/cancel", headers=other)).status_code == 404
    assert (await client.post(f"/api/eats/orders/{order['id']}/cancel", headers=h)).json()["status"]["key"] == "cancelled"


@pytest.mark.asyncio
async def test_preferences_are_kept(client, anyone):
    _, h = await anyone(client)
    r = await client.put("/api/auth/me/preferences", json={"favourite_teams": ["India"], "commentary_language": "hi", "role": "admin"}, headers=h)
    assert r.status_code == 200 and r.json()["role"] == "fan"
    assert (await client.get("/api/auth/me", headers=h)).json()["prefs"]["favourite_teams"] == ["India"]
