"""Rate limits for login, registration and guest-profile creation.

Ledger: `auth_attempt`. Each check takes its advisory lock(s), counts the window
and raises 429 before any password check or write happens; the caller then
records the attempt in the same transaction, so "count + record" is atomic.

- login: at most `auth_login_per_ip` attempts per IP, and at most
  `auth_login_fail_per_email` *failures* per email (from any IP) per window.
  Only failures count for the email key, so nobody can lock out someone else by
  logging into their own account; once the limit is hit even the right password
  gets 429, leaving no "sixth guess" for a brute-force run.
- register: at most `auth_register_per_ip_per_hour` attempts per IP.
- anon: at most `auth_anon_create_per_ip_per_hour` *new* guest profiles per IP;
  re-login with an existing credential is never counted or limited.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import ratelimit
from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.models.auth_attempt import AuthAttempt

logger = logging.getLogger(__name__)

HOUR = timedelta(hours=1)
RETENTION = timedelta(days=1)


def _login_window() -> timedelta:
    return timedelta(minutes=settings.auth_login_window_minutes)


async def _window_stats(db: AsyncSession, window: timedelta, *conditions) -> tuple[int, datetime | None]:
    since = datetime.now(UTC) - window
    count, oldest = (
        await db.execute(
            select(func.count(), func.min(AuthAttempt.created_at)).where(*conditions, AuthAttempt.created_at > since)
        )
    ).one()
    return count, oldest


async def check_login(db: AsyncSession, ip: str, email: str) -> None:
    window = _login_window()
    # 固定顺序取锁（先 IP 后邮箱），避免两个请求交叉持锁死锁。
    # IP 超限先拒绝、不碰邮箱锁：被 IP 限流挡下的洪水不会和该邮箱的正常登录抢锁。
    await ratelimit.lock_key(db, f"auth:login-ip:{ip}")
    count, oldest = await _window_stats(db, window, AuthAttempt.kind == "login", AuthAttempt.ip == ip)
    ratelimit.raise_if_over(
        count,
        oldest,
        limit=settings.auth_login_per_ip,
        window=window,
        message=lambda s: f"登录尝试过于频繁，请 {ratelimit.wait_text(s)}后再试",
    )

    # 邮箱锁一直持有到调用方提交（含密码校验）：并发的错误密码逐个计数，失败次数不会越过上限
    await ratelimit.lock_key(db, f"auth:login-email:{email}")
    count, oldest = await _window_stats(
        db, window, AuthAttempt.kind == "login", AuthAttempt.email == email, AuthAttempt.success.is_(False)
    )
    ratelimit.raise_if_over(
        count,
        oldest,
        limit=settings.auth_login_fail_per_email,
        window=window,
        message=lambda s: f"该账号密码错误次数过多，请 {ratelimit.wait_text(s)}后再试",
    )


async def check_register(db: AsyncSession, ip: str) -> None:
    await ratelimit.lock_key(db, f"auth:register-ip:{ip}")
    count, oldest = await _window_stats(db, HOUR, AuthAttempt.kind == "register", AuthAttempt.ip == ip)
    ratelimit.raise_if_over(
        count,
        oldest,
        limit=settings.auth_register_per_ip_per_hour,
        window=HOUR,
        message=lambda s: f"注册过于频繁，请 {ratelimit.wait_text(s)}后再试",
    )


async def check_anon_create(db: AsyncSession, ip: str) -> None:
    await ratelimit.lock_key(db, f"auth:anon-ip:{ip}")
    count, oldest = await _window_stats(db, HOUR, AuthAttempt.kind == "anon", AuthAttempt.ip == ip)
    ratelimit.raise_if_over(
        count,
        oldest,
        limit=settings.auth_anon_create_per_ip_per_hour,
        window=HOUR,
        message=lambda s: f"访客会话创建过于频繁，请 {ratelimit.wait_text(s)}后再试",
    )


def record(db: AsyncSession, kind: str, ip: str, *, success: bool, email: str | None = None) -> None:
    """Add the attempt to the current transaction; the caller commits it together
    with its own writes (or alone, before raising on a failed attempt)."""
    db.add(AuthAttempt(kind=kind, ip=ip[:64], email=email[:254] if email else None, success=success))


async def prune_old_attempts() -> int:
    """Delete ledger rows older than a day (longest window is one hour). Runs at startup."""
    async with AsyncSessionLocal() as db:
        result = await db.execute(delete(AuthAttempt).where(AuthAttempt.created_at < datetime.now(UTC) - RETENTION))
        await db.commit()
        count = result.rowcount or 0
    if count:
        logger.info("pruned %d old auth attempt(s)", count)
    return count
