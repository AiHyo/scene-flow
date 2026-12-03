"""Rate limits on login / register / guest-profile creation, and client IP trust."""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from pydantic import ValidationError
from sqlalchemy import func, select, text, update
from starlette.requests import Request

from app.core import ratelimit
from app.core.client_ip import client_ip
from app.core.config import Settings, settings
from app.core.database import AsyncSessionLocal
from app.main import app
from app.models.auth_attempt import AuthAttempt
from app.models.profile import Profile
from app.services import auth_limits, auth_service

LOGIN = "/api/v1/auth/login"
REGISTER = "/api/v1/auth/register"
ANON = "/api/v1/auth/anon"


@asynccontextmanager
async def peer_client(host: str) -> AsyncIterator[httpx.AsyncClient]:
    """A client whose direct TCP peer (request.client.host) is `host`."""
    transport = httpx.ASGITransport(app=app, client=(host, 40000))
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


def via_proxy(ip: str) -> dict[str, str]:
    """Header Nginx sets; the default test client's peer (127.0.0.1) is a trusted proxy."""
    return {"X-Real-IP": ip}


def _cred() -> str:
    return f"cred-{uuid.uuid4().hex}"


async def _attempts(**filters) -> list[AuthAttempt]:
    async with AsyncSessionLocal() as db:
        stmt = select(AuthAttempt).order_by(AuthAttempt.id)
        for k, v in filters.items():
            stmt = stmt.where(getattr(AuthAttempt, k) == v)
        return list((await db.scalars(stmt)).all())


async def _age_attempts(delta: timedelta) -> None:
    async with AsyncSessionLocal() as db:
        await db.execute(update(AuthAttempt).values(created_at=AuthAttempt.created_at - delta))
        await db.commit()


def _assert_429(resp: httpx.Response, max_retry: int) -> int:
    assert resp.status_code == 429, resp.text
    body = resp.json()
    retry_after = int(resp.headers["Retry-After"])
    assert 1 <= retry_after <= max_retry
    assert body["code"] == "rate_limited"
    assert body["retryAfter"] == retry_after
    assert "后再试" in body["detail"]
    return retry_after


@pytest.fixture
def count_password_checks(monkeypatch) -> Callable[[], int]:
    calls = {"n": 0}
    real = auth_service.verify_password

    def counting(password: str, password_hash: str) -> bool:
        calls["n"] += 1
        return real(password, password_hash)

    monkeypatch.setattr(auth_service, "verify_password", counting)
    return lambda: calls["n"]


# ---------------------------------------------------------------- login


async def test_email_failures_are_limited_across_ips(client, make_account, count_password_checks):
    """5 failures for one email from 3 IPs lock that email, even for the right
    password; other emails are unaffected; the lock lifts after the window."""
    await make_account("victim@example.com", "right-pass")
    await make_account("bystander@example.com", "other-pass")
    ips = ["198.51.100.1", "198.51.100.2", "198.51.100.3"]
    for i in range(5):
        resp = await client.post(
            LOGIN, json={"email": "victim@example.com", "password": f"guess-{i}"}, headers=via_proxy(ips[i % 3])
        )
        assert resp.status_code == 401

    checks_before = count_password_checks()
    blocked = await client.post(
        LOGIN, json={"email": "Victim@Example.com", "password": "right-pass"}, headers=via_proxy("198.51.100.4")
    )
    retry_after = _assert_429(blocked, 15 * 60)
    assert retry_after > 60 and "分钟" in blocked.json()["detail"]
    assert count_password_checks() == checks_before, "a blocked login must not reach the password check"

    other = await client.post(
        LOGIN, json={"email": "bystander@example.com", "password": "other-pass"}, headers=via_proxy("198.51.100.4")
    )
    assert other.status_code == 200

    failures = await _attempts(kind="login", email="victim@example.com", success=False)
    assert sorted({a.ip for a in failures}) == ips

    await _age_attempts(timedelta(minutes=16))
    recovered = await client.post(
        LOGIN, json={"email": "victim@example.com", "password": "right-pass"}, headers=via_proxy("198.51.100.4")
    )
    assert recovered.status_code == 200


async def test_successful_logins_do_not_count_against_the_email(client, make_account):
    await make_account("owner@example.com", "pass1234")
    for _ in range(settings.auth_login_fail_per_email + 2):
        resp = await client.post(LOGIN, json={"email": "owner@example.com", "password": "pass1234"})
        assert resp.status_code == 200


async def test_login_attempts_are_limited_per_ip(client, monkeypatch):
    monkeypatch.setattr(settings, "auth_login_per_ip", 3)
    for i in range(3):
        resp = await client.post(
            LOGIN, json={"email": f"nobody{i}@example.com", "password": "x"}, headers=via_proxy("203.0.113.7")
        )
        assert resp.status_code == 401

    blocked = await client.post(
        LOGIN, json={"email": "fresh@example.com", "password": "x"}, headers=via_proxy("203.0.113.7")
    )
    _assert_429(blocked, 15 * 60)

    elsewhere = await client.post(
        LOGIN, json={"email": "fresh@example.com", "password": "x"}, headers=via_proxy("203.0.113.8")
    )
    assert elsewhere.status_code == 401
    # The refused attempt was not recorded (only 3 from .7, 1 from .8)
    assert len(await _attempts(kind="login", ip="203.0.113.7")) == 3


async def test_concurrent_wrong_passwords_cannot_exceed_the_email_limit(client, make_account):
    """The email lock is held through the password check, so parallel guesses from
    many IPs are counted one by one: exactly `limit` reach bcrypt, the rest get 429."""
    await make_account("target@example.com", "right-pass")
    limit = settings.auth_login_fail_per_email

    async def guess(i: int) -> httpx.Response:
        return await client.post(
            LOGIN,
            json={"email": "target@example.com", "password": f"guess-{i}"},
            headers=via_proxy(f"198.51.100.{i + 20}"),
        )

    results = await asyncio.gather(*[guess(i) for i in range(limit + 3)])
    assert sorted(r.status_code for r in results) == [401] * limit + [429] * 3
    for r in results:
        if r.status_code == 429:
            assert "密码错误次数过多" in r.json()["detail"]
    assert len(await _attempts(kind="login", email="target@example.com", success=False)) == limit


async def test_ip_limited_requests_never_wait_on_the_email_lock(client, monkeypatch):
    """A flood refused by the IP limit must not queue on the email key, where it
    could push the account owner's own login into a lock-timeout 429."""
    monkeypatch.setattr(settings, "auth_login_per_ip", 1)
    monkeypatch.setattr(ratelimit, "LOCK_WAIT_MS", 300)
    flood_ip = via_proxy("203.0.113.60")
    first = await client.post(LOGIN, json={"email": "nobody@example.com", "password": "x"}, headers=flood_ip)
    assert first.status_code == 401

    async with AsyncSessionLocal() as holder:
        # Someone is mid-login for owner@example.com and holds its email key
        await holder.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": "auth:login-email:owner@example.com"}
        )
        flooded = await client.post(LOGIN, json={"email": "owner@example.com", "password": "x"}, headers=flood_ip)
        _assert_429(flooded, 15 * 60)
        assert "登录尝试过于频繁" in flooded.json()["detail"]

        # Control: a request that does pass the IP check does queue on the key
        queued = await client.post(
            LOGIN, json={"email": "owner@example.com", "password": "x"}, headers=via_proxy("203.0.113.61")
        )
        assert queued.status_code == 429
        assert queued.json()["detail"] == "请求过于密集，请稍后再试"
        await holder.rollback()


# ---------------------------------------------------------------- register


async def test_register_is_limited_per_ip_and_conflicts_count(client, monkeypatch):
    monkeypatch.setattr(settings, "auth_register_per_ip_per_hour", 3)
    ip = via_proxy("203.0.113.20")
    assert (
        await client.post(REGISTER, json={"email": "a@example.com", "password": "secret123"}, headers=ip)
    ).status_code == 200
    assert (
        await client.post(REGISTER, json={"email": "b@example.com", "password": "secret123"}, headers=ip)
    ).status_code == 200
    # Probing an existing email also uses up the budget
    assert (
        await client.post(REGISTER, json={"email": "a@example.com", "password": "secret123"}, headers=ip)
    ).status_code == 409

    blocked = await client.post(REGISTER, json={"email": "c@example.com", "password": "secret123"}, headers=ip)
    retry_after = _assert_429(blocked, 3600)
    assert retry_after > 3500
    async with AsyncSessionLocal() as db:
        assert await db.scalar(select(Profile.id).where(Profile.email == "c@example.com")) is None

    other_ip = await client.post(
        REGISTER, json={"email": "c@example.com", "password": "secret123"}, headers=via_proxy("203.0.113.21")
    )
    assert other_ip.status_code == 200


async def test_concurrent_registers_cannot_exceed_the_limit(client, monkeypatch):
    """The advisory lock makes count + insert atomic, as for the AI quota."""
    monkeypatch.setattr(settings, "auth_register_per_ip_per_hour", 3)

    async def register(i: int) -> httpx.Response:
        return await client.post(
            REGISTER,
            json={"email": f"burst{i}@example.com", "password": "secret123"},
            headers=via_proxy("203.0.113.30"),
        )

    results = await asyncio.gather(*[register(i) for i in range(8)])
    assert sorted(r.status_code for r in results) == [200] * 3 + [429] * 5
    async with AsyncSessionLocal() as db:
        assert await db.scalar(select(func.count()).select_from(Profile)) == 3
    assert len(await _attempts(kind="register")) == 3


# ---------------------------------------------------------------- guests


async def test_new_guest_profiles_are_limited_but_relogin_is_not(client, monkeypatch):
    monkeypatch.setattr(settings, "auth_anon_create_per_ip_per_hour", 2)
    ip = via_proxy("203.0.113.40")
    first, second = _cred(), _cred()
    assert (await client.post(ANON, json={"credentialId": first}, headers=ip)).status_code == 200
    assert (await client.post(ANON, json={"credentialId": second}, headers=ip)).status_code == 200

    blocked = await client.post(ANON, json={"credentialId": _cred()}, headers=ip)
    _assert_429(blocked, 3600)

    for _ in range(5):
        again = await client.post(ANON, json={"credentialId": first}, headers=ip)
        assert again.status_code == 200
    assert len(await _attempts(kind="anon")) == 2

    other_ip = await client.post(ANON, json={"credentialId": _cred()}, headers=via_proxy("203.0.113.41"))
    assert other_ip.status_code == 200


# ---------------------------------------------------------------- client IP


async def test_untrusted_peer_cannot_spoof_x_real_ip(monkeypatch):
    monkeypatch.setattr(settings, "auth_anon_create_per_ip_per_hour", 1)
    async with peer_client("203.0.113.50") as direct:
        ok = await direct.post(ANON, json={"credentialId": _cred()}, headers=via_proxy("192.0.2.1"))
        spoofed = await direct.post(ANON, json={"credentialId": _cred()}, headers=via_proxy("192.0.2.2"))

    assert ok.status_code == 200
    _assert_429(spoofed, 3600)
    assert [a.ip for a in await _attempts(kind="anon")] == ["203.0.113.50"]


async def test_trusted_proxy_forwards_the_real_client_ip(monkeypatch):
    monkeypatch.setattr(settings, "auth_anon_create_per_ip_per_hour", 1)
    async with peer_client("172.18.0.5") as nginx:  # Docker network address of the Nginx container
        first = await nginx.post(ANON, json={"credentialId": _cred()}, headers=via_proxy("198.51.100.9"))
        same_client = await nginx.post(ANON, json={"credentialId": _cred()}, headers=via_proxy("198.51.100.9"))
        other_client = await nginx.post(ANON, json={"credentialId": _cred()}, headers=via_proxy("198.51.100.10"))

    assert first.status_code == 200
    _assert_429(same_client, 3600)
    assert other_client.status_code == 200
    assert [a.ip for a in await _attempts(kind="anon")] == ["198.51.100.9", "198.51.100.10"]


def _request(peer: tuple[str, int] | None, headers: dict[str, str] | None = None) -> Request:
    raw = [(k.lower().encode(), v.encode()) for k, v in (headers or {}).items()]
    return Request({"type": "http", "method": "POST", "path": "/", "headers": raw, "client": peer})


def test_client_ip_rules(monkeypatch):
    assert client_ip(_request(("203.0.113.5", 1), via_proxy("1.2.3.4"))) == "203.0.113.5"
    assert client_ip(_request(("127.0.0.1", 1), via_proxy("1.2.3.4"))) == "1.2.3.4"
    assert client_ip(_request(("::1", 1), via_proxy("2001:db8::1"))) == "2001:db8::1"
    # Malformed header from a trusted proxy: fall back to the peer
    assert client_ip(_request(("10.0.0.2", 1), via_proxy("1.2.3.4, 5.6.7.8"))) == "10.0.0.2"
    assert client_ip(_request(("10.0.0.2", 1))) == "10.0.0.2"
    assert client_ip(_request(None, via_proxy("1.2.3.4"))) == "unknown"
    # Surrounding spaces are tolerated; a port is not an address
    assert client_ip(_request(("127.0.0.1", 1), via_proxy(" 1.2.3.4 "))) == "1.2.3.4"
    assert client_ip(_request(("127.0.0.1", 1), via_proxy("1.2.3.4:5678"))) == "127.0.0.1"
    # IPv4-mapped IPv6 (dual-stack listener) is unwrapped for both the proxy check and the key
    assert client_ip(_request(("::ffff:172.18.0.5", 1), via_proxy("198.51.100.9"))) == "198.51.100.9"
    assert client_ip(_request(("::ffff:203.0.113.5", 1), via_proxy("1.2.3.4"))) == "203.0.113.5"
    assert client_ip(_request(("127.0.0.1", 1), via_proxy("::ffff:198.51.100.9"))) == "198.51.100.9"

    monkeypatch.setattr(settings, "trusted_proxy_cidrs", "10.9.0.0/16")
    assert client_ip(_request(("127.0.0.1", 1), via_proxy("1.2.3.4"))) == "127.0.0.1"
    assert client_ip(_request(("10.9.3.4", 1), via_proxy("1.2.3.4"))) == "1.2.3.4"


def test_invalid_trusted_proxy_config_is_rejected_at_startup():
    with pytest.raises(ValidationError, match="TRUSTED_PROXY_CIDRS"):
        Settings(trusted_proxy_cidrs="127.0.0.1/32,not-a-network")


def test_empty_limit_env_vars_fall_back_to_defaults(monkeypatch):
    """docker-compose 以 ${VAR:-} 透传可选限额：未配置时是空串，必须回落默认值而不是解析失败"""
    monkeypatch.setenv("AUTH_LOGIN_PER_IP", "")
    monkeypatch.setenv("QUOTA_CHAT_GUEST_PER_HOUR", "")
    monkeypatch.setenv("TRUSTED_PROXY_CIDRS", "")
    monkeypatch.setenv("AUTH_REGISTER_PER_IP_PER_HOUR", "2")
    s = Settings()
    assert s.auth_login_per_ip == Settings.model_fields["auth_login_per_ip"].default
    assert s.quota_chat_guest_per_hour == Settings.model_fields["quota_chat_guest_per_hour"].default
    assert s.trusted_proxy_cidrs == Settings.model_fields["trusted_proxy_cidrs"].default
    assert s.auth_register_per_ip_per_hour == 2


# ---------------------------------------------------------------- ledger


async def test_startup_prunes_attempts_older_than_a_day():
    now = datetime.now(UTC)
    async with AsyncSessionLocal() as db:
        db.add(AuthAttempt(kind="login", ip="1.1.1.1", success=False, created_at=now - timedelta(days=2)))
        db.add(AuthAttempt(kind="login", ip="1.1.1.1", success=False, created_at=now - timedelta(hours=2)))
        await db.commit()

    assert await auth_limits.prune_old_attempts() == 1
    [kept] = await _attempts()
    assert kept.created_at > now - timedelta(days=1)
