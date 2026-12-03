"""The chat event parsers must reproduce the original frontend exactly.

`golden/chat_events_cases.json` was captured by running the ORIGINAL TypeScript
(`sanitizeReply` from src/services/chatIntent.ts, then `parseAdjustCard` and
`parseSuggestedDirections` from src/services/ai.ts, at commit b64562e) under vitest.
Each case holds the raw reply text, the user's message (`sourceText`) and both outputs;
direction ids came from a counter (`d1`, `d2`, …), so the Python side uses the same.
JSON numbers are loaded as doubles on both sides, as in JavaScript.
"""

from __future__ import annotations

import itertools
import json
from pathlib import Path

import pytest

from app.ai.chat_events import parse_adjust_card, parse_chat_events, parse_suggested_directions, sanitize_reply

CASES = json.loads(
    (Path(__file__).resolve().parent / "golden" / "chat_events_cases.json").read_text(encoding="utf-8"),
    parse_int=float,
)


def _counter():
    n = itertools.count(1)
    return lambda: f"d{next(n)}"


def test_enough_cases():
    assert len(CASES) >= 20
    assert sum(c["adjust"] is None for c in CASES) >= 5
    assert sum(len(c["directions"]) >= 3 for c in CASES) >= 2


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_matches_original_frontend(case):
    text, src = case["text"], case.get("sourceText")
    clean = sanitize_reply(text)
    assert parse_adjust_card(clean, src) == case["adjust"]
    assert parse_suggested_directions(clean, _counter()) == case["directions"]
    events = parse_chat_events(text, src, _counter())
    if case["adjust"] is None and not case["directions"]:
        assert events is None
    else:
        assert events == {"adjust": case["adjust"], "directions": case["directions"]}


def test_utf16_semantics_are_exercised():
    """The emoji cases only prove something if a naive code-point port would differ."""
    case = next(c for c in CASES if c["name"] == "emoji_utf16_lengths")
    assert "visualTheme" not in case["adjust"]["plan"]  # 13 emoji = 26 UTF-16 units > 24
    assert case["adjust"]["plan"]["scheduleAdd"][0]["name"].endswith("\ud83c")  # the slice split a pair
    assert [d["name"] for d in case["directions"]] == ["🎉草地派对🎉"]


def test_default_direction_ids_are_short_and_unique():
    ds = parse_suggested_directions("建议方向：甲方案|温馨|说明\n建议方向：乙方案|活力|说明")
    assert len({d["id"] for d in ds}) == 2
    assert all(len(d["id"]) == 8 for d in ds)
