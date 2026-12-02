"""Generated images are re-encoded as WebP for display."""

from __future__ import annotations

import io

import pytest
from PIL import Image

from app.ai.image_codec import MAX_SIDE, to_display_webp


def _png(size: tuple[int, int], mode: str = "RGB") -> bytes:
    buf = io.BytesIO()
    color = {"RGB": (120, 80, 200), "RGBA": (120, 80, 200, 128), "P": 3, "LA": (90, 200), "L": 90}[mode]
    Image.new(mode, size, color).save(buf, "PNG")
    return buf.getvalue()


def _open(data: bytes) -> Image.Image:
    img = Image.open(io.BytesIO(data))
    img.load()
    return img


def test_rgb_png_becomes_same_size_webp():
    out = to_display_webp(_png((1672, 941)))
    assert out is not None
    img = _open(out)
    assert img.format == "WEBP" and img.size == (1672, 941)


@pytest.mark.parametrize(("mode", "alpha"), [("RGBA", True), ("LA", True), ("P", False), ("L", False)])
def test_other_modes_are_converted_and_keep_alpha(mode, alpha):
    out = to_display_webp(_png((64, 48), mode))
    assert out is not None
    img = _open(out)
    assert img.format == "WEBP" and img.size == (64, 48)
    assert ("A" in img.getbands()) is alpha


def test_oversized_image_is_scaled_down_keeping_aspect_ratio():
    img = _open(to_display_webp(_png((4096, 2048))) or b"")
    assert max(img.size) == MAX_SIDE and img.size == (2048, 1024)


@pytest.mark.parametrize("data", [b"\x89PNG\r\n\x1a\n" + b"\x00" * 32, b"\xff\xd8\xffresult", b"", b"not an image"])
def test_undecodable_bytes_return_none(data):
    assert to_display_webp(data) is None
