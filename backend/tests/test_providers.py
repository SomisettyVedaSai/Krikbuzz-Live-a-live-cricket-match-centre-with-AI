"""Live feeds. The samples follow each provider's documented shape; no live key was available when they were written."""

import pytest
from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.engine import Delivery
from app.models import Ball, Match
from app.providers.base import Capabilities, CricketProvider, LiveFeed, LiveMatch
from app.providers.cricketdata import parse_balls
from app.providers.live import LiveFollower
from app.providers.sportmonks import parse_ball


def test_cricketdata_balls():
    row = lambda n, **k: {"n": n, "inning": 0, "over": 0, "ball": n, "batsman": {"name": "Virat Kohli"}, "bowler": {"name": "Trent Boult"}, "runs": 0, "penalty": None, "extras": 0, **k}
    innings = parse_balls([row(2, penalty="wide", extras=1), row(1, runs=4), row(3, penalty="legbyes", extras=2), row(4, dismissal="catch", catcher={"name": "Tim Southee"}),
                           row(5, batsman={"name": "Rishabh Pant"}, runs=1), {"n": 6, "inning": 1, "batsman": {"name": "Devon Conway"}, "bowler": {"name": "Jasprit Bumrah"}, "runs": 6}])
    a, b, c, d, e = innings[0]
    assert (a.runs_bat, b.wides, c.legbyes, d.wicket_type, d.player_out, d.fielder) == (4, 1, 2, "caught", "Virat Kohli", "Tim Southee")
    assert e.striker == "Rishabh Pant" and innings[1][0].runs_bat == 6
    assert all(x.detail_level == "estimated" and x.shot_type is None for x in innings[0])


def test_sportmonks_balls():
    who = lambda n: {"data": {"fullname": n}}
    base = {"id": 7, "batsman": who("Virat Kohli"), "batsmanone": who("Virat Kohli"), "batsmantwo": who("KL Rahul"), "bowler": who("Trent Boult")}
    four = parse_ball({**base, "score": {"data": {"name": "FOUR", "runs": 4}}})
    assert (four.striker, four.non_striker, four.runs_bat, four.is_legal) == ("Virat Kohli", "KL Rahul", 4, True)
    wide = parse_ball({**base, "score": {"data": {"name": "1 Wide", "runs": 1}}})
    assert wide.wides == 1 and wide.runs_bat == 0 and not wide.is_legal
    out = parse_ball({**base, "score": {"data": {"name": "Catch Out", "runs": 0, "is_wicket": True}}, "catchstump": who("Tim Southee")})
    assert (out.wicket_type, out.fielder) == ("caught", "Tim Southee")


class Fake(CricketProvider):
    key, label, capabilities, calls_per_day = "fake", "Test feed", Capabilities(ball_by_ball=True), 100
    now: LiveFeed

    def configured(self):
        return True

    async def feed(self, match):
        return self.now


@pytest.mark.asyncio
async def test_following_a_live_match(world):
    ball = lambda i, n, **k: Delivery(striker=f"Bat{i}", non_striker=f"Mate{i}", bowler=f"Bowl{i}", source_ref=f"t:{i}:{n}", detail_level="estimated", **k)
    p, f = Fake(), LiveFollower()
    first, second = [ball(1, n, runs_bat=1) for n in range(6)], [ball(2, n, runs_bat=2) for n in range(3)]
    feed = lambda innings, scores, done=False, status="Live": LiveFeed(batting=["Home", "Away"], innings=innings, status=status, finished=done, toss="", official_scores=scores)
    p.now = feed([first[:3]], [(3, 0)])
    m = LiveMatch(provider_id="42", name="Home v Away", format="T20", status="", venue="", teams=("Home", "Away"), shorts=("HOM", "AWY"), is_live=True, ball_by_ball=True, raw={})
    room = await f.follow(p, m)
    p.now = feed([first], [(6, 0)])
    await f._absorb(room, p.now)
    await f._absorb(room, p.now)  # the same answer twice adds nothing
    p.now = feed([first, second], [(6, 0), (9, 0)], done=True, status="Away won")
    await f._absorb(room, p.now)
    await f.stop()
    async with AsyncSessionLocal() as db:
        balls = list((await db.execute(select(Ball).where(Ball.match_id == room).order_by(Ball.seq))).scalars())
        match = (await db.execute(select(Match).where(Match.id == room))).scalar_one()
    assert [b.source_ref for b in balls] == [d.source_ref for d in first + second]
    assert [b.innings for b in balls] == [1] * 6 + [2] * 3 and balls[-1].batting_team == "Away"
    assert match.status == "completed" and match.mode == "live"
    assert f.state[room]["agrees_with_provider"] is False  # 6 against the provider's 9: the app says so instead of hiding it


def test_polling_stays_inside_the_free_quota():
    p = Fake()
    assert LiveFollower().poll_seconds(p) * p.calls_per_day >= 4 * 3600
