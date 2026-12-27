"""Rules-only moderation: abuse is blocked, cricket talk is not. No LLM key is needed."""

import pytest

from app.moderation import rule_check

BLOCK = [
    "You are a fucking idiot go die", "f u c k you", "sh1t player", "you are such a loser", "kill yourself", "I will find you",
    "ch*tiya", "chuuutiya umpire", "kill the umpire", "shut up you clown", "stupid fans", "he is garbage", "madarch0d", "ban all muslims",
    "aaaaaaaaaaaaaaaaaa", "go to hell",
]
ALLOW = [
    "What a massive six by Rohit!! Go Mumbai!", "He'll kill the chase from here", "What a killer yorker", "That was a dumb shot", "Bumrah is unreal",
    "Shame we lost, bad batting", "Pakistan zindabad", "Beat them by 50!", "Dhoni finishes off in style", "class shot", "you guys are the best fans",
    "This over is trash for us", "Hitman!!!! 6 6 6", "Umpire got that one wrong", "जीतेगा भाई जीतेगा", "Prickly pitch today",
]


@pytest.mark.parametrize("text", BLOCK)
def test_blocks_abuse(text):
    assert rule_check(text)


@pytest.mark.parametrize("text", ALLOW)
def test_allows_cricket_talk(text):
    assert rule_check(text) == ""
