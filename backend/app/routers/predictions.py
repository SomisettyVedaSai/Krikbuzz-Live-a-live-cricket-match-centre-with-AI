from collections import Counter
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth import get_current_user, get_current_user_optional
from ..database import get_db
from ..engine import engine
from ..models import LeaderboardScore, Match, Prediction, User
from ..schemas import PredictionRequest

router = APIRouter(prefix="/api/matches", tags=["predictions"])


@router.post("/{match_id}/predictions", status_code=status.HTTP_201_CREATED)
async def submit_prediction(
    match_id: str,
    payload: PredictionRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """M4: pick a runs bucket before the over begins. One pick per fan per over.

    The check and the insert run under the match lock that the scorer also takes, so a pick can never
    land after the first ball of its over, not even by a millisecond or from another server.
    """
    async with engine.lock(match_id):
        match = await engine.lock_match(db, match_id, share=True)
        if not match:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Match not found.")
        if payload.over > match.overs_per_innings:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"This match has {match.overs_per_innings} overs an innings.")
        if match.status == "completed":
            raise HTTPException(status.HTTP_409_CONFLICT, "This match is over. Picks open again with the next one.")
        closed = payload.innings < match.current_innings or (match.status == "innings_break" and payload.innings == 1)
        if closed:
            raise HTTPException(status.HTTP_409_CONFLICT, f"Innings {payload.innings} is finished.")
        started = await engine.last_started_over(db, match, payload.innings)
        if payload.over <= started:
            raise HTTPException(status.HTTP_409_CONFLICT, f"Over {payload.over} has already started, so picks are locked. Pick over {started + 1} or later.")
        pred = Prediction(match_id=match_id, loop_number=match.loop_number, user_id=user.id, innings=payload.innings, over=payload.over, bucket=payload.bucket)
        db.add(pred)
        try:
            await db.commit()
        except IntegrityError:  # the unique constraint is the referee, not a read-then-write check
            await db.rollback()
            raise HTTPException(status.HTTP_409_CONFLICT, f"You have already picked over {payload.over}.")

    return {
        "id": pred.id,
        "match_id": pred.match_id,
        "loop_number": pred.loop_number,
        "innings": pred.innings,
        "over": pred.over,
        "bucket": pred.bucket,
        "scored": pred.scored,
        "status": "locked_in",
    }


@router.get("/{match_id}/predictions")
async def get_predictions(
    match_id: str,
    user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    """Returns community prediction distribution for next open over + current user's picks."""
    match = (await db.execute(select(Match).where(Match.id == match_id))).scalar_one_or_none()
    if not match:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found.")

    active_inn = 2 if match.status == "innings_break" else match.current_innings
    last_started = await engine.last_started_over(db, match, active_inn)
    next_over = last_started + 1

    # Community distribution for next open over
    dist_rows = list(
        (
            await db.execute(
                select(Prediction.bucket).where(
                    Prediction.match_id == match_id,
                    Prediction.loop_number == match.loop_number,
                    Prediction.innings == active_inn,
                    Prediction.over == next_over,
                )
            )
        )
        .scalars()
        .all()
    )
    counts = Counter(dist_rows)
    total_votes = len(dist_rows)
    distribution = {
        b: {
            "count": counts.get(b, 0),
            "pct": round((counts.get(b, 0) / total_votes) * 100.0) if total_votes > 0 else 0,
        }
        for b in ("0-5", "6-10", "11+")
    }

    my_predictions = []
    if user:
        rows = (
            await db.execute(
                select(Prediction)
                .where(
                    Prediction.match_id == match_id,
                    Prediction.loop_number == match.loop_number,
                    Prediction.user_id == user.id,
                )
                .order_by(Prediction.innings.desc(), Prediction.over.desc())
                .limit(20)
            )
        ).scalars().all()
        my_predictions = [
            {
                "id": p.id,
                "innings": p.innings,
                "over": p.over,
                "bucket": p.bucket,
                "actual_runs": p.actual_runs,
                "actual_bucket": p.actual_bucket,
                "points_awarded": p.points_awarded,
                "scored": p.scored,
                # the innings ended before this over was bowled
                "void": not p.scored and (p.innings < active_inn or match.status == "completed"),
            }
            for p in rows
        ]

    return {
        "match_id": match_id,
        "loop_number": match.loop_number,
        "innings": active_inn,
        "last_started_over": last_started,
        "next_open_over": next_over,
        "overs_per_innings": match.overs_per_innings,
        "total_votes": total_votes,
        "distribution": distribution,
        "my_predictions": my_predictions,
    }


@router.get("/{match_id}/leaderboard")
async def get_leaderboard(match_id: str, db: AsyncSession = Depends(get_db)):
    match = (await db.execute(select(Match).where(Match.id == match_id))).scalar_one_or_none()
    if not match:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found.")

    rows = (
        await db.execute(
            select(LeaderboardScore, User)
            .join(User, LeaderboardScore.user_id == User.id)
            .where(LeaderboardScore.match_id == match_id)
            .order_by(
                LeaderboardScore.points.desc(),
                LeaderboardScore.exact_hits.desc(),
                LeaderboardScore.best_streak.desc(),
                User.name.asc(),
            )
            .limit(50)
        )
    ).all()

    leaderboard = []
    for idx, (lb, u) in enumerate(rows, start=1):
        hits = lb.exact_hits + lb.close_hits
        accuracy = round((hits / lb.total_predictions) * 100.0, 1) if lb.total_predictions > 0 else 0.0
        leaderboard.append(
            {
                "rank": idx,
                "user_id": u.id,
                "name": u.name,
                "is_bot": u.is_bot,
                "points": lb.points,
                "exact_hits": lb.exact_hits,
                "close_hits": lb.close_hits,
                "total_predictions": lb.total_predictions,
                "streak": lb.current_streak,
                "best_streak": lb.best_streak,
                "accuracy": accuracy,
            }
        )
    return {"match_id": match_id, "leaderboard": leaderboard}
