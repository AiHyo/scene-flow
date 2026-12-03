"""Provider selection and demo mode (no API key)."""

from __future__ import annotations

import asyncio
import io
import json
import re
from pathlib import Path

import pytest
import respx
from PIL import Image

from app.ai.image_refs import seed_sample_venues
from app.ai.providers import ai_mode, get_providers
from app.ai.providers.mock import DEMO_VISION_DESCRIPTION, MockLLM
from app.ai.tasks import runner
from app.core.config import settings
from app.core.errors import ServiceMisconfigured

SAMPLE_DIR = Path(__file__).resolve().parents[2] / "public" / "images" / "layout-reference"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32


def sse_frames(body: str) -> list[dict]:
    return [json.loads(line[6:]) for line in body.splitlines() if line.startswith("data: ") and line != "data: [DONE]"]


def sse_text(body: str) -> str:
    """Reassemble the streamed reply from OpenAI chunk frames."""
    return "".join(f["choices"][0]["delta"].get("content", "") for f in sse_frames(body) if "choices" in f)


def sse_events(body: str) -> list[dict]:
    """The `sceneflow` structured events (at most one, right before [DONE])."""
    return [f["sceneflow"] for f in sse_frames(body) if "sceneflow" in f]


@pytest.fixture
def demo(monkeypatch):
    monkeypatch.setattr(settings, "ai_provider", "auto")
    monkeypatch.setattr(settings, "llm_api_key", "")
    monkeypatch.setattr(settings, "mock_stream_delay_ms", 0)


# ---------------------------------------------------------------- selection


@pytest.mark.parametrize(
    ("provider", "key", "expected"),
    [("auto", "", "demo"), ("auto", "sk-x", "live"), ("mock", "sk-x", "demo"), ("openai", "sk-x", "live")],
)
def test_ai_mode_resolution(monkeypatch, provider, key, expected):
    monkeypatch.setattr(settings, "ai_provider", provider)
    monkeypatch.setattr(settings, "llm_api_key", key)
    assert ai_mode() == expected
    assert get_providers().mode == expected


def test_forced_openai_without_key_is_misconfigured(monkeypatch):
    monkeypatch.setattr(settings, "ai_provider", "openai")
    monkeypatch.setattr(settings, "llm_api_key", "")
    with pytest.raises(ServiceMisconfigured):
        get_providers()


def test_kling_requires_its_own_endpoint(monkeypatch):
    monkeypatch.setattr(settings, "ai_provider", "openai")
    monkeypatch.setattr(settings, "llm_api_key", "sk-x")
    monkeypatch.setattr(settings, "img_gen_provider", "kling")
    monkeypatch.setattr(settings, "img_gen_base_url", "")
    with pytest.raises(ServiceMisconfigured, match="kling"):
        get_providers()


async def test_status_endpoint_reports_mode(client, monkeypatch):
    monkeypatch.setattr(settings, "llm_api_key", "")
    assert (await client.get("/api/v1/ai/status")).json() == {"mode": "demo"}
    monkeypatch.setattr(settings, "llm_api_key", "sk-x")
    assert (await client.get("/api/v1/ai/status")).json() == {"mode": "live"}


# ---------------------------------------------------------------- demo mode, end to end through the API


async def test_demo_chat_streams_without_any_network(client, make_guest, demo):
    guest = await make_guest()
    with respx.mock(assert_all_mocked=True, assert_all_called=False) as mock:
        anything = mock.route().respond(500)
        resp = await client.post(
            "/api/v1/ai/plan/chat", json={"project": {}, "userText": "你好"}, headers=guest.headers
        )
    assert resp.status_code == 200
    assert resp.text.rstrip().endswith("data: [DONE]")
    assert "演示模式" in sse_text(resp.text)
    assert anything.call_count == 0


async def test_mock_llm_emits_openai_chunk_frames():
    frames = [f async for f in await MockLLM(delay_ms=0, reply_for=lambda _m: "你好世界").stream_chat([])]
    assert frames[0].startswith(b'data: {"id": "chatcmpl-demo-')
    assert b'"object": "chat.completion.chunk"' in frames[0]
    assert frames[-1] == b"data: [DONE]\n\n"


async def test_demo_vision_returns_labelled_example(client, make_guest, demo, storage):
    await storage.put("venue/hall.png", PNG, "image/png")
    guest = await make_guest()
    task_id = (
        await client.post(
            "/api/v1/ai/vision/request",
            json={"url": "http://minio.test/media/venue/hall.png"},
            headers=guest.headers,
        )
    ).json()["taskId"]
    await runner.wait_idle()
    body = (await client.post("/api/v1/ai/vision/result", json={"taskId": task_id}, headers=guest.headers)).json()
    assert body == {"retCode": 0, "description": DEMO_VISION_DESCRIPTION}
    assert "演示模式" in body["description"]


async def _scene(client, guest, ref):
    sub = await client.post(
        "/api/v1/ai/scene/submit",
        json={"project": {}, "options": {"style": "现代温馨"}, "image_list": [{"image": ref}]},
        headers=guest.headers,
    )
    assert sub.status_code == 200, sub.text
    await runner.wait_idle()
    return (
        await client.post("/api/v1/ai/scene/query", json={"task_id": sub.json()["task_id"]}, headers=guest.headers)
    ).json()


async def test_demo_scene_returns_prepared_after_image_for_samples(client, make_guest, demo, storage):
    await seed_sample_venues(SAMPLE_DIR)
    guest = await make_guest()
    result = await _scene(client, guest, "/images/layout-reference/02-graduation-before.png")

    assert result["task_status"] == "succeed"
    key = result["images"][0]["url"].removeprefix("http://minio.test/media/")
    assert key.startswith("generated/") and key.endswith(".webp")
    obj = await storage.get(key)
    source = SAMPLE_DIR / "02-graduation-after.png"
    # 预置效果图以 WebP 存储：同尺寸、体积远小于 PNG 原图
    assert obj.content_type == "image/webp"
    with Image.open(io.BytesIO(obj.data)) as stored, Image.open(source) as original:
        assert stored.format == "WEBP" and stored.size == original.size
    assert len(obj.data) < source.stat().st_size / 4


async def test_demo_scene_refuses_user_photos_instead_of_faking(client, make_guest, demo, storage):
    await storage.put("venue/mine.png", PNG, "image/png")
    guest = await make_guest()
    result = await _scene(client, guest, "http://minio.test/media/venue/mine.png")

    assert result["task_status"] == "failed"
    assert "演示模式仅支持样例场地" in result["task_status_msg"]


async def test_demo_chat_is_still_rate_limited(client, make_guest, demo, monkeypatch):
    monkeypatch.setattr(settings, "quota_chat_guest_per_hour", 1)
    guest = await make_guest()
    body = {"project": {}, "userText": "你好"}
    first, second = await asyncio.gather(
        client.post("/api/v1/ai/plan/chat", json=body, headers=guest.headers),
        client.post("/api/v1/ai/plan/chat", json=body, headers=guest.headers),
    )
    assert sorted([first.status_code, second.status_code]) == [200, 429]


# ---------------------------------------------------------------- scripted demo replies


async def _demo_chat_raw(client, guest, text: str, **extra) -> str:
    resp = await client.post(
        "/api/v1/ai/plan/chat", json={"project": {}, "userText": text, **extra}, headers=guest.headers
    )
    assert resp.status_code == 200, resp.text
    return resp.text


async def _demo_chat(client, guest, text: str, **extra) -> str:
    return sse_text(await _demo_chat_raw(client, guest, text, **extra))


# Protocol-line patterns (theme line: src/hooks/useAssistantChat.ts); cards themselves come from app.ai.chat_events
DIRECTION_LINE = re.compile(r"^建议方向[：:]\s*([^|｜]+)[|｜]([^|｜]+)[|｜](.+)$", re.M)
THEME_LINE = re.compile(r"建议主题[：:]\s*([^\n（()，,。；;]{2,24})")
ADJUST_BLOCK = re.compile(r"```调整建议\s*\n([\s\S]*?)```")


async def test_demo_idea_reply_emits_parseable_directions_and_theme(client, make_guest, demo):
    guest = await make_guest()
    reply = await _demo_chat(client, guest, "想办一场团建，还没想好")
    directions = DIRECTION_LINE.findall(reply)
    assert [d[0] for d in directions] == ["草地野餐交流会", "小组协作挑战赛", "城市漫步寻宝"]
    assert all(len(name) <= 10 and len(style) <= 6 and len(note) <= 30 for name, style, note in directions)
    assert THEME_LINE.search(reply).group(1) == "草地合伙人"
    assert "演示模式" in reply


async def test_demo_color_change_emits_valid_adjust_card(client, make_guest, demo):
    guest = await make_guest()
    reply = await _demo_chat(client, guest, "只把配色改成薄荷绿与米白，其他不动")
    card = json.loads(ADJUST_BLOCK.search(reply).group(1).strip())
    assert card["plan"] == {"visualTheme": "薄荷绿与米白"}
    assert set(card) == {"change", "affects", "keep", "pending", "manualWarn", "plan"}


async def test_demo_replies_go_through_the_same_event_wrapper(client, make_guest, demo):
    """Demo mode must exercise the event path the frontend now builds cards from."""
    guest = await make_guest()
    body = await _demo_chat_raw(client, guest, "只把配色改成薄荷绿与米白，其他不动")
    [event] = sse_events(body)
    assert event["adjust"]["plan"] == {"visualTheme": "薄荷绿与米白"}
    assert event["adjust"]["sourceText"] == "只把配色改成薄荷绿与米白，其他不动"
    assert event["directions"] == []

    body = await _demo_chat_raw(client, guest, "想办一场团建，还没想好")
    [event] = sse_events(body)
    assert event["adjust"] is None
    assert [d["name"] for d in event["directions"]] == ["草地野餐交流会", "小组协作挑战赛", "城市漫步寻宝"]

    assert sse_events(await _demo_chat_raw(client, guest, "预算还够吗")) == []


@pytest.mark.parametrize(
    ("text", "extra", "expect"),
    [
        ("你好呀", {}, "我是小灵"),
        ("预算还够吗", {}, "有符号差值"),
        ("帮我看看场地布置", {}, "样例场地"),
        ("记一下人数 40", {"memOnly": True}, "已记下"),
    ],
)
async def test_demo_reply_routing(client, make_guest, demo, text, extra, expect):
    guest = await make_guest()
    reply = await _demo_chat(client, guest, text, **extra)
    assert expect in reply and "演示模式" in reply
    assert not DIRECTION_LINE.search(reply) or expect == "我是小灵"
