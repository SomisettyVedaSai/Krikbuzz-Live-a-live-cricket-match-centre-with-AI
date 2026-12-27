"""M2: in order, no gaps, no repeats, whatever the network does."""

import asyncio
import json

import pytest

from app.engine import engine, load_balls_since
from app.hub import RealtimeHub, _Event, hub
from app.simulator import simulator

ROOM = "ipl-clasico"


class Phone:
    """A stand-in for a browser's socket."""

    def __init__(self, delay=0.0, stuck=False):
        self.got, self.delay, self.stuck, self.closed = [], delay, stuck, None

    async def send_text(self, text):
        if self.stuck:
            await asyncio.sleep(3600)
        await asyncio.sleep(self.delay)
        self.got.append(json.loads(text))

    async def close(self, code=1000, reason=""):
        self.closed = code

    @property
    def seqs(self):
        return [m["seq"] for m in self.got if m["type"] == "ball"]


async def _settle(phone, upto, timeout=5):
    for _ in range(int(timeout / 0.02)):
        if phone.seqs and phone.seqs[-1] >= upto:
            return
        await asyncio.sleep(0.02)


@pytest.mark.asyncio
async def test_balls_bowled_during_a_replay_are_not_lost(world):
    """Version 1.0 failed here: a fan who reconnected while balls were being bowled never saw them."""
    await engine.reset_loop(ROOM)
    first = (await simulator.bowl(ROOM))["seq"]
    for _ in range(20):
        await simulator.bowl(ROOM)
    phone = Phone(delay=0.004)
    conn = hub.register(phone, ROOM, start_replaying=True, initial_seq=first)
    stored = await load_balls_since(ROOM, first)
    bowling = asyncio.create_task(_bowl(12))
    await hub.finish_replay_and_flush(conn, stored)
    last = await bowling
    await _settle(phone, last)
    hub.unregister(conn)
    assert phone.seqs == list(range(first + 1, last + 1))


async def _bowl(n):
    seq = 0
    for _ in range(n):
        seq = (await simulator.bowl(ROOM))["seq"]
        await asyncio.sleep(0.003)
    return seq


@pytest.mark.asyncio
async def test_a_message_lost_between_servers_is_fetched_from_the_database(world):
    h = RealtimeHub()
    h.load_balls = load_balls_since
    balls = [await simulator.bowl(ROOM) for _ in range(6)]
    phone = Phone()
    h.register(phone, ROOM, initial_seq=balls[0]["seq"])
    for b in (balls[1], balls[5]):  # 2, 3 and 4 never arrive
        h._fanout(ROOM, _Event({"type": "ball", **b}))
    await _settle(phone, balls[5]["seq"])
    assert phone.seqs == [b["seq"] for b in balls[1:]] and h.gap_repairs == 1
    await h.stop()


@pytest.mark.asyncio
async def test_repeats_and_late_copies_are_dropped(world):
    h, phone = RealtimeHub(), Phone()
    h.register(phone, ROOM, initial_seq=10)
    for seq in (11, 11, 12, 10, 12, 13):
        h._fanout(ROOM, _Event({"type": "ball", "seq": seq}))
    await _settle(phone, 13)
    assert phone.seqs == [11, 12, 13]
    await h.stop()


@pytest.mark.asyncio
async def test_one_stuck_phone_delays_nobody(world, monkeypatch):
    monkeypatch.setattr("app.hub.QUEUE_LIMIT", 20)
    h = RealtimeHub()
    stuck, fine = Phone(stuck=True), [Phone() for _ in range(50)]
    h.register(stuck, ROOM, initial_seq=0)
    for p in fine:
        h.register(p, ROOM, initial_seq=0)
    for seq in range(1, 41):
        h._fanout(ROOM, _Event({"type": "ball", "seq": seq}))
        if seq % 10 == 0:
            await asyncio.sleep(0.02)
    for p in fine:
        await _settle(p, 40)
        assert p.seqs == list(range(1, 41))
    await asyncio.sleep(0.05)
    assert stuck.closed == 4408 and h.dropped_slow >= 1  # told to come back with its last seq
    await h.stop()
