"""Scores from real matches elsewhere, and the door into following one ball by ball.

Order: CricketData.org (free key), Sportmonks (free key), ESPNcricinfo's public RSS feed (no key, scores only).
"""

import asyncio
import html
import logging
import re
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException

from ..auth import require_admin
from ..config import get_settings
from ..models import User
from ..providers.base import LiveMatch
from ..providers.live import follower
from ..schemas import FollowRequest

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/world", tags=["world"])

_lock = asyncio.Lock()
_cache: Dict[str, Any] = {
    "fetched_at": 0.0,
    "payload": None,
}


def _short_name(team: str) -> str:
    clean = re.sub(r"\s+(Women|Men|Under-19|U19|XI|A)$", "", team.strip(), flags=re.IGNORECASE)
    parts = [p for p in clean.split() if p]
    if len(parts) == 1:
        return parts[0][:3].upper()
    return "".join(p[0] for p in parts[:3]).upper()


def _team_color(name: str) -> str:
    palette = ["#2563eb", "#008465", "#dc2626", "#d97706", "#7c3aed", "#0284c7", "#059669", "#db2777"]
    total = sum(ord(ch) for ch in name)
    return palette[total % len(palette)]


def _normalize_cricketdata(raw_items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    matches: List[Dict[str, Any]] = []
    for item in raw_items[:36]:
        teams = item.get("teams") or []
        team_info = item.get("teamInfo") or []
        scores = item.get("score") or []
        t1_name = teams[0] if len(teams) > 0 else "Team A"
        t2_name = teams[1] if len(teams) > 1 else "Team B"

        info_map = {ti.get("name", ""): ti for ti in team_info if isinstance(ti, dict)}
        t1_info = info_map.get(t1_name, {})
        t2_info = info_map.get(t2_name, {})

        def _score_for(tname: str) -> str:
            parts = []
            for sc in scores:
                inning = str(sc.get("inning") or "")
                if tname.lower() in inning.lower():
                    r = sc.get("r", 0)
                    w = sc.get("w", 0)
                    o = sc.get("o", 0)
                    parts.append(f"{r}/{w} ({o})")
            return " & ".join(parts) if parts else ""

        m_type = str(item.get("matchType") or "match").upper()
        if m_type not in ("T20", "ODI", "TEST", "T10"):
            m_type = "T20" if "t20" in str(item.get("name", "")).lower() else m_type[:6]

        ended = bool(item.get("matchEnded", False))
        started = bool(item.get("matchStarted", False))
        status_text = str(item.get("status") or ("Live" if started and not ended else "Scheduled"))

        matches.append(
            {
                "id": str(item.get("id") or f"cd-{len(matches)}"),
                "name": str(item.get("name") or f"{t1_name} vs {t2_name}"),
                "series": str(item.get("series_id") or m_type),
                "match_type": m_type,
                "status": status_text,
                "venue": str(item.get("venue") or "International Venue"),
                "date": str(item.get("date") or ""),
                "is_live": started and not ended,
                "is_completed": ended,
                "is_upcoming": not started,
                "team_a": {
                    "name": t1_name,
                    "short": str(t1_info.get("shortname") or _short_name(t1_name)).upper(),
                    "img": t1_info.get("img"),
                    "color": _team_color(t1_name),
                    "score": _score_for(t1_name),
                },
                "team_b": {
                    "name": t2_name,
                    "short": str(t2_info.get("shortname") or _short_name(t2_name)).upper(),
                    "img": t2_info.get("img"),
                    "color": _team_color(t2_name),
                    "score": _score_for(t2_name),
                },
                "link": None,
                "source": "cricketdata",
            }
        )
    # Show live matches first, then upcoming, then completed
    matches.sort(key=lambda m: (0 if m["is_live"] else 1 if m["is_upcoming"] else 2))
    return matches


def _parse_rss_team_score(side: str) -> Dict[str, Any]:
    """Splits e.g. 'Australia 81/3', 'Brisbane Heat 142/6 *', or 'Melbourne Stars 41' cleanly."""
    s = html.unescape(side).strip()
    m = re.match(r"^(.*?)\s+(\d+(?:/\d+)?(?:\s*\([^)]+\))?(?:\s*&.*)?)\s*(\*)?$", s)
    if m and not re.match(r"^(Under-19|U19|XI)$", m.group(2), re.IGNORECASE):
        name = m.group(1).strip()
        score = m.group(2).strip()
        has_star = bool(m.group(3)) or name.endswith("*")
    else:
        has_star = s.endswith("*")
        name = s.rstrip("*").strip()
        score = ""
    name = name.rstrip("*").strip()
    return {
        "name": name or "Team",
        "short": _short_name(name or "TM"),
        "img": None,
        "color": _team_color(name or "Team"),
        "score": (score + " *" if has_star and score and not score.endswith("*") else score),
    }


def _normalize_cricinfo_rss(xml_text: str) -> List[Dict[str, Any]]:
    root = ET.fromstring(xml_text)
    channel = root.find("channel")
    if channel is None:
        return []
    out: List[Dict[str, Any]] = []
    for idx, item in enumerate(channel.findall("item")[:32]):
        title = html.unescape((item.findtext("title") or "").strip())
        desc = html.unescape((item.findtext("description") or "").strip())
        link = (item.findtext("link") or "").strip() or None
        guid = (item.findtext("guid") or f"rss-{idx}").strip()
        pub_date = (item.findtext("pubDate") or "").strip()

        if " v " in title:
            parts = title.split(" v ", 1)
            ta = _parse_rss_team_score(parts[0])
            tb = _parse_rss_team_score(parts[1])
        else:
            ta = _parse_rss_team_score(title)
            tb = {"name": "TBD", "short": "TBD", "img": None, "color": "#64748b", "score": ""}

        has_score = bool(ta["score"] or tb["score"])
        is_completed = any(k in desc.lower() for k in ("won by", "match tied", "no result", "abandoned", "drawn"))
        is_live = has_score and not is_completed

        # The feed gives teams and scores only. Format, venue and series stay blank instead of being guessed.
        status_text = desc if desc and desc != title else ("In progress" if is_live else "Not started")
        out.append(
            {
                "id": guid,
                "name": f"{ta['name']} v {tb['name']}" if tb["name"] != "TBD" else title,
                "series": "",
                "match_type": "",
                "status": status_text,
                "venue": "",
                "date": pub_date[:16] if pub_date else "",
                "is_live": is_live,
                "is_completed": is_completed,
                "is_upcoming": not is_live and not is_completed,
                "team_a": ta,
                "team_b": tb,
                "link": link,
                "source": "espncricinfo-rss",
                "follow": None,
            }
        )
    out.sort(key=lambda m: (0 if m["is_live"] else 1 if m["is_upcoming"] else 2))
    return out


async def _fetch_live_world_data() -> Dict[str, Any]:
    """Real scores from the best source available. With no source, an honest empty list: never sample matches."""
    errors: List[str] = []
    now = lambda: datetime.now(timezone.utc).isoformat()
    configured = {p.key: p for p in follower.configured()}

    if "cricketdata" in configured:
        try:
            raw = await configured["cricketdata"].raw_matches()
            matches = _normalize_cricketdata(raw)
            for row, m in zip(matches, (configured["cricketdata"].to_live(next(r for r in raw if str(r.get("id")) == x["id"])) for x in matches)):
                row["follow"] = {"provider": "cricketdata", "provider_match_id": m.provider_id} if m.is_live and m.ball_by_ball and m.overs else None
            return {"source": "cricketdata", "source_label": "CricketData.org", "notice": None, "matches": matches, "errors": errors, "fetched_at_iso": now()}
        except Exception as exc:
            logger.warning("CricketData list failed: %s", type(exc).__name__)  # str(exc) would print the key
            errors.append("CricketData.org did not answer")

    if "sportmonks" in configured:
        try:
            rows = []
            for m in await configured["sportmonks"].live_matches():
                rows.append(_from_live(m))
            return {"source": "sportmonks", "source_label": "Sportmonks", "notice": None, "matches": rows, "errors": errors, "fetched_at_iso": now()}
        except Exception as exc:
            logger.warning("Sportmonks list failed: %s", type(exc).__name__)
            errors.append("Sportmonks did not answer")

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(8.0, connect=4.0), follow_redirects=True) as client:
            resp = await client.get("https://static.cricinfo.com/rss/livescores.xml", headers={"User-Agent": "KrikbuzzLive/2.0 (student project)"})
            resp.raise_for_status()
        return {
            "source": "espncricinfo-rss", "source_label": "ESPNcricinfo RSS", "matches": _normalize_cricinfo_rss(resp.text), "errors": errors, "fetched_at_iso": now(),
            "notice": None if configured else "Scores only. Add a free cricket data key to follow a live match ball by ball in 3D.",
        }
    except Exception as exc:
        logger.warning("Score feed failed: %s", type(exc).__name__)
        errors.append("The public score feed did not answer")
    return {"source": "none", "source_label": "No feed available", "matches": [], "errors": errors, "fetched_at_iso": now(),
            "notice": "Live scores from other grounds can't be reached right now. The demo and real-match replays still work."}


def _from_live(m: LiveMatch) -> Dict[str, Any]:
    runs = {str(r.get("team_id")): f"{r.get('score')}/{r.get('wickets')} ({r.get('overs')})" for r in (m.raw.get("runs") or []) if isinstance(r, dict)}
    ids = (str(m.raw.get("localteam_id")), str(m.raw.get("visitorteam_id")))
    side = lambda i: {"name": m.teams[i], "short": m.shorts[i], "img": None, "color": _team_color(m.teams[i]), "score": runs.get(ids[i], "")}
    return {
        "id": m.provider_id, "name": m.name, "series": m.name, "match_type": m.format, "status": m.status, "venue": m.venue, "date": "", "is_live": m.is_live,
        "is_completed": m.status == "Finished", "is_upcoming": not m.is_live and m.status != "Finished", "team_a": side(0), "team_b": side(1), "link": None, "source": "sportmonks",
        "follow": {"provider": "sportmonks", "provider_match_id": m.provider_id} if m.is_live and m.overs else None,
    }


async def _current(max_age: float) -> Dict[str, Any]:
    async with _lock:  # a crowd arriving at an empty cache makes one request, not thousands
        now = time.time()
        if _cache["payload"] is None or now - _cache["fetched_at"] >= max_age:
            _cache.update(payload=await _fetch_live_world_data(), fetched_at=now)
        age = int(time.time() - _cache["fetched_at"])
    ttl = _ttl()
    return {**_cache["payload"], "api_key_configured": bool(follower.configured()), "is_fallback": _cache["payload"]["source"] == "none",
            "cached": age > 0, "cache_age_sec": age, "next_refresh_sec": max(0, ttl - age)}


def _ttl() -> int:
    """Keyed providers have small daily quotas. The public feed asks readers to wait two minutes."""
    source = (_cache["payload"] or {}).get("source")
    return max(120, get_settings().world_cache_ttl_seconds) if source == "cricketdata" else 120


@router.get("/live")
async def get_world_live_scores():
    return await _current(_ttl())


@router.post("/refresh")
async def refresh_world_live_scores():
    return await _current(60)


@router.get("/status")
async def get_world_status():
    return {
        "providers": [{"key": p.key, "label": p.label, "configured": p.configured(), "poll_seconds": follower.poll_seconds(p), "detail_level": p.capabilities.detail_level} for p in follower.providers],
        "following": follower.state, "free_keys": {"cricketdata": "https://cricketdata.org/signup.aspx", "sportmonks": "https://www.sportmonks.com/cricket-api/"},
    }


@router.post("/follow")
async def follow_match(payload: FollowRequest, _admin: User = Depends(require_admin)):
    """Opens a live room for a real match. Admin only, because it spends the day's free quota."""
    try:
        return {"match_id": await follower.follow_by_id(payload.provider, payload.provider_match_id)}
    except ValueError as exc:
        raise HTTPException(409, str(exc))
    except Exception as exc:
        logger.warning("Follow failed: %s", type(exc).__name__)
        raise HTTPException(502, "The cricket data provider did not answer. Try again in a minute.")
