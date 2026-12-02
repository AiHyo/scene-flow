"""Display encoding for generated layout images.

Image models return lossless PNG (2~4 MB for a 1672×941 photo). The result is only
shown and downloaded; it is never sent back to a model (scene generation always
references the venue photo). So it is stored as WebP, which is about an eighth of
the size with no visible difference.
"""

from __future__ import annotations

import io
import logging

from PIL import Image

logger = logging.getLogger(__name__)

MAX_SIDE = 2048
WEBP_QUALITY = 82


def to_display_webp(data: bytes) -> bytes | None:
    """Re-encode an image as WebP; returns None if it cannot be decoded (caller keeps the original)."""
    try:
        with Image.open(io.BytesIO(data)) as im:
            im.load()
            img = im if im.mode in ("RGB", "RGBA") else im.convert("RGBA" if "A" in im.getbands() else "RGB")
            if max(img.size) > MAX_SIDE:
                img.thumbnail((MAX_SIDE, MAX_SIDE))
            out = io.BytesIO()
            img.save(out, "WEBP", quality=WEBP_QUALITY, method=4)
            return out.getvalue()
    except (OSError, ValueError, Image.DecompressionBombError) as e:
        logger.warning("generated image kept as-is, cannot re-encode: %s", e)
        return None
