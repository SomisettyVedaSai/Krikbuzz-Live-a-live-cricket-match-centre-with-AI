from fastapi import APIRouter, HTTPException, status

from ..players import profile

router = APIRouter(prefix="/api/players", tags=["players"])


@router.get("/{name}")
async def get_player(name: str):
    """Facts and open-data T20I statistics for a real player. Simulated players have no career record."""
    p = profile(name)
    if not p:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No verified profile for this player.")
    return p
