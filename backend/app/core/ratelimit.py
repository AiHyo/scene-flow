"""Sliding-window rate limiting on top of Postgres ledger tables.

Shared by the AI quota (`app.ai.quota`, ledger `ai_task`) and the auth limits
(`app.services.auth_limits`, ledger `auth_attempt`). No Redis: a
transaction-scoped advisory lock per key makes "count then insert" atomic and
stays correct across API instances.
"""

from __future__ import annotations

import math
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import RateLimited

LOCK_WAIT_MS = 5000


async def lock_key(db: AsyncSession, key: str, *, wait_ms: int | None = None) -> None:
    """Take a transaction-scoped advisory lock on `key`.

    Concurrent requests for the same key queue up for at most `wait_ms`; after that
    the request is treated as overload and gets a 429 instead of hanging (default
    `LOCK_WAIT_MS`, read at call time so tests can lower it). The lock
    is released when the transaction commits or rolls back. Callers that need
    several keys must always take them in the same order.
    """
    wait = LOCK_WAIT_MS if wait_ms is None else wait_ms
    # SET LOCAL 只作用于当前事务，提交 / 回滚后恢复默认
    await db.execute(text(f"SET LOCAL lock_timeout = '{int(wait)}ms'"))
    try:
        await db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": key})
    except DBAPIError as exc:
        if "lock timeout" not in str(exc).lower():
            raise
        raise RateLimited("请求过于密集，请稍后再试", retry_after=1) from exc


def raise_if_over(
    count: int,
    oldest: datetime | None,
    *,
    limit: int,
    window: timedelta,
    message: Callable[[int], str],
) -> None:
    """Raise RateLimited when `count` events in the window reach `limit`.

    `oldest` is the earliest event still in the window; `Retry-After` is the time
    until it falls out. `message(retry_after)` builds the user-facing text.
    """
    if count < limit:
        return
    now = datetime.now(UTC)
    retry_after = max(1, math.ceil(((oldest or now) + window - now).total_seconds()))
    raise RateLimited(message(retry_after), retry_after=retry_after)


def wait_text(seconds: int) -> str:
    """Human-readable wait time for 429 messages: seconds under a minute, else minutes."""
    if seconds < 60:
        return f"{seconds} 秒"
    return f"{math.ceil(seconds / 60)} 分钟"
