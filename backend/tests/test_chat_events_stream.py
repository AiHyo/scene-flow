"""The `sceneflow` SSE event added to the chat stream (contract: spec backend/ai-orchestration.md)."""

from __future__ import annotations

import asyncio
import json

import pytest
import respx

from app.ai import chat_events
from app.ai.chat_events import parse_chat_events, stream_with_events
from app.core.config import settings

UPSTREAM = "https://llm.test/v1/chat/completions"
CARD = {
    "change": "在茶歇后加一个抽奖环节",
    "affects": ["流程"],
    "keep": ["费用"],
    "pending": [],
    "manualWarn": [],
    "plan": {"scheduleAdd": [{"name": "抽奖", "time": "15:30", "duration": "15 分钟", "note": "茶歇后"}]},
}
REPLY = (
    "好的，抽奖放在茶歇后面。\n建议方向：轻松茶话会|温馨|适合小团队\n"
    f"```调整建议\n{json.dumps(CARD, ensure_ascii=False)}\n```"
)


def frames(text: str, step: int = 7) -> list[bytes]:
    out = [
        b"data: "
        + json.dumps({"choices": [{"index": 0, "delta": {"content": text[i : i + step]}}]}, ensure_ascii=False).encode()
        + b"\n\n"
        for i in range(0, len(text), step)
    ]
    return [*out, b"data: [DONE]\n\n"]


async def aiter(chunks: list[bytes], fail_after: int | None = None):
    for i, c in enumerate(chunks):
        if fail_after is not None and i == fail_after:
            raise RuntimeError("upstream dropped")
        yield c


def rechunk(data: bytes, size: int) -> list[bytes]:
    """Arbitrary network chunking: splits lines and multi-byte UTF-8 characters."""
    return [data[i : i + size] for i in range(0, len(data), size)]


async def collect(chunks, user_text="加一个 15 分钟的抽奖环节放在茶歇后", **kw) -> bytes:
    return b"".join([c async for c in stream_with_events(aiter(chunks, **kw), user_text)])


def split_event(out: bytes) -> tuple[bytes, list[dict]]:
    """Remove the event frames; return (remaining bytes, events)."""
    events, rest = [], []
    for block in out.split(b"\n\n"):
        if block.startswith(b'data: {"sceneflow"'):
            events.append(json.loads(block[6:])["sceneflow"])
        else:
            rest.append(block)
    return b"\n\n".join(rest), events


# ---------------------------------------------------------------- wrapper


@pytest.mark.parametrize("size", [1, 5, 64, 10_000])
async def test_event_comes_right_before_done_and_text_is_unchanged(size):
    upstream = b"".join(frames(REPLY))
    out = await collect(rechunk(upstream, size))
    rest, events = split_event(out)
    assert rest == upstream
    assert len(events) == 1
    assert out.endswith(b"\n\ndata: [DONE]\n\n")
    assert out.index(b'"sceneflow"') < out.index(b"data: [DONE]")
    event = events[0]
    assert event["adjust"] == {**CARD, "sourceText": "加一个 15 分钟的抽奖环节放在茶歇后"}
    assert [(d["name"], d["style"], d["note"]) for d in event["directions"]] == [("轻松茶话会", "温馨", "适合小团队")]


async def test_event_equals_the_parser_result():
    out = await collect(frames(REPLY))
    [event] = split_event(out)[1]
    expected = parse_chat_events(REPLY, "加一个 15 分钟的抽奖环节放在茶歇后")
    for d in (*event["directions"], *expected["directions"]):
        assert len(d.pop("id")) == 8
    assert event == expected


async def test_no_structured_content_means_no_event():
    upstream = frames("好的，我们先聊聊人数。")
    assert await collect(upstream) == b"".join(upstream)


async def test_upstream_ending_without_done_sends_no_event():
    """A truncated reply must never produce a card."""
    upstream = frames(REPLY)[:-1]
    assert await collect(upstream) == b"".join(upstream)


async def test_upstream_failure_sends_no_event():
    seen = []
    with pytest.raises(RuntimeError):
        async for c in stream_with_events(aiter(frames(REPLY), fail_after=len(frames(REPLY)) - 1), "x"):
            seen.append(c)
    assert b"sceneflow" not in b"".join(seen)


async def test_done_without_trailing_newline_and_crlf_lines():
    body = b"".join(frames(REPLY)[:-1]).replace(b"\n", b"\r\n") + b"data: [DONE]"
    out = await collect(rechunk(body, 3))
    rest, events = split_event(out.replace(b"\r\n", b"\n"))
    assert len(events) == 1 and events[0]["adjust"]["change"] == CARD["change"]
    assert out.endswith(b"data: [DONE]")


async def test_parser_error_is_logged_and_the_stream_stays_intact(monkeypatch):
    def boom(*_a, **_k):
        raise ValueError("parser bug")

    monkeypatch.setattr(chat_events, "parse_chat_events", boom)
    upstream = frames(REPLY)
    assert await collect(upstream) == b"".join(upstream)


class Upstream:
    """Upstream fed by the test, one chunk at a time; records whether it was closed."""

    def __init__(self):
        self.queue: asyncio.Queue[bytes | None] = asyncio.Queue()
        self.closed = False

    def __aiter__(self):
        return self

    async def __anext__(self) -> bytes:
        chunk = await self.queue.get()
        if chunk is None:
            raise StopAsyncIteration
        return chunk

    async def aclose(self):
        self.closed = True


async def test_complete_lines_are_forwarded_without_waiting_for_more_input():
    """Re-chunking must not add latency: a complete frame goes out with the chunk that
    finished it; only an incomplete trailing line waits for its newline."""
    up = Upstream()
    gen = stream_with_events(up, "x")
    first, second = frames("好的，我们先聊聊人数。")[:2]
    up.queue.put_nowait(first + second[:10])
    assert await asyncio.wait_for(anext(gen), 1) == first
    up.queue.put_nowait(second[10:])
    assert await asyncio.wait_for(anext(gen), 1) == second
    await gen.aclose()


async def test_client_disconnect_closes_upstream_and_sends_nothing_more():
    up = Upstream()
    gen = stream_with_events(up, "x")
    [first, *_] = frames(REPLY)
    up.queue.put_nowait(first)
    assert await anext(gen) == first
    await gen.aclose()  # what the ASGI server's generator finalisation does
    assert up.closed


async def test_cancelled_while_waiting_for_upstream():
    up = Upstream()
    gen = stream_with_events(up, "x")
    task = asyncio.create_task(anext(gen))
    await asyncio.sleep(0)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert up.closed


async def test_oversized_reply_degrades_to_passthrough(monkeypatch):
    monkeypatch.setattr(chat_events, "MAX_BUFFERED", 64)
    upstream = frames(REPLY)
    assert await collect(upstream) == b"".join(upstream)  # unchanged, no event
    # a single line without a newline is not buffered past the limit either
    blob = [b"data: " + b"x" * 100, b"y" * 10, b"\n\ndata: [DONE]\n\n"]
    up = Upstream()
    gen = stream_with_events(up, "x")
    up.queue.put_nowait(blob[0])
    assert await asyncio.wait_for(anext(gen), 1) == blob[0]
    for c in blob[1:]:
        up.queue.put_nowait(c)
        assert await asyncio.wait_for(anext(gen), 1) == c
    await gen.aclose()


async def test_lone_surrogate_from_a_utf16_slice_is_escaped():
    card = {**CARD, "plan": {"scheduleAdd": [{"name": "一" * 19 + "🎉", "duration": "15分钟"}]}}
    reply = f"```调整建议\n{json.dumps(card, ensure_ascii=False)}\n```"
    out = await collect(frames(reply))
    [event] = split_event(out)[1]
    assert event["adjust"]["plan"]["scheduleAdd"][0]["name"] == "一" * 19 + "\ud83c"
    out.decode("utf-8")  # still valid UTF-8 on the wire


# ---------------------------------------------------------------- through the API


@pytest.fixture
def live(monkeypatch):
    monkeypatch.setattr(settings, "ai_provider", "openai")
    monkeypatch.setattr(settings, "llm_api_key", "sk-test")
    monkeypatch.setattr(settings, "llm_base_url", "https://llm.test/v1")
    monkeypatch.setattr(settings, "llm_model", "test-model")


async def _chat(client, guest, upstream: bytes):
    with respx.mock(assert_all_mocked=True) as mock:
        mock.post(UPSTREAM).respond(200, content=upstream, headers={"content-type": "text/event-stream"})
        resp = await client.post(
            "/api/v1/ai/plan/chat",
            json={"project": {"chatLog": []}, "userText": "加一个 15 分钟的抽奖环节放在茶歇后"},
            headers=guest.headers,
        )
    assert resp.status_code == 200, resp.text
    return resp.content


async def test_api_stream_carries_the_event(client, make_guest, live):
    guest = await make_guest()
    upstream = b"".join(frames(REPLY))
    rest, events = split_event(await _chat(client, guest, upstream))
    assert rest == upstream
    assert len(events) == 1 and events[0]["adjust"]["plan"] == CARD["plan"]


async def test_api_truncated_upstream_has_no_event(client, make_guest, live):
    guest = await make_guest()
    upstream = b"".join(frames(REPLY)[:-1])
    assert await _chat(client, guest, upstream) == upstream
