"""Plain-language cricket rules, tied to what just happened when a ball is given."""

import re
from typing import Any, Dict, List, Optional, Tuple

GLOSSARY: Dict[str, Dict[str, str]] = {
    "free hit": {"title": "Free hit", "text": "The ball after a no-ball in limited-overs cricket. The batter can only be out run out (or for obstruction or hitting the ball twice), so it is a licence to swing."},
    "no-ball": {"title": "No-ball", "text": "An illegal delivery, most often because the bowler's front foot landed fully over the popping crease. It costs one run, has to be bowled again, and the next ball is a free hit."},
    "wide": {"title": "Wide", "text": "A ball too far from the batter to be hit with a normal cricket shot. It costs one run and has to be bowled again."},
    "bye": {"title": "Bye", "text": "Runs taken when the ball misses the bat and the body. They go to the team, not the batter, and do not count against the bowler."},
    "leg bye": {"title": "Leg bye", "text": "Runs taken off the batter's body while playing a shot or avoiding injury. They go to the team, not the batter, and do not count against the bowler."},
    "lbw": {"title": "Leg before wicket", "text": "The batter is out if the ball would have hit the stumps but hit the body first. It must not pitch outside leg stump, and must hit in line with the stumps unless no shot was offered."},
    "run out": {"title": "Run out", "text": "A fielder breaks the wicket with the ball while the batter is short of the crease. The bowler gets no credit for it."},
    "stumped": {"title": "Stumped", "text": "The wicketkeeper breaks the wicket while the batter is out of the crease and not attempting a run."},
    "bowled": {"title": "Bowled", "text": "The ball hits the stumps and dislodges a bail, whether or not it touched the bat or body first."},
    "caught": {"title": "Caught", "text": "A fielder holds the ball after it comes off the bat or glove and before it touches the ground."},
    "powerplay": {"title": "Powerplay", "text": "The opening overs with fielding limits: only two fielders may stand outside the inner circle. In a T20 it lasts six overs. Afterwards five may go out."},
    "required run rate": {"title": "Required run rate", "text": "How many runs an over the chasing side still needs: runs needed divided by overs left. If it climbs above the rate they are scoring at, the chase is slipping."},
    "run rate": {"title": "Run rate", "text": "Average runs scored per over so far. Only legal balls count toward the overs."},
    "strike rate": {"title": "Strike rate", "text": "Runs a batter makes per 100 balls. 150 means three runs every two balls."},
    "economy": {"title": "Economy rate", "text": "Runs a bowler gives away per over. Byes and leg byes are not counted."},
    "maiden": {"title": "Maiden over", "text": "A completed over in which the bowler concedes no runs."},
    "over": {"title": "Over", "text": "Six legal balls by one bowler from one end. Wides and no-balls are bowled again."},
    "partnership": {"title": "Partnership", "text": "Runs added by the two batters together before one of them is out."},
    "super over": {"title": "Super over", "text": "One extra over per side to settle a tied match."},
    "death overs": {"title": "Death overs", "text": "The last few overs of an innings, when batters take the most risks and bowlers aim for yorkers and slower balls."},
    "dot ball": {"title": "Dot ball", "text": "A ball from which no run is scored."},
}
_ALIASES = [
    (r"free\s*hit", "free hit"), (r"no[\s-]*ball", "no-ball"), (r"leg\s*bye", "leg bye"), (r"\bbyes?\b", "bye"), (r"\bwide", "wide"), (r"\blbw\b|leg before", "lbw"),
    (r"run\s*out", "run out"), (r"stump(?:ed|ing)", "stumped"), (r"power\s*play", "powerplay"), (r"required\s*(?:run\s*)?rate|\brrr\b", "required run rate"),
    (r"strike\s*rate", "strike rate"), (r"econom", "economy"), (r"maiden", "maiden"), (r"super\s*over", "super over"), (r"death\s*overs?", "death overs"),
    (r"dot\s*balls?", "dot ball"), (r"partnership", "partnership"), (r"run\s*rate|\bcrr\b", "run rate"), (r"\bbowled\b", "bowled"), (r"\bcaught\b", "caught"), (r"\bovers?\b", "over"),
]


def find_term(question: str) -> Optional[str]:
    q = question.lower()
    return next((term for pattern, term in _ALIASES if re.search(pattern, q)), None)


def explain_ball(b: Dict[str, Any], mode: str) -> Dict[str, Any]:
    """What happened on this ball, why the umpire's call was what it was, and what the record does not say."""
    lines: List[str] = []
    terms: List[str] = []
    unknown: List[str] = []
    over, bat, bowl = b["display_over"], b["batsman"], b["bowler"]
    if b["is_free_hit"]:
        lines.append(f"Ball {over} was a free hit, because the ball before it was a no-ball.")
        terms.append("free hit")
    if b["extra_type"] == "noball":
        lines.append(f"{bowl}'s ball was called a no-ball. {b['batting_team']} got {b['total_runs']} in all, the ball is bowled again and the next one is a free hit.")
        terms += ["no-ball", "free hit"]
        unknown.append("The record does not say why it was a no-ball. A front-foot overstep is the usual reason.")
    elif b["extra_type"] == "wide":
        lines.append(f"{bowl}'s ball was called wide. It added {b['total_runs']} and does not count as one of the six.")
        terms.append("wide")
    elif b["extra_type"] in ("bye", "legbye"):
        name = "byes" if b["extra_type"] == "bye" else "leg byes"
        lines.append(f"{b['extras']} came as {name}. They count for {b['batting_team']} but not for {bat}, and not against {bowl}.")
        terms.append("bye" if b["extra_type"] == "bye" else "leg bye")
    if b["is_wicket"]:
        out, kind, f = b["dismissed_player"], b["wicket_type"], b["fielder"]
        text = {
            "caught": f"{out} was out because {f or 'a fielder'} held the ball before it touched the ground.",
            "bowled": f"{out} was out because {bowl}'s ball hit the stumps.",
            "lbw": f"{out} was out leg before: the umpire judged {bowl}'s ball would have hit the stumps.",
            "runout": f"{out} was short of the crease when the wicket was broken{f' by {f}' if f else ''}. {bowl} gets no wicket for it.",
            "stumped": f"{out} was out of the crease and {f or 'the keeper'} broke the wicket.",
        }.get(kind, f"{out} was out, {kind}.")
        lines.append(text)
        if kind in ("caught", "bowled", "lbw", "stumped"):
            terms.append(kind)
        if kind == "runout":
            terms.append("run out")
    elif not b["extra_type"]:
        r = b["runs_bat"]
        lines.append({0: f"{bat} did not score off {bowl}.", 4: f"{bat} hit it over the rope along the ground, so it counts four.", 6: f"{bat} cleared the rope without a bounce, so it counts six."}
                     .get(r, f"{bat} and {b['non_striker']} ran {r}."))
        if r == 0:
            terms.append("dot ball")
        if r % 2 and r not in (4, 6):
            lines.append("They crossed an odd number of times, so the other batter is now on strike.")
    if b["is_legal"] and b["ball_in_over"] == 6:
        lines.append("That was the sixth legal ball, so the over is complete and the bowling switches ends.")
    if b["shot_angle"] is None and b["runs_bat"]:
        unknown.append("The source does not record where the ball went, so the 3D direction is an estimate.")
    return {"seq": b["seq"], "summary": lines, "terms": [{"term": t, **GLOSSARY[t]} for t in dict.fromkeys(terms)], "not_recorded": unknown, "simulated": mode == "simulated"}
