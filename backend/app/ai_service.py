"""Entry points for the AI features. The work lives in small modules:

commentary.py  one line per ball (M6a)      analyst.py     Ask the Match (M6b)
moderation.py  chat safety (M5)             grounding.py   the checks that reject invented facts
This file keeps the innings summary (G2) and the names other modules import.
"""

import json
from typing import Any, Dict

from .commentary import instant_line as instant_commentary_line
from .engine import plural
from .grounding import numbers_in, verify_answer
from .llm_router import extract_json, llm_router
from .moderation import moderate_chat_message


def verify_numbers_against_facts(answer: str, facts: Dict[str, Any]) -> bool:
    return verify_answer(answer, facts)


async def generate_innings_summary(match_title: str, innings: int, s: Dict[str, Any]) -> Dict[str, Any]:
    """A headline and exactly three highlights. An LLM may rewrite them; it may not add to them."""
    team = s.get("batting_team") or f"Innings {innings}"
    score_line = f"{s['runs']}/{s['wickets']} ({s['overs']} ov)"
    bat = next((p for p in s["top_scorers"] if p["balls"]), None)
    bowl = s["bowling_card"][0] if s["bowling_card"] else None
    over = max(s["over_summary"], key=lambda o: o["runs"], default=None)

    first = (f"{bat['name']} led the way with {bat['runs']} off {bat['balls']}: {plural(bat['fours'], 'four')}, {bat['sixes']} {'six' if bat['sixes'] == 1 else 'sixes'}."
             if bat else f"{team} scored at {s['run_rate']} an over.")
    second = (f"{bowl['name']} was the pick of the bowlers with {bowl['wickets']}/{bowl['runs']} from {bowl['overs']} overs."
              if bowl else f"{plural(s['extras'], 'extra')} went on the board.")
    third = (f"Over {over['over']} was the biggest, {plural(over['runs'], 'run')} off {over['bowler']}."
             if over else f"There were {plural(s['fours'], 'four')} and {s['sixes']} sixes.")
    out = {
        "headline": s.get("result_text") or f"{team} set a target of {s['runs'] + 1}", "highlights": [first, second, third],
        "top_performer": f"{bat['name']} {bat['runs']} ({bat['balls']})" if bat else "", "score_line": score_line, "batting_team": team, "provider": "match-data",
    }
    if llm_router.can_spend("summary"):
        facts = {"match": match_title, "headline": out["headline"], "highlights": out["highlights"]}
        res = await llm_router.generate(
            "Rewrite this cricket innings summary so it is lively and clear. Keep every name and number exactly as given and add no new facts. "
            'Reply as JSON: {"headline": "...", "highlights": ["...", "...", "..."]} with exactly 3 highlights, one for each given highlight, in the same order.',
            json.dumps(facts, ensure_ascii=False), purpose="summary", max_tokens=320, temperature=0.4, json_mode=True, timeout_sec=10,
        )
        data = extract_json(res[0]) if res else None
        if isinstance(data, dict):
            lines, head = data.get("highlights"), data.get("headline")
            ok = (isinstance(head, str) and isinstance(lines, list) and len(lines) == 3 and all(isinstance(x, str) and x.strip() for x in lines)
                  and numbers_in(head) <= numbers_in(out["headline"])
                  and all(numbers_in(new) == numbers_in(old) for new, old in zip(lines, out["highlights"])))
            if ok:
                out.update(headline=head.strip(), highlights=[x.strip() for x in lines], provider=res[1])
    return out


__all__ = ["generate_innings_summary", "instant_commentary_line", "moderate_chat_message", "verify_numbers_against_facts"]
