# Design：认证接口限流

## 数据

`auth_attempt`：`id` bigserial、`kind` varchar(16)、`ip` varchar(64)、`email` varchar(254) null、`success` bool、`created_at` timestamptz default now()。
索引：`(kind, ip, created_at)`、`(kind, email, created_at)`。迁移 `0004_auth_attempt.py`。

## 限流原语

把 `app/ai/quota.py` 中「限时咨询锁 → 窗口计数 → 超限算 Retry-After」抽成 `app/core/ratelimit.py`：

```python
async def lock_key(db, key: str) -> None             # SET LOCAL lock_timeout + pg_advisory_xact_lock，超时 → 429
def raise_if_over(count, oldest, limit, window, message) -> None
```

`enforce_quota` 改用它，行为与测试不变。新增 `app/services/auth_limits.py`：

- `check_login(db, ip, email)`：锁 `auth:login-ip:<ip>`、`auth:login-email:<email>`（固定顺序防死锁）；IP 统计全部尝试、邮箱只统计失败。
- `check_register(db, ip)` / `check_anon_create(db, ip)`。
- `record(db, kind, ip, email, success)`：与业务写入同一事务提交。登录失败时先 `record` + `commit` 再抛 401（否则回滚丢记录）。

## 客户端 IP

`app/core/client_ip.py::client_ip(request)`：对端 `request.client.host` 属于 `settings.trusted_proxy_cidrs`（默认 `127.0.0.1/32,::1/128,172.16.0.0/12,10.0.0.0/8,192.168.0.0/16`，覆盖 Docker 网络）时取 `X-Real-IP`（Nginx 已设置），否则用对端地址。不解析 `X-Forwarded-For` 链（单层 Nginx，`X-Real-IP` 足够且不可被客户端追加）。

`docker-compose.yml` 后端端口改为 `127.0.0.1:8000:8000`：宿主机外部只能经 Nginx（8080）访问，Docker 网关地址虽在受信网段内，但外部流量无法直达后端端口。

## 配置

`settings.auth_login_fail_per_email`=5、`auth_login_per_ip`=30、`auth_login_window_minutes`=15、`auth_register_per_ip_per_hour`=5、`auth_anon_create_per_ip_per_hour`=20、`trusted_proxy_cidrs`。`.env.example` 注释说明。

## 取舍

- 继续用 Postgres 而不是 Redis：与 AI 配额一致，多实例下正确，不新增基础设施（backend-hardening 已有同一取舍）。
- 邮箱维度只计失败：攻击者无法通过反复登录自己的账号锁住别人，正确密码也被拦是为了不给暴力破解留「第 6 次猜中」的窗口。
- 访客只计新建：同一浏览器反复刷新不应被限。
