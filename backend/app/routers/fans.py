"""Fan zone: polls, saved moments, badges."""

import json
from collections import Counter
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth import get_current_user, get_current_user_optional
from ..database import get_db
from ..engine import engine
from ..hub import hub
from ..models import Ball, ChatMessage, LeaderboardScore, Match, Moment, PollVote, Prediction, User
from ..schemas import MomentRequest, PollVoteRequest
from ..stats_engine import build_match_snapshot, serialize_ball
from .matches import get_match_or_404

router = APIRouter(prefix="/api", tags=["fans"])


def _polls(match: Match, snap: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Questions that follow the match. `closed` once the answer can be known."""
    over = match.status == "completed"
    polls = [{"key": "winner", "question": "Who wins this one?", "options": [match.team_a, match.team_b], "closed": over,
              "answer": next((t for t in (match.team_a, match.team_b) if (match.result_text or "").startswith(t)), None) if over else None}]
    bat = [p["name"] for p in snap["innings"]["1"]["top_scorers"][:2] + snap["innings"]["2"]["top_scorers"][:2] if p["balls"]]
    if len(bat) >= 2:
        best = max((p for i in ("1", "2") for p in snap["innings"][i]["batting_card"]), key=lambda p: p["runs"])["name"]
        polls.append({"key": f"best-bat-{match.current_innings}", "question": "Best knock so far?", "options": list(dict.fromkeys(bat))[:4], "closed": over, "answer": None, "note": f"{best} has the most runs"})
    return polls


@router.get("/matches/{match_id}/polls")
async def get_polls(match_id: str, user: Optional[User] = Depends(get_current_user_optional), db: AsyncSession = Depends(get_db)):
    match = await get_match_or_404(db, match_id)
    snap = build_match_snapshot(match, await engine.balls(db, match), compact=True)
    votes = (await db.execute(select(PollVote.poll_key, PollVote.option, func.count()).where(
        PollVote.match_id == match_id, PollVote.loop_number == match.loop_number).group_by(PollVote.poll_key, PollVote.option))).all()
    mine = {} if not user else dict((await db.execute(select(PollVote.poll_key, PollVote.option).where(
        PollVote.match_id == match_id, PollVote.loop_number == match.loop_number, PollVote.user_id == user.id))).tuples().all())
    out = []
    for p in _polls(match, snap):
        counts = Counter({opt: n for key, opt, n in votes if key == p["key"]})
        out.append({**p, "votes": {o: counts.get(o, 0) for o in p["options"]}, "total": sum(counts.values()), "mine": mine.get(p["key"])})
    return {"match_id": match_id, "polls": out}


@router.post("/matches/{match_id}/polls/{poll_key}", status_code=status.HTTP_201_CREATED)
async def vote(match_id: str, poll_key: str, payload: PollVoteRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    match = await get_match_or_404(db, match_id)
    snap = build_match_snapshot(match, await engine.balls(db, match), compact=True)
    poll = next((p for p in _polls(match, snap) if p["key"] == poll_key), None)
    if not poll or payload.option not in poll["options"]:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That poll has moved on.")
    if poll["closed"]:
        raise HTTPException(status.HTTP_409_CONFLICT, "Voting has closed.")
    db.add(PollVote(match_id=match_id, loop_number=match.loop_number, poll_key=poll_key, user_id=user.id, option=payload.option))
    try:
        await db.commit()
    except IntegrityError:
        raise HTTPException(status.HTTP_409_CONFLICT, "You have already voted.")
    await hub.broadcast(match_id, {"type": "poll_update", "match_id": match_id, "poll_key": poll_key})
    return {"status": "counted"}


# ---------- moments ----------
@router.get("/moments")
async def my_moments(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Moment, Match.title, Match.mode).join(Match, Match.id == Moment.match_id).where(Moment.user_id == user.id).order_by(Moment.created_at.desc()).limit(100))).all()
    return {"moments": [{"id": m.id, "match_id": m.match_id, "match_title": title, "mode": mode, "seq": m.seq, "note": m.note, "ball": json.loads(m.ball_json), "created_at": m.created_at.isoformat()} for m, title, mode in rows]}


@router.post("/matches/{match_id}/moments", status_code=status.HTTP_201_CREATED)
async def save_moment(match_id: str, payload: MomentRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    ball = (await db.execute(select(Ball).where(Ball.match_id == match_id, Ball.seq == payload.seq))).scalar_one_or_none()
    if not ball:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That ball is no longer stored.")
    m = Moment(user_id=user.id, match_id=match_id, seq=payload.seq, note=payload.note.strip(), ball_json=json.dumps(serialize_ball(ball), ensure_ascii=False))
    db.add(m)
    try:
        await db.commit()
    except IntegrityError:
        raise HTTPException(status.HTTP_409_CONFLICT, "You have already saved this ball.")
    return {"id": m.id, "seq": m.seq}


@router.delete("/moments/{moment_id}")
async def delete_moment(moment_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(delete(Moment).where(Moment.id == moment_id, Moment.user_id == user.id))
    await db.commit()
    if not res.rowcount:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Moment not found.")
    return {"status": "deleted"}


# ---------- badges ----------
@router.get("/me/badges")
async def badges(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Earned from stored activity, recomputed each time, so a badge can't be claimed from the browser."""
    count = lambda model: select(func.count()).select_from(model).where(model.user_id == user.id)
    picks, chats, moments, votes = [(await db.execute(count(m))).scalar_one() for m in (Prediction, ChatMessage, Moment, PollVote)]
    exact, best, points = (await db.execute(select(func.coalesce(func.sum(LeaderboardScore.exact_hits), 0), func.coalesce(func.max(LeaderboardScore.best_streak), 0),
                                                   func.coalesce(func.sum(LeaderboardScore.points), 0)).where(LeaderboardScore.user_id == user.id))).one()
    rows = [("First pick", "Make an over prediction", picks, 1), ("Called it", "Get an over exactly right", exact, 1), ("Sharp eye", "Get 10 overs exactly right", exact, 10),
            ("On a roll", "3 exact picks in a row", best, 3), ("Century maker", "Reach 100 points", points, 100), ("Voice of the stand", "Send 10 chat messages", chats, 10),
            ("Collector", "Save 5 moments", moments, 5), ("Had your say", "Vote in a poll", votes, 1)]
    return {"badges": [{"name": n, "how": h, "progress": min(int(v), t), "target": t, "earned": v >= t} for n, h, v, t in rows], "points": int(points), "exact_hits": int(exact)}
