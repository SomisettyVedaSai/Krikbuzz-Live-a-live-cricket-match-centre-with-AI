"""One line per ball, built only from what the ball record says.

Three layers, cheapest first, and the live feed waits for none of them:
  1. instant   a factual line written the moment the ball is scored
  2. phrase book   lines an LLM wrote once as templates with blanks ({batter}, {bowler}); the blanks are
                   filled from the ball, so a line cannot contain an invented name or number
  3. over batch   while people are watching and quota remains, one LLM call writes a bespoke line for each
                   ball of the last over; every line is checked against its own ball before it is shown
"""

import json
import logging
import re
from typing import Any, Dict, List, Optional

from . import store
from .grounding import names_supported, numbers_in, words_not_supported
from .llm_router import extract_json, llm_router
from .shots import SHOTS

logger = logging.getLogger(__name__)

CATEGORIES = ("dot", "single", "runs", "four", "six", "caught", "bowled", "lbw", "runout", "stumped", "wide", "noball", "bye", "legbye")

_INSTANT: Dict[str, List[str]] = {
    "dot": ["No run. {bowler} to {batter}, {shot}.", "{batter} can't get {bowler} away: {shot}.", "Dot ball from {bowler}."],
    "single": ["{batter} takes a single off {bowler} with the {shot}.", "One more to {batter}, {shot}."],
    "runs": ["{batter} comes back for {runs}, {shot}.", "{runs} to {batter} with the {shot}."],
    "four": ["Four! {batter} beats the field with the {shot}.", "{batter} finds the rope off {bowler}: {shot}, four."],
    "six": ["Six! {batter} sends {bowler} over the rope with the {shot}.", "That's gone all the way. {batter}, {shot}, six."],
    "caught": ["Out! {out} is caught by {fielder} off {bowler}.", "{bowler} strikes: {out} goes for the {shot} and {fielder} takes the catch."],
    "bowled": ["Bowled! {bowler} gets through {out}.", "{out} misses and {bowler} hits the stumps."],
    "lbw": ["LBW! {out} is trapped in front by {bowler}.", "{bowler} appeals, and {out} is given out leg before."],
    "runout": ["Run out! {out} is short of the crease, {fielder} in on it.", "{out} is run out by {fielder}."],
    "stumped": ["Stumped! {fielder} whips off the bails and {out} is gone.", "{out} is out of the crease to {bowler}, and {fielder} stumps him."],
    "wide": ["Wide from {bowler}.", "{bowler} strays, wide called."],
    "noball": ["No-ball from {bowler}, and the next one is a free hit.", "{bowler} oversteps: no-ball."],
    "bye": ["Byes added, no bat on it from {batter}.", "It beats everyone, and they run byes."],
    "legbye": ["Leg byes, off {batter}'s pads.", "Off the body of {batter} and they run leg byes."],
}
# Used when the source gave no shot. A line must not mention one it never saw.
_NO_SHOT = {
    "dot": ["No run, {bowler} to {batter}.", "Dot ball. {bowler} keeps {batter} quiet."],
    "single": ["{batter} takes a single off {bowler}.", "One run to {batter}."],
    "runs": ["{runs} runs to {batter} off {bowler}.", "{batter} picks up {runs}."],
    "four": ["Four! {batter} finds the boundary off {bowler}.", "{batter} hits {bowler} for four."],
    "six": ["Six! {batter} clears the rope off {bowler}.", "{batter} goes big: six off {bowler}."],
    "caught": ["Out! {out} c {fielder} b {bowler}.", "{bowler} has {out}, caught by {fielder}."],
}


def category(b: Dict[str, Any]) -> str:
    if b["is_wicket"]:
        return b["wicket_type"] if b["wicket_type"] in CATEGORIES else "bowled"
    if b["extra_type"] in ("wide", "noball", "bye", "legbye"):
        return b["extra_type"]
    return {0: "dot", 1: "single", 4: "four", 6: "six"}.get(b["runs_bat"], "runs")


def _fill(template: str, b: Dict[str, Any]) -> str:
    shot = b.get("shot_type")
    line = template.format(
        batter=b["batsman"], bowler=b["bowler"], out=b.get("dismissed_player") or b["batsman"], fielder=b.get("fielder") or "the field",
        runs=b["total_runs"], shot=SHOTS[shot].label if shot in SHOTS else shot or "",
    )
    return line[0].upper() + line[1:]


def _usable(template: str, b: Dict[str, Any]) -> bool:
    return not (("{shot}" in template and not b.get("shot_type")) or ("{fielder}" in template and not b.get("fielder")))


def instant_line(b: Dict[str, Any]) -> str:
    """Factual, immediate, and different often enough not to grate. Same ball, same line."""
    cat = category(b)
    if b["is_wicket"] and b["wicket_type"] not in CATEGORIES:
        return f"Out! {b['dismissed_player']}, {b['wicket_type']}."
    options = [t for t in _INSTANT[cat] if _usable(t, b)] or _NO_SHOT.get(cat) or [f"{b['bowler']} to {b['batsman']}."]
    if not b.get("shot_type") and cat in _NO_SHOT:
        options = [t for t in _NO_SHOT[cat] if _usable(t, b)] or [f"Out! {b.get('dismissed_player')}, bowled by {b['bowler']}."]
    line = _fill(options[b["seq"] % len(options)], b)
    if cat == "noball" and b["runs_bat"]:
        line += f" {b['batsman']} still makes {b['runs_bat']} off it."
    if cat in ("wide", "bye", "legbye") and b["extras"] > 1:
        line += f" {b['extras']} runs."
    return line


class PhraseBook:
    """AI-written templates, checked once, reused for free. Kept in the database across restarts."""

    KEY = "phrasebook_v1"
    ALLOWED = {"batter", "bowler", "out", "fielder", "shot", "runs"}

    def __init__(self) -> None:
        self.lines: Dict[str, List[str]] = {}
        self.provider = ""
        self._tried = False

    @classmethod
    def valid(cls, line: Any, cat: str) -> bool:
        if not isinstance(line, str) or not 12 <= len(line) <= 130 or re.search(r"\d", line):
            return False
        blanks = set(re.findall(r"\{(\w*)\}", line))
        if not blanks & {"batter", "bowler", "out"} or blanks - cls.ALLOWED or line.count("{") != line.count("}"):
            return False
        if "{fielder}" in line and cat not in ("caught", "runout", "stumped"):
            return False
        return not words_not_supported(re.sub(r"\{\w+\}", "", line), cat)

    async def load(self) -> None:
        saved = await store.get_json(self.KEY)
        if saved:
            self.lines, self.provider = saved["lines"], saved["provider"]

    async def ensure(self) -> None:
        if self.lines or self._tried or not llm_router.can_spend("phrasebook"):
            return
        self._tried = True
        res = await llm_router.generate(
            "You write short live cricket commentary templates. Output JSON only: an object whose keys are the given categories and whose values are "
            "arrays of 8 different templates, each under 90 characters. Use only these blanks: {batter} {bowler} {out} (dismissed batter) {fielder} {shot} {runs}. "
            "Never write numbers, speeds, field positions, directions, ball lengths, crowd, weather, records or player history, because the data does not contain them. "
            "Half the templates in each batting category must not use {shot}. Use {fielder} only for caught, runout and stumped.",
            "CATEGORIES: " + json.dumps(CATEGORIES), purpose="phrasebook", max_tokens=3200, temperature=0.8, json_mode=True, timeout_sec=45,
        )
        data = extract_json(res[0]) if res else None
        if isinstance(data, dict):
            lines = {c: [x for x in data.get(c, []) if self.valid(x, c)] for c in CATEGORIES}
            if sum(map(len, lines.values())) >= 20:
                self.lines, self.provider = {c: v for c, v in lines.items() if v}, res[1]
                await store.put_json(self.KEY, {"lines": self.lines, "provider": self.provider})

    def line(self, b: Dict[str, Any]) -> Optional[str]:
        options = [t for t in self.lines.get(category(b), []) if _usable(t, b)]
        return _fill(options[b["seq"] % len(options)], b) if options else None


FACT_KEYS = ("batsman", "bowler", "runs_bat", "extras", "extra_type", "total_runs", "is_wicket", "wicket_type", "dismissed_player", "fielder",
             "ball_speed_kph", "shot_type", "shot_region", "is_free_hit")


def ball_facts(b: Dict[str, Any]) -> Dict[str, Any]:
    facts = {k: b[k] for k in FACT_KEYS if b.get(k) not in (None, False, "")}
    facts["score_after"] = f"{b['score_runs']}/{b['score_wickets']}"
    return facts


def line_is_grounded(line: str, b: Dict[str, Any]) -> bool:
    """Every number, player and event in the line has to be in that ball's own record."""
    if not isinstance(line, str) or not 8 <= len(line) <= 200:
        return False
    allowed = numbers_in(json.dumps(ball_facts(b))) | {1.0} | ({6.0} if b["runs_bat"] == 6 else set()) | ({4.0} if b["runs_bat"] == 4 else set())
    if not numbers_in(line) <= allowed or not names_supported(line, json.dumps(ball_facts(b), ensure_ascii=False)):
        return False
    return not words_not_supported(line, category(b), b)


async def write_over(balls: List[Dict[str, Any]]) -> Optional[Dict[int, Any]]:
    """One call, one line per ball. Returns {seq: (line, provider)} for lines that pass the check."""
    if not balls:
        return None
    rows = [{"id": b["seq"], **ball_facts(b)} for b in balls]
    res = await llm_router.generate(
        "You are a live cricket commentator. For each ball write one lively sentence of at most 20 words using ONLY that ball's fields. "
        "Do not mention anything the fields do not state: no field positions, ball length, direction, crowd, weather, records or player history, and no other numbers. "
        'Reply as JSON: {"lines": [{"id": <id>, "text": "..."}]}',
        "BALLS: " + json.dumps(rows, ensure_ascii=False), purpose="commentary", max_tokens=90 * len(rows), temperature=0.6, json_mode=True, timeout_sec=12,
    )
    data = extract_json(res[0]) if res else None
    items = data.get("lines") if isinstance(data, dict) else data
    if not isinstance(items, list):
        return None
    by_seq, out = {b["seq"]: b for b in balls}, {}
    for item in items:
        if isinstance(item, dict) and item.get("id") in by_seq and line_is_grounded(item.get("text"), by_seq[item["id"]]):
            out[item["id"]] = (" ".join(item["text"].split()), res[1])
    return out


phrase_book = PhraseBook()
