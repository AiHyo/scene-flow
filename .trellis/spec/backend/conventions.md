# Backend Conventions

## Errors

- Raise subclasses of `app.core.errors.AppError` (`BadRequest`, `Unauthorized`, `Forbidden`, `NotFound`, `Conflict`, `PayloadTooLarge`, `RateLimited`, `UpstreamError`, `ServiceMisconfigured`). One handler in `main.py` renders `{"detail": message, "code": code, ...extra}`.
- Keep the `detail` key: the frontend displays it (`src/lib/apiClient.ts`), and `ApiError.body` exposes the rest (e.g. `currentVersion` on 409).
- **Never forward an upstream status code.** Provider failures become `UpstreamError` (502). A provider's 401 must not look like the user's session expiring.
- Missing server configuration (no API key) is `ServiceMisconfigured` (503), checked before any work starts.
- Unhandled exceptions are caught by `RequestIdMiddleware` and become a 500 with `requestId`; internals are only logged.

## Request IDs and logging

- `X-Request-ID` is read (if well-formed) or generated, stored in a contextvar, echoed on the response, and added to every log line.
- Background work started by `TaskRunner` inherits the submitting request's id.

## Outbound HTTP

- Use the shared client from `core.http.get_http_client()` and pass a per-call `timeout=`. Do not create `httpx.AsyncClient` per request.
- Catch `httpx.RequestError` and raise `UpstreamError` with a short, non-sensitive message.

## Storage

- Business code depends on `app.storage.base.ObjectStorage` via `app.storage.get_storage()`, never on boto3 directly.
- Helpers: `upload(storage, data, folder, ext, content_type)`, `public_url(storage, key)`, `key_from_url(storage, url)`, `delete_by_urls(storage, urls)`.
- `key_from_url` requires scheme, host **and** bucket prefix to match the configured public URL; look-alike hosts and `..` segments return `None`.
- User uploads may only go to `avatar | plaza | venue`; `generated/` and `samples/` are written by the backend only. Uploads are size-limited by reading at most `MAX + 1` bytes and must pass a magic-byte check that matches the declared type.

## Image references (SSRF guard)

- **The server never fetches a URL the client supplied.** Every user-referenced image goes through `app.ai.image_refs`:
  - `validate_image_ref(ref)` → object key, or `BadRequest`. Call it at submit time, before creating any task.
  - `resolve_image_ref(ref)` → bytes read through the storage client.
- Accepted references: public URLs of objects in our bucket, and the paths in `SAMPLE_VENUES` (kept in sync with `src/data/venueSamples.ts`), which are seeded into `samples/` at startup.
- Providers that fetch images themselves (Kling) receive only `public_url(storage, key)` of validated keys.
- Result URLs returned *by a provider* may be downloaded; that is not user input.

## AI tasks and quota

- Every AI call writes an `ai_task` row (`kind`: chat | vision | scene). The row is both the async task state and the usage ledger for rate limiting.
- Order inside a request: config check → validate refs → `enforce_quota` → create row → `commit` → `runner.submit`. Commit before submitting: background work uses its own session and must see the row.
- `enforce_quota` takes a per-(user, kind) advisory lock via `core.ratelimit.lock_key` (`SET LOCAL lock_timeout`), so count + insert is atomic and a waiting request gives up with 429 instead of hanging.
- If a provider call that happens inside the request fails (Kling submit), let the transaction roll back: no row, no quota consumed.
- Query endpoints look tasks up by `id + owner_id + kind`; anything else is a uniform 404.
- Keep frontend contracts stable: vision `retCode` (0 / 1 / -1), scene `task_status` (`succeed` / `failed` / other = keep polling).

## Rate limiting primitive

- `app.core.ratelimit`: `lock_key(db, key, wait_ms=...)` (`SET LOCAL lock_timeout` + `pg_advisory_xact_lock(hashtext(key))`, timeout → 429 `retry_after=1`) and `raise_if_over(count, oldest, limit=, window=, message=)` (Retry-After = time until the oldest event in the window expires).
- Both the AI quota and the auth limits use it. Ledgers are Postgres tables (`ai_task`, `auth_attempt`), never Redis or process memory, so limits hold across instances.
- When a request needs several locks, always take them in the same order (login: IP key, then email key). Login checks the IP count *before* taking the email lock, so a flood refused by the IP limit never queues on the email key (where it could push the owner's own login into a lock-timeout 429). The email lock is then held through bcrypt until commit, which keeps the failure count exact under parallel guesses (tested: `limit + 3` parallel wrong passwords → exactly `limit` 401s).

## Auth rate limits

From task `12-02-auth-rate-limit`. Service: `app/services/auth_limits.py`; ledger `auth_attempt(kind, ip, email, success, created_at)`.

| Endpoint | Key | Counts | Default |
|---|---|---|---|
| `/auth/login` | `auth:login-ip:<ip>` | all attempts | 30 / 15 min (`AUTH_LOGIN_PER_IP`) |
| `/auth/login` | `auth:login-email:<email>` | **failures only**, any IP | 5 / 15 min (`AUTH_LOGIN_FAIL_PER_EMAIL`) |
| `/auth/register` | `auth:register-ip:<ip>` | all attempts, including "email already registered" | 5 / hour |
| `/auth/anon` | `auth:anon-ip:<ip>` | **new** guest profiles only | 20 / hour |

- The check runs before the password check or any write; over the limit → `RateLimited` (429, `Retry-After`, readable wait time in `detail`). Refused attempts are not recorded, so refused requests never extend a lock. Known, accepted limit of any per-account failure lock: an attacker who sends one wrong password whenever a slot frees up keeps the account locked (while getting only 5 guesses per window); countermeasures such as CAPTCHA or trusted-device exemptions are out of scope.
- Once the email limit is hit, the correct password is refused too (no "sixth guess"). Successful logins never count against the email, so nobody can lock out an account by logging into their own.
- A failed attempt must be `record`ed **and committed before raising** (401 / 409); raising rolls the transaction back and would drop the record.
- Re-login with an existing guest credential is never counted or limited.
- Ledger rows older than one day are deleted at startup (`prune_old_attempts`).

## Client IP

- Use `app.core.client_ip.client_ip(request)`, never `request.client.host` or headers directly.
- `X-Real-IP` (set by Nginx) is used only when the direct peer is in `TRUSTED_PROXY_CIDRS` (default: loopback and private ranges, which covers the Docker network); otherwise the peer address. IPv4-mapped IPv6 (`::ffff:a.b.c.d`) is unwrapped to IPv4 for both the proxy check and the key. Malformed values (including `ip:port`) fall back to the peer. `X-Forwarded-For` is not parsed. IPv6 clients are keyed per address, not per /64 (Nginx listens on IPv4 only).
- This is only safe because the backend port is published on `127.0.0.1` only (`docker-compose.yml`): external clients must go through Nginx.
- Tests: the default test client's peer is `127.0.0.1` (trusted), so send `X-Real-IP` to simulate client IPs; use `httpx.ASGITransport(app=app, client=(host, port))` for an untrusted peer.

## Optimistic locking (projects)

- `project.version` increments on every update. When the client sends `expectedVersion`, the check and the write happen in one statement: `UPDATE ... WHERE id = ? AND owner_id = ? AND version = ? RETURNING version`. No row → 409 `version_conflict` with `currentVersion`.
- Determine 404 / 403 before the conditional update so a conflict is never confused with a permission error.
- Omitting `expectedVersion` means an unconditional write that still bumps the version (used by simple renames).

## Configuration

- `APP_ENV=dev` (default) allows the built-in JWT secret so the project runs right after cloning. `APP_ENV=prod` refuses to start with a missing, known-example or shorter-than-32-character `JWT_SECRET`.
- CORS is an explicit allow-list (`CORS_ORIGINS`) with `allow_credentials=False`; the frontend uses bearer tokens, not cookies.
- **Defaults live only in `app/core/config.py`.** `Settings` uses `env_ignore_empty=True`, so an empty value counts as unset.
  - `docker-compose.yml` passes optional tuning variables as `${VAR:-}` (the `QUOTA_*`, `AUTH_*` and `TRUSTED_PROXY_CIDRS` settings). When the variable is unset the container receives an empty string and the default from `config.py` applies.
  - Don't repeat the default in compose: two copies drift apart. Without `env_ignore_empty`, an empty string makes `int` settings fail to parse at startup.
  - `tests/test_auth_limits.py::test_empty_limit_env_vars_fall_back_to_defaults` covers this behaviour.
