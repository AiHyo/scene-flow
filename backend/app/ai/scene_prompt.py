"""Scene-generation prompt and vision question, owned by the backend.

`build_scene_prompt` is a 1:1 port of the original frontend `buildScenePrompt`
(src/services/sceneGen.ts). It reads the raw project snapshot with the JavaScript
semantics helpers from `assemble` (truthiness, `${undefined}`, number printing).
The client only sends data: the resolved style (the frontend's `resolveSceneStyle`
also drives its "requirements changed" check, so it is not duplicated here), density,
tags and extra notes. Wording lives in `prompts/image.toml`;
tests/test_scene_prompt_golden.py proves byte equality with the original.

One deliberate difference: project values that reach the image model are clipped
(`_clip`; same budget as `SceneOptionsIn.extra` for the free-text notes). The snapshot
itself is only bounded by MAX_PROJECT_BYTES, so without this a client could paste a
replacement prompt of any length into e.g. `requirements.avoid`. Real values are far
below the limits, so the golden cases are unaffected.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from string import Template
from typing import Any, Literal

from app.ai.assemble import MISSING, as_list, get, js_str, truthy
from app.ai.prompts import image_templates

Density = Literal["simple", "medium", "rich"]

# String.prototype.trim: WhiteSpace + LineTerminator
_JS_WHITESPACE = "\t\n\v\f\r                  　﻿"


# Per-field limits for project values copied into the prompt (characters)
VALUE_MAX = 100  # headcount, region, budget, visual theme, material name / quantity
NOTE_MAX = 300  # otherNeeds, avoid (same as SceneOptionsIn.extra)
MATERIALS_MAX = 30  # ready materials listed


def _clip(text: str, limit: int) -> str:
    return text[:limit]


@dataclass(frozen=True)
class SceneOptions:
    style: str
    density: Density = "medium"
    tags: list[str] = field(default_factory=list)
    extra: str = ""


def _trim(v: Any) -> str:
    """`v?.trim()` for optional string fields; non-strings count as empty."""
    return v.strip(_JS_WHITESPACE) if isinstance(v, str) else ""


def _t(key: str, **values: object) -> str:
    return Template(image_templates()["scene"][key]).substitute({k: str(v) for k, v in values.items()})


def vision_question() -> str:
    return image_templates()["vision"]["question"]


def _conditions(project: dict[str, Any]) -> list[str]:
    r = get(project, "requirements")
    r = r if isinstance(r, dict) else {}
    parts: list[str] = []

    headcount = get(get(r, "headcount"), "value")
    if truthy(headcount):
        parts.append(_t("cond_headcount", value=_clip(js_str(headcount), VALUE_MAX)))
    region = get(get(r, "region"), "value")
    if truthy(region):
        parts.append(_t("cond_region", value=_clip(js_str(region), VALUE_MAX)))

    budget_text = get(get(r, "budget"), "value")
    limit = get(get(project, "budget"), "limit")
    has_limit = limit is not MISSING and limit is not None
    if truthy(budget_text) or has_limit:
        if has_limit:
            value = _t("budget_limit", limit=_clip(js_str(limit), VALUE_MAX))
        else:
            value = "" if budget_text is MISSING or budget_text is None else _clip(js_str(budget_text), VALUE_MAX)
        parts.append(_t("cond_budget", value=value))

    other = _clip(_trim(get(r, "otherNeeds")), NOTE_MAX)
    if other:
        parts.append(_t("cond_other", value=other))
    avoid = _clip(_trim(get(r, "avoid")), NOTE_MAX)
    if avoid:
        parts.append(_t("cond_avoid", value=avoid))

    ready: list[str] = []
    for m in as_list(get(project, "materials")):
        if not truthy(get(m, "ready")):
            continue
        if len(ready) == MATERIALS_MAX:
            break
        name, qty = _clip(js_str(get(m, "name")), VALUE_MAX), get(m, "qty")
        ready.append(_t("material_qty", name=name, qty=_clip(js_str(qty), VALUE_MAX)) if truthy(qty) else name)
    if ready:
        parts.append(_t("cond_materials", items="、".join(ready)))
    return parts


def build_scene_prompt(project: dict[str, Any], options: SceneOptions) -> str:
    r = get(project, "requirements")
    visual_theme = get(get(r, "visualTheme"), "value")
    theme = (
        _t("theme_visual", theme=_clip(js_str(visual_theme), VALUE_MAX), style=options.style)
        if truthy(visual_theme)
        else _t("theme_plain", style=options.style)
    )

    conditions = _conditions(project)
    tags = "、".join(options.tags)
    extra = _trim(options.extra)
    if options.tags and extra:
        scope = _t("scope_tags_extra", tags=tags, extra=extra)
    elif options.tags:
        scope = _t("scope_tags", tags=tags)
    elif extra:
        scope = _t("scope_extra", extra=extra)
    else:
        scope = _t("scope_default")

    parts = [
        _t("structure"),
        _t(f"density_{options.density}"),
        theme,
        _t("conditions", items="；".join(conditions)) if conditions else "",
        scope,
        _t("closing"),
    ]
    return "。".join(p for p in parts if p)
