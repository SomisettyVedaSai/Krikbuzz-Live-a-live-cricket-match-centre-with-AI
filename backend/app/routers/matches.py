import json
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..analytics import build_analytics
from ..auth import require_admin
from ..database import get_db
from ..engine import engine
from ..hub import hub
from ..model import batting_first_win_probability
from ..models import Ball, InningsSummary, Match, User
from ..schemas import SimulateRequest, TrackingRequest
from ..simulator import SCENARIOS, simulator
from ..stats_engine import build_match_snapshot, serialize_ball

router = APIRouter(prefix="/api/matches", tags=["matches"])
_snapshots: Dict[str, Tuple[tuple, Dict[str, Any]]] = {}


async def get_match_or_404(db: AsyncSession, match_id: str) -> Match:
    match = (await db.execute(select(Match).where(Match.id == match_id))).scalar_one_or_none()
    if not match:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Match '{match_id}' not found.")
    return match


async def _snapshot(db: AsyncSession, match: Match) -> Dict[str, Any]:
    """Built once per ball, however many fans ask for it."""
    stamp = (match.loop_number, match.last_seq, match.status, match.current_innings, match.is_paused, match.info_json)
    hit = _snapshots.get(match.id)
    if not hit or hit[0] != stamp:
        hit = (stamp, build_match_snapshot(match, await engine.balls(db, match)))
        _snapshots[match.id] = hit
    return hit[1]


async def _summaries(db: AsyncSession, match: Match) -> List[Dict[str, Any]]:
    rows = (await db.execute(select(InningsSummary).where(
        InningsSummary.match_id == match.id, InningsSummary.loop_number == match.loop_number).order_by(InningsSummary.innings))).scalars()
    return [{"innings": s.innings, "batting_team": s.batting_team, "score_line": s.score_line, "headline": s.headline,
             "highlights": json.loads(s.highlights_json), "top_performer": s.top_performer, "provider": s.provider} for s in rows]


class _Then:
    """A match as it stood after one ball. Reads like a Match, and nothing is written back."""

    def __init__(self, match: Match, ball: Ball, first_total: Optional[int]) -> None:
        self._match = match
        self.loop_number, self.current_innings, self.last_seq = ball.loop_number, ball.innings, ball.seq
        self.status, self.result_text = "live", None
        self.target_runs = first_total + 1 if ball.innings == 2 and first_total is not None else None
        self.batting_first = ball.batting_team if ball.innings == 1 else ball.bowling_team

    def __getattr__(self, name: str) -> Any:
        return getattr(self._match, name)


async def _as_of(db: AsyncSession, match: Match, seq: int) -> Tuple[Any, List[Ball]]:
    """The time machine: every view of the match can be asked for as it was after ball `seq`."""
    ball = (await db.execute(select(Ball).where(Ball.match_id == match.id, Ball.seq == seq))).scalar_one_or_none()
    if not ball:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That ball is no longer stored.")
    rows = list((await db.execute(select(Ball).where(Ball.match_id == match.id, Ball.loop_number == ball.loop_number, Ball.seq <= seq).order_by(Ball.seq))).scalars())
    first_total = next((b.score_runs for b in reversed(rows) if b.innings == 1), None)
    return _Then(match, ball, first_total), rows


_ORDER = {"demo": 0}


@router.get("")
async def list_matches(db: AsyncSession = Depends(get_db)):
    matches = list((await db.execute(select(Match))).scalars().all())
    matches.sort(key=lambda m: (_ORDER.get(m.id, 1 if m.mode == "live" else 2 if m.mode == "replay" else 3), m.id))
    out = []
    for m in matches:
        snap = dict(await _snapshot(db, m))
        for heavy in ("worm", "wagon_wheel", "pitch_map", "squads", "recent_balls"):
            snap.pop(heavy, None)
        out.append({**snap, "viewers": hub.viewers(m.id)})
    return {"matches": out}


@router.get("/{match_id}")
async def get_match(match_id: str, at: Optional[int] = Query(default=None, ge=1), db: AsyncSession = Depends(get_db)):
    """The match now, or with `at=<seq>` exactly as it stood after that ball."""
    match = await get_match_or_404(db, match_id)
    if at is not None and at != match.last_seq:
        then, rows = await _as_of(db, match, at)
        return {**build_match_snapshot(then, rows), "as_of": {"seq": at, "live": False}, "viewers": hub.viewers(match_id)}
    return {**await _snapshot(db, match), "innings_summaries": await _summaries(db, match), "viewers": hub.viewers(match_id)}


@router.get("/{match_id}/balls")
async def get_balls(
    match_id: str,
    since: int = Query(default=0, ge=0),
    limit: Optional[int] = Query(default=None, ge=1, le=2000),
    current_loop_only: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
):
    """Contract: every ball after `since`, in `seq` order."""
    match = await get_match_or_404(db, match_id)
    stmt = select(Ball).where(Ball.match_id == match.id, Ball.seq > since)
    if current_loop_only:
        stmt = stmt.where(Ball.loop_number == match.loop_number)
    rows = (await db.execute(stmt.order_by(Ball.seq).limit(limit))).scalars().all()
    oldest = (await db.execute(select(func.min(Ball.seq)).where(Ball.match_id == match.id))).scalar_one_or_none()
    return {
        "match_id": match.id, "since": since, "last_seq": match.last_seq, "oldest_seq": oldest, "loop_number": match.loop_number,
        "balls": [serialize_ball(b) for b in rows],
    }


@router.get("/{match_id}/analytics")
async def get_analytics(match_id: str, at: Optional[int] = Query(default=None, ge=1), db: AsyncSession = Depends(get_db)):
    match = await get_match_or_404(db, match_id)
    if at is not None and at != match.last_seq:
        return build_analytics(*await _as_of(db, match, at))
    return build_analytics(match, await engine.balls(db, match))


@router.get("/{match_id}/what-if")
async def what_if(match_id: str, runs: int = Query(..., ge=0, le=36), wickets: int = Query(default=0, ge=0, le=6), db: AsyncSession = Depends(get_db)):
    """A hypothetical next over. Nothing is stored; the answer is a model estimate and says so."""
    match = await get_match_or_404(db, match_id)
    snap = await _snapshot(db, match)
    if match.status == "completed":
        raise HTTPException(status.HTTP_409_CONFLICT, "The match is over.")
    s, n = snap["score"], match.current_innings
    legal = min(match.overs_per_innings * 6, s["legal_balls"] + 6)
    args = (n, match.overs_per_innings, s["runs"] + runs, min(10, s["wickets"] + wickets), legal, match.target_runs)
    first = batting_first_win_probability(*args) * 100
    pct = round(first if n == 1 else 100 - first, 1)
    now = snap["win_prob"]["team_a"] if s["batting_team"] == match.team_a else snap["win_prob"]["team_b"]
    return {"hypothetical": True, "batting_team": s["batting_team"], "runs": runs, "wickets": wickets, "now_pct": now, "then_pct": pct, "change": round(pct - now, 1),
            "score_then": f"{args[2]}/{args[3]}", "overs_then": f"{legal // 6}.{legal % 6}"}


@router.get("/{match_id}/rewrite")
async def rewrite(match_id: str, seq: int = Query(..., ge=1), runs: int = Query(default=0, ge=0, le=6), wicket: bool = Query(default=False), db: AsyncSession = Depends(get_db)):
    """One ball with a different result: what it would have done to the chance of winning. Imagined, and nothing is stored."""
    match = await get_match_or_404(db, match_id)
    then, rows = await _as_of(db, match, seq)
    b = rows[-1]
    if not b.is_legal:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Pick a legal ball: a wide or no-ball is bowled again anyway.")
    total = b.score_runs - b.total_runs + (0 if wicket else runs)
    down = min(10, b.score_wickets - int(b.is_wicket) + int(wicket))

    def chance(r: int, w: int) -> float:
        p = batting_first_win_probability(b.innings, match.overs_per_innings, r, w, b.legal_balls_total, then.target_runs) * 100
        return round(p if b.innings == 1 else 100 - p, 1)

    actual, imagined = chance(b.score_runs, b.score_wickets), chance(total, down)
    return {"imagined": True, "seq": seq, "batting_team": b.batting_team, "bowling_team": b.bowling_team, "actual_pct": actual, "rewritten_pct": imagined, "change": round(imagined - actual, 1), "score_then": f"{total}/{down}"}


@router.get("/{match_id}/summaries")
async def get_summaries(match_id: str, db: AsyncSession = Depends(get_db)):
    match = await get_match_or_404(db, match_id)
    return {"match_id": match.id, "loop_number": match.loop_number, "summaries": await _summaries(db, match)}


@router.post("/{match_id}/simulate")
async def simulate_ball(
    match_id: str,
    payload: Optional[SimulateRequest] = None,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Admin only, checked on the server."""
    match = await get_match_or_404(db, match_id)
    req = payload or SimulateRequest()
    if match.mode == "live":
        raise HTTPException(status.HTTP_409_CONFLICT, "This is a real live match. It cannot be simulated.")
    chosen = any((req.runs is not None, req.wicket, req.extra_type, req.batsman, req.bowler, req.commentary, req.action in ("scenario",)))
    if match.mode == "replay" and chosen:
        raise HTTPException(status.HTTP_409_CONFLICT, "This is a real match being replayed. Its results cannot be changed.")

    if req.action in ("pause", "resume"):
        match.is_paused = req.action == "pause"
        await db.commit()
        return {"status": "paused" if match.is_paused else "resumed", "match_id": match_id}
    await db.rollback()  # release the read before the engine writes
    if req.action == "reset":
        return {"status": "reset", "match_id": match_id, "snapshot": await engine.reset_loop(match_id)}

    created: List[Dict[str, Any]] = []
    if req.action == "scenario":
        if not req.scenario:
            raise HTTPException(422, "Choose a scenario.")
        for step in SCENARIOS[req.scenario]:
            created.append(await simulator.bowl(match_id, step))
    elif req.action == "complete_over":
        force = {"runs": req.runs} if req.runs is not None else None
        for _ in range(24):  # extras can stretch an over, but not without end
            b = await simulator.bowl(match_id, force)
            created.append(b)
            if not b or (b["is_legal"] and b["ball_in_over"] == 6):
                break
    else:
        force = None
        if chosen:
            force = {"runs": req.runs, "extra": req.extra_type, "extras": req.extras, "wicket": (req.wicket_type or "caught") if req.wicket else None,
                     "batsman": req.batsman, "bowler": req.bowler, "commentary": req.commentary}
        for _ in range(req.count):
            created.append(await simulator.bowl(match_id, force))
    created = [b for b in created if b]
    return {"status": "ok", "count": len(created), "ball": created[-1] if created else None, "balls": created}


@router.post("/{match_id}/balls/{seq}/tracking")
async def attach_tracking(match_id: str, seq: int, payload: TrackingRequest, _admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Attaches verified ball-tracking to one ball. Only this turns the 3D label into TRACKED DATA."""
    ball = (await db.execute(select(Ball).where(Ball.match_id == match_id, Ball.seq == seq))).scalar_one_or_none()
    if not ball:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ball not found.")
    ball.tracking_json, ball.detail_level = payload.model_dump_json(), "tracked"
    await db.commit()
    engine._cache.pop(match_id, None)
    _snapshots.pop(match_id, None)
    out = serialize_ball(ball)
    await hub.broadcast(match_id, {"type": "ball_updated", "match_id": match_id, "ball": out})
    return out
