"""Structured content inside a chat reply, parsed on the server once the stream ends.

The model is told to end some replies with a fenced 「调整建议」 JSON block (cross-module
adjustment card) and to write 「建议方向：名称|风格|说明」 lines (direction cards). These
functions are a 1:1 port of the original frontend parsers in `src/services/ai.ts`
(`parseAdjustCard` + `sanitizeAdjustPlan`, `parseSuggestedDirections` + `sanitizeDirection`)
and `sanitizeReply` in `src/services/chatIntent.ts`. `tests/golden/chat_events_cases.json`
was captured from the original TypeScript and every case must match exactly.

JavaScript semantics reproduced here:
- strings are UTF-16: `length`, `slice` and regex `{m,n}` count code units, so an emoji
  counts as 2 and a slice can split it. All work is done on a "JS string" (astral
  characters expanded to surrogate pairs) and converted back at the boundary;
- `\\s` / `trim()` use the ECMAScript whitespace set (includes U+FEFF, excludes U+001C–U+001F
  and U+0085, unlike Python);
- `JSON.parse` rejects NaN / Infinity and reads every number as a double;
- `Number(v)`, `String(v)` and truthiness follow JavaScript.

`stream_with_events` wraps the upstream chat stream and adds one `sceneflow` SSE event
before `[DONE]` (contract: `.trellis/spec/backend/ai-orchestration.md` § Chat events).
"""

from __future__ import annotations

import json
import logging
import math
import re
import uuid
from collections.abc import AsyncIterator, Callable
from decimal import Decimal
from typing import Any

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------- JavaScript semantics

# ECMAScript WhiteSpace + LineTerminator (what `\s` and `String.prototype.trim` use)
_WS = "\t\n\x0b\x0c\r    -     　﻿"
_TRIM = re.compile(f"^[{_WS}]+|[{_WS}]+$")
_NEWLINE_RUN = re.compile(f"[{_WS}]*\n[{_WS}]*")
_ASTRAL = re.compile("[\U00010000-\U0010ffff]")


class _Undefined:
    def __repr__(self) -> str:
        return "undefined"


UNDEFINED: Any = _Undefined()


def _to_js(s: str) -> str:
    """Expand astral characters into surrogate pairs so len / slicing / regex count UTF-16 units."""

    def pair(m: re.Match[str]) -> str:
        o = ord(m.group(0)) - 0x10000
        return chr(0xD800 + (o >> 10)) + chr(0xDC00 + (o & 0x3FF))

    return _ASTRAL.sub(pair, s)


def _from_js(s: str) -> str:
    """Recombine surrogate pairs; a lone surrogate (from a JS slice) stays as it is."""
    return s.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "surrogatepass")


def _deep(v: Any, fn: Callable[[str], str]) -> Any:
    if isinstance(v, str):
        return fn(v)
    if isinstance(v, list):
        return [_deep(x, fn) for x in v]
    if isinstance(v, dict):
        return {fn(k): _deep(x, fn) for k, x in v.items()}
    return v


def _trim(s: str) -> str:
    return _TRIM.sub("", s)


def _get(obj: dict[str, Any], key: str) -> Any:
    return obj.get(key, UNDEFINED)


def _nullish(v: Any) -> bool:
    """`v == null`"""
    return v is None or v is UNDEFINED


def _truthy(v: Any) -> bool:
    if v is UNDEFINED or v is None or v is False:
        return False
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return v != 0 and not math.isnan(v)
    if isinstance(v, str):
        return v != ""
    return True


def _reject_constant(name: str) -> Any:
    raise ValueError(f"invalid JSON constant {name}")


def _json_parse(s: str) -> Any:
    """`JSON.parse`: NaN / Infinity are syntax errors and every number is a double."""
    return _deep(json.loads(_from_js(s), parse_constant=_reject_constant, parse_int=float), _to_js)


_DECIMAL_LITERAL = re.compile(r"[+-]?(?:Infinity|(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)")
_RADIX_LITERAL = {
    16: re.compile(r"0[xX][0-9a-fA-F]+"),
    8: re.compile(r"0[oO][0-7]+"),
    2: re.compile(r"0[bB][01]+"),
}


def _js_number(v: Any) -> float:
    """`Number(v)`"""
    if v is UNDEFINED:
        return math.nan
    if v is None or v is False:
        return 0.0
    if v is True:
        return 1.0
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        s = _trim(v)
        if s == "":
            return 0.0
        if _DECIMAL_LITERAL.fullmatch(s):
            return float(s)
        for radix, pattern in _RADIX_LITERAL.items():
            if pattern.fullmatch(s):
                return float(int(s[2:], radix))
        return math.nan
    if isinstance(v, list):
        return _js_number(_js_string(v))
    return math.nan


def _js_number_string(x: float) -> str:
    """`Number.prototype.toString()` (shortest round-trip digits, JS exponent rules)."""
    if math.isnan(x):
        return "NaN"
    if math.isinf(x):
        return "Infinity" if x > 0 else "-Infinity"
    if x == 0:
        return "0"
    sign = "-" if x < 0 else ""
    _, digit_tuple, exp = Decimal(repr(abs(x))).normalize().as_tuple()
    digits = "".join(map(str, digit_tuple))
    k = len(digits)
    n = k + int(exp)  # position of the decimal point relative to the digits
    if k <= n <= 21:
        out = digits + "0" * (n - k)
    elif 0 < n <= 21:
        out = f"{digits[:n]}.{digits[n:]}"
    elif -6 < n <= 0:
        out = "0." + "0" * (-n) + digits
    else:
        e = n - 1
        mantissa = digits if k == 1 else f"{digits[0]}.{digits[1:]}"
        out = f"{mantissa}e{'+' if e >= 0 else '-'}{abs(e)}"
    return sign + out


def _js_string(v: Any) -> str:
    """`String(v)`"""
    if v is UNDEFINED:
        return "undefined"
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return _js_number_string(float(v))
    if isinstance(v, str):
        return v
    if isinstance(v, list):
        return ",".join("" if _nullish(e) else _js_string(e) for e in v)
    return "[object Object]"


def _json_number(x: float) -> float | int | None:
    """What JSON.stringify would emit: non-finite → null, integral values without ".0"."""
    if math.isnan(x) or math.isinf(x):
        return None
    if x.is_integer() and abs(x) < 2**53:
        return int(x)
    return x


def _from_js_output(v: Any) -> Any:
    if isinstance(v, float):
        return _json_number(v)
    if isinstance(v, str):
        return _from_js(v)
    if isinstance(v, list):
        return [_from_js_output(x) for x in v]
    if isinstance(v, dict):
        return {k: _from_js_output(x) for k, x in v.items()}
    return v


# ---------------------------------------------------------------- sanitizeReply (chatIntent.ts)

_PROMPT_ECHO = re.compile(r"[（(][^（）()]*(?:昵称未知|提示词|占位|准则[0-9]+|模板)[^（）()]*[)）]")


def _sanitize_reply(text: str) -> str:
    s = _PROMPT_ECHO.sub("", text)
    s = re.sub("[ \t　]{2,}", " ", s)
    s = re.sub("[ \t]+\n", "\n", s)
    s = re.sub("\n{3,}", "\n\n", s)
    return _trim(s)


def sanitize_reply(text: str) -> str:
    """Strip echoed prompt fragments, collapse inline whitespace, keep line structure."""
    return _from_js(_sanitize_reply(_to_js(text)))


# ---------------------------------------------------------------- parseAdjustCard / sanitizeAdjustPlan

_ADJUST_BLOCK = re.compile(f"```调整建议[{_WS}]*\n([\\s\\S]*?)```")
_INSTRUCTION_PUNCT = re.compile("[。；;“”\"'|｜]")
_INSTRUCTION_VERB = re.compile("(保留|采用|不变|不修改|不改动|改为|替换成)[^，,]{4,}")
_PROTOCOL_CHARS = re.compile('[|｜{}"]')
_LIST_SEPARATORS = re.compile("[、，,;；/\n]+")


def _collapse_lines(s: str) -> str:
    """`s.trim().replace(/\\s*\\n\\s*/g, ' ')`"""
    return _NEWLINE_RUN.sub(" ", _trim(s))


def _short_field(v: Any, max_len: int) -> str | None:
    if not isinstance(v, str):
        return None
    s = _collapse_lines(v)
    if not s or len(s) > max_len:
        return None
    if _INSTRUCTION_PUNCT.search(s) or _INSTRUCTION_VERB.search(s):
        return None
    return s


def _str_arr(v: Any, item_max: int = 40) -> list[str] | None:
    if _nullish(v):
        return None
    if isinstance(v, list):
        items = [_trim(x) for x in v if isinstance(x, str)]
        a = [x for x in items if x != "" and len(x) <= item_max and not _PROTOCOL_CHARS.search(x)]
        return a or None
    if isinstance(v, str):
        a = [x for x in (_trim(p) for p in _LIST_SEPARATORS.split(v)) if x != "" and len(x) <= item_max]
        return a or None
    return None


def _named_items(v: Any, *, max_name: int | None = None) -> list[dict[str, Any]]:
    """Array items that are objects with a non-blank string `name` (optionally `String(name).length <= max`)."""
    if not isinstance(v, list):
        return []
    out = []
    for x in v:
        if not isinstance(x, dict):
            continue
        name = _get(x, "name")
        if not isinstance(name, str) or _trim(name) == "":
            continue
        if max_name is not None and len(name) > max_name:
            continue
        out.append(x)
    return out


def _str_slice(v: Any, n: int) -> str:
    """`typeof v === 'string' ? v.trim().slice(0, n) : ''`"""
    return _trim(v)[:n] if isinstance(v, str) else ""


def _sanitize_adjust_plan(p: Any) -> dict[str, Any]:
    if not isinstance(p, dict):
        return {}
    out: dict[str, Any] = {}

    if not _nullish(_get(p, "visualTheme")):
        vt = _short_field(p["visualTheme"], 24)
        if vt:
            out["visualTheme"] = vt

    th = _get(p, "theme")
    if isinstance(th, dict):
        t: dict[str, Any] = {}
        if isinstance(_get(th, "name"), str):
            n = _short_field(th["name"], 20)
            if n:
                t["name"] = n
        slogan = _get(th, "slogan")
        if slogan is None or slogan == "":
            t["slogan"] = None
        elif isinstance(slogan, str):
            s = _short_field(slogan, 24)
            if s:
                t["slogan"] = s
        hl = _str_arr(_get(th, "highlights"), 16)
        if hl:
            t["highlights"] = hl
        if t:
            out["theme"] = t

    schedule_patch = _get(p, "schedulePatch")
    if isinstance(schedule_patch, list):
        patches = []
        for x in schedule_patch:
            if not isinstance(x, dict):
                continue
            raw_id, raw_name = _get(x, "id"), _get(x, "name")
            pid = _trim(raw_id) if isinstance(raw_id, str) and _trim(raw_id) else None
            name = _trim(raw_name) if isinstance(raw_name, str) and _trim(raw_name) else None
            if not pid and not name:
                continue
            item: dict[str, Any] = {**({"id": pid} if pid else {}), **({"name": name} if name else {})}
            keys = len(item)
            for f in ("time", "duration", "note", "rename"):
                v = _get(x, f)
                if v is None or v == "":
                    item[f] = None  # explicit clear
                elif isinstance(v, str) and _trim(v):
                    item[f] = _trim(v)[: 60 if f == "note" else 20]
            if len(item) > keys:
                patches.append(item)
        if patches:
            out["schedulePatch"] = patches

    adds = [
        {
            "name": _trim(x["name"])[:20],
            "time": _str_slice(_get(x, "time"), 8),
            "duration": _str_slice(_get(x, "duration"), 16),
            "note": _str_slice(_get(x, "note"), 60),
        }
        for x in _named_items(_get(p, "scheduleAdd"))
    ]
    if adds:
        out["scheduleAdd"] = adds
    srn = _str_arr(_get(p, "scheduleRemoveNames"), 20)
    if srn:
        out["scheduleRemoveNames"] = srn

    budget_add = []
    for x in _named_items(_get(p, "budgetAdd"), max_name=20):
        qty = _js_number(_get(x, "qty"))
        unit = _get(x, "unitPrice")
        price = _js_number(unit)
        budget_add.append(
            {
                "name": _trim(x["name"]),
                "qty": qty if _truthy(qty) else 1.0,
                # null = price to be asked (never invented); 0 = explicitly free
                "unitPrice": None if _nullish(unit) else (price if _truthy(price) else 0.0),
            }
        )
    if budget_add:
        out["budgetAdd"] = budget_add
    rn = _str_arr(_get(p, "budgetRemoveNames"), 20)
    if rn:
        out["budgetRemoveNames"] = rn

    materials_add = []
    for x in _named_items(_get(p, "materialsAdd"), max_name=20):
        category = _get(x, "category")
        qty = _get(x, "qty")
        materials_add.append(
            {
                "category": _trim(category)[:8] if isinstance(category, str) and _trim(category) else "其他",
                "name": _trim(x["name"]),
                "qty": "" if _nullish(qty) else _js_string(qty)[:12],
            }
        )
    if materials_add:
        out["materialsAdd"] = materials_add
    mn = _str_arr(_get(p, "materialsRemoveNames"), 20)
    if mn:
        out["materialsRemoveNames"] = mn
    st = _str_arr(_get(p, "sceneTags"), 16)
    if st:
        out["sceneTags"] = st
    if not _nullish(_get(p, "sceneStyle")):
        s = _short_field(p["sceneStyle"], 20)
        if s:
            out["sceneStyle"] = s

    extra = _get(p, "sceneExtra")
    if isinstance(extra, str) and _trim(extra):
        # long notes are cut at a punctuation mark, never mid-clause
        raw = _collapse_lines(extra)
        s = raw
        if len(raw) > 160:
            head = raw[:160]
            cut = max(head.rfind(c) for c in "。！；；，、")
            s = head[: cut + 1] if cut >= 60 else head
        if s:
            out["sceneExtra"] = s
    return out


def _parse_adjust_card(text: str, source_text: str | None) -> dict[str, Any] | None:
    m = _ADJUST_BLOCK.search(text)
    if not m:
        return None
    try:
        raw = _json_parse(_trim(m.group(1)))
    except ValueError:  # json.JSONDecodeError is a ValueError
        return None
    if not isinstance(raw, dict) or not isinstance(_get(raw, "change"), str) or not _truthy(_get(raw, "plan")):
        return None

    def strings(key: str) -> list[str]:
        v = _get(raw, key)
        return [x for x in v if isinstance(x, str)] if isinstance(v, list) else []

    card: dict[str, Any] = {
        "change": raw["change"],
        "affects": strings("affects"),
        "keep": strings("keep"),
        "pending": strings("pending"),
        "manualWarn": strings("manualWarn"),
        "plan": _sanitize_adjust_plan(raw["plan"]),
    }
    src = _trim(source_text) if source_text is not None else ""
    if src:
        card["sourceText"] = src
    return card


def parse_adjust_card(text: str, source_text: str | None = None) -> dict[str, Any] | None:
    """The 「调整建议」 block as an adjustment card (`Omit<AdjustCard, 'status'>`), or None.
    `source_text` is the user message that triggered the suggestion; the frontend uses it
    for scope checks when the card is applied."""
    card = _parse_adjust_card(_to_js(text), None if source_text is None else _to_js(source_text))
    return None if card is None else _from_js_output(card)


# ---------------------------------------------------------------- parseSuggestedDirections / sanitizeDirection

_DIRECTION_LINE = re.compile(f"建议方向[：:][{_WS}]*([^|\n]+)\\|([^|\n]+)(?:\\|([^|\n]+)\\|([^|\n]+))?\\|([^\n]+)")
_CN_LIST_MARKS = [f"{p}{n}" for n in ["一", "二", "三", "四", "1", "2", "3", "4"] for p in ["方向", "方案", "选项"]]
_CN_LIST_PATTERNS = [(mk, re.compile(f"{mk}[：:]")) for mk in _CN_LIST_MARKS]
_CN_NAME = re.compile(f"[^{_WS}，,。；;|]{{2,12}}")
_CN_FIT = re.compile("适合[^\n。]{4,60}")
_CN_LEAD = re.compile(f"^[{_WS}，,。；;：:\\-]+")
_CN_STYLE = re.compile(f"[^，,。；;{_WS}]{{2,8}}")


def default_direction_id() -> str:
    return uuid.uuid4().hex[:8]


def _sanitize_direction(d: Any, gen_id: Callable[[], str]) -> dict[str, Any] | None:
    if not isinstance(d, dict):
        return None

    def field(v: Any, max_len: int) -> str | None:
        if not isinstance(v, str):
            return None
        s = _collapse_lines(v)
        if not s or len(s) > max_len or _PROTOCOL_CHARS.search(s):
            return None
        return s

    name = field(_get(d, "name"), 12)
    style = field(_get(d, "style"), 8)
    if not name or not style:
        return None
    note = field(_get(d, "note"), 40) or ""
    difficulty = field(_get(d, "difficulty"), 6)
    budget_level = field(_get(d, "budgetLevel"), 6)
    hl = _get(d, "highlights")
    highlights = (
        [h for h in hl if isinstance(h, str) and _trim(h) != "" and len(_trim(h)) <= 12 and "|" not in h][:3]
        if isinstance(hl, list)
        else []
    )
    out: dict[str, Any] = {"id": gen_id(), "name": name, "style": style, "highlights": highlights}
    if difficulty:
        out["difficulty"] = difficulty
    if budget_level:
        out["budgetLevel"] = budget_level
    out["note"] = note
    return out


def _parse_chinese_list(text: str, gen_id: Callable[[], str]) -> list[dict[str, Any]]:
    """Fallback for natural lists such as 「方向一：名称 描述…」 when no protocol line matched."""
    hits = sorted(
        ((m.start(), m.start() + len(mk) + 1) for mk, pattern in _CN_LIST_PATTERNS for m in pattern.finditer(text)),
        key=lambda h: h[0],
    )
    out: list[dict[str, Any]] = []
    for i, (_, body_start) in enumerate(hits):
        end = hits[i + 1][0] if i + 1 < len(hits) else len(text)
        seg = _trim(text[body_start:end])
        first_line = _trim(seg.split("\n")[0])
        name_m = _CN_NAME.match(first_line)
        if not name_m:
            continue
        name = _trim(name_m.group(0))
        fit_m = _CN_FIT.search(seg)
        rest = _CN_LEAD.sub("", first_line[len(name) :])
        note_src = fit_m.group(0) if fit_m else rest[:60]
        style = name if len(name) <= 8 else name[:8]
        style_m = _CN_STYLE.match(rest)
        if style_m and not any(w in style_m.group(0) for w in ("把", "用", "做")):
            style = style_m.group(0)
        d = _sanitize_direction({"name": name, "style": style, "note": _trim(note_src)}, gen_id)
        if d and not any(o["name"] == d["name"] for o in out):
            out.append(d)
        if len(out) >= 4:
            break
    return out


def _parse_suggested_directions(text: str, gen_id: Callable[[], str]) -> list[dict[str, Any]]:
    out = []
    for m in _DIRECTION_LINE.finditer(text):
        raw = (
            {"name": m[1], "style": m[2], "difficulty": m[3], "budgetLevel": m[4], "note": m[5]}
            if m[3] and m[4]
            else {"name": m[1], "style": m[2], "note": m[5]}
        )
        d = _sanitize_direction(raw, gen_id)
        if d:
            out.append(d)
    return out or _parse_chinese_list(text, gen_id)


def parse_suggested_directions(text: str, gen_id: Callable[[], str] = default_direction_id) -> list[dict[str, Any]]:
    """「建议方向：名称|风格|说明」 (or 5-field) lines as direction cards; falls back to a
    「方向一：…」 natural list when no protocol line is valid."""
    return _from_js_output(_parse_suggested_directions(_to_js(text), gen_id))


# ---------------------------------------------------------------- the whole reply


def parse_chat_events(
    text: str, user_text: str | None, gen_id: Callable[[], str] = default_direction_id
) -> dict[str, Any] | None:
    """`{"adjust": card | None, "directions": [...]}` for a complete reply, or None when it
    carries neither. Same pipeline the frontend used: sanitizeReply, then both parsers."""
    js_text = _sanitize_reply(_to_js(text))
    adjust = _parse_adjust_card(js_text, None if user_text is None else _to_js(user_text))
    directions = _parse_suggested_directions(js_text, gen_id)
    if adjust is None and not directions:
        return None
    return _from_js_output({"adjust": adjust, "directions": directions})


# ---------------------------------------------------------------- SSE wrapper


def _sse_event(payload: dict[str, Any]) -> bytes:
    try:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    except UnicodeEncodeError:  # a lone surrogate from a UTF-16 slice: escape it instead
        body = json.dumps(payload).encode("utf-8")
    return b"data: " + body + b"\n\n"


def _delta_content(line: bytes) -> str:
    """Text carried by one `data: {chat.completion.chunk}` line ('' for anything else)."""
    s = line.strip()
    if not s.startswith(b"data:"):
        return ""
    try:
        chunk = json.loads(s[5:].strip())
        content = chunk["choices"][0]["delta"].get("content")
    except (ValueError, KeyError, IndexError, TypeError, AttributeError):
        return ""
    return content if isinstance(content, str) else ""


def _is_done(line: bytes) -> bool:
    s = line.strip()
    return s.startswith(b"data:") and s[5:].strip() == b"[DONE]"


# Far above any real reply (bounded by the model's output limit). Past it the wrapper gives
# up on the event and degrades to plain passthrough, so a misbehaving upstream (e.g. one
# huge line without a newline) cannot make it buffer without bound.
MAX_BUFFERED = 1 << 20


async def stream_with_events(upstream: AsyncIterator[bytes], user_text: str | None) -> AsyncIterator[bytes]:
    """Forward the upstream SSE bytes unchanged (re-chunked at line boundaries) and, when
    the upstream reaches `data: [DONE]`, insert one `{"sceneflow": …}` event right before it.

    Only an incomplete trailing line is held back (an SSE client cannot use it before its
    newline anyway); every complete line is yielded as soon as its chunk arrives.

    No event is sent if the upstream ends or fails without `[DONE]`: a card must never be
    built from a truncated reply. A parser error is logged and the event skipped; the text
    stream itself is never affected. When the client disconnects (generator closed or the
    task cancelled), the upstream is closed right away instead of waiting for GC."""
    buf = b""
    parts: list[str] = []
    text_len = 0
    passthrough = False  # after [DONE], or once the buffers exceed MAX_BUFFERED

    def finish() -> bytes:
        nonlocal passthrough
        passthrough = True
        try:
            events = parse_chat_events("".join(parts), user_text)
        except Exception:  # never let a parser bug break the reply the user already sees
            logger.exception("chat event parsing failed")
            return b""
        return _sse_event({"sceneflow": events}) if events else b""

    try:
        async for chunk in upstream:
            if passthrough:
                yield chunk
                continue
            *lines, buf = (buf + chunk).split(b"\n")
            out = []
            for i, raw in enumerate(lines):
                line = raw + b"\n"
                if _is_done(line):
                    out.append(finish())
                    out.append(line)
                    out.extend(x + b"\n" for x in lines[i + 1 :])
                    break
                content = _delta_content(line)
                parts.append(content)
                text_len += len(content)
                out.append(line)
            if not passthrough and (len(buf) > MAX_BUFFERED or text_len > MAX_BUFFERED):
                logger.warning("chat reply exceeds %d bytes/chars; no structured event for it", MAX_BUFFERED)
                passthrough = True
                parts.clear()
            if passthrough:
                out.append(buf)
                buf = b""
            data = b"".join(out)
            if data:
                yield data
        if buf:  # last line without a trailing newline
            yield (finish() + buf) if _is_done(buf) else buf
    finally:
        aclose = getattr(upstream, "aclose", None)
        if aclose is not None:
            await aclose()
