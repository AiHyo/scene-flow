"""The backend scene prompt must reproduce the original frontend byte for byte.

`golden/scene_prompt_cases.json` was captured by running the ORIGINAL TypeScript
`buildScenePrompt` (src/services/sceneGen.ts at commit e8a5893) under vitest. Each case
holds the project snapshot, the options the frontend now sends (`style` already resolved
by `resolveSceneStyle`; density / tags / extra after the frontend's fallbacks) and the
prompt the original produced. Every case has a venue photo: the "no photo" concept-art
branch was unreachable (photo required on both sides) and has been removed.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.ai.scene_prompt import SceneOptions, build_scene_prompt, vision_question

CASES = json.loads((Path(__file__).resolve().parent / "golden" / "scene_prompt_cases.json").read_text(encoding="utf-8"))


def test_enough_cases():
    assert len(CASES) >= 16
    assert {c["options"]["density"] for c in CASES} == {"simple", "medium", "rich"}


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_matches_original_frontend(case):
    assert build_scene_prompt(case["project"], SceneOptions(**case["options"])) == case["prompt"]


def test_vision_question_is_the_original_default():
    assert vision_question() == "请详细描述这张场地照片中的空间结构、墙面门窗、天花地面与可见物件。"


def _prompt(project):
    return build_scene_prompt({"scene": {"beforeUrl": "https://x/a.png"}, **project}, SceneOptions(style="现代温馨"))


def test_js_falsy_values_follow_the_original():
    """Numeric 0 is falsy in JS (`r.headcount?.value`, `m.qty ? ...`, `.filter((m) => m.ready)`);
    `budget.limit != null` keeps 0."""
    p = _prompt(
        {
            "requirements": {"headcount": {"value": 0}},
            "budget": {"limit": 0},
            "materials": [{"name": "灯串", "qty": 0, "ready": True}, {"name": "签到板", "qty": "1", "ready": 0}],
        }
    )
    assert "人数" not in p
    assert "预算范围：0 元以内" in p
    assert "已有可复用物料：灯串（" in p
    assert "签到板" not in p


def test_project_values_are_clipped():
    """The snapshot is only bounded by MAX_PROJECT_BYTES; values copied into the image prompt are clipped,
    so a client cannot paste a replacement prompt of arbitrary length into a project field."""
    long = "画" * 5000
    p = _prompt(
        {
            "requirements": {
                "headcount": {"value": long},
                "region": {"value": long},
                "budget": {"value": long},
                "visualTheme": {"value": long},
                "otherNeeds": long,
                "avoid": long,
            },
            "materials": [{"name": long, "qty": long, "ready": True}] * 200,
        }
    )
    # 4 short values + 2 notes + 30 materials × (name + qty), plus fixed wording
    assert len(p) - len(_prompt({})) < 4 * 100 + 2 * 300 + 30 * 201 + 600
    assert "画" * 301 not in p
    assert "画" * 300 in p
    assert "画" * 101 not in _prompt({"budget": {"limit": long}})
