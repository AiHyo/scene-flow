# Implement：认证接口限流

1. [x] `app/core/ratelimit.py` 抽出原语，`enforce_quota` 改用；既有配额测试保持通过。
2. [x] 模型 + 迁移 `0004_auth_attempt.py`（升级 / 降级）；启动时清理 1 天前记录。
3. [x] `client_ip` + 配置项 + `.env.example`。
4. [x] `auth_limits` 接入 `auth_service`（login / register / anon 新建）。
5. [x] 测试：PRD 验收全部场景（含并发、受信代理）。
6. [x] `docker-compose.yml` 后端端口绑定 127.0.0.1；前端 429 提示核对。
7. [x] README 工程要点表；规范 `backend/conventions.md` 或 `ai-orchestration.md` 记录限流约定。
8. [x] 门禁：ruff + pytest（`TEST_DATABASE_URL` 指向 55432 临时库）、前端 lint/test/build、无密钥 `pnpm e2e:demo`。

## 验证记录（2026-12-02）

- 后端 ruff 通过、pytest 295（新增 13 条，含并发注册 / 并发猜密码、受信代理与伪造 `X-Real-IP`、IPv4 映射地址）；前端 lint、单测 187、build 通过（前端无改动：`AuthDialog` 已显示后端 `detail`）。
- 迁移 0004：在临时库 downgrade → upgrade 通过，`alembic check` 无差异。
- 变异验证：去掉 401 前提交、去掉注册咨询锁、信任所有对端、先拿邮箱锁再查 IP、去掉映射地址换算，各自对应的测试失败。
- `trellis-check` 修复：IP 已超限的请求不再排队等邮箱锁（否则可借此把账号主人的正确登录挤到锁超时 429）；`::ffff:` 映射地址换算为 IPv4。
- 无密钥 `pnpm e2e:demo`：13 / 13。
- 隔离 Docker 栈经 Nginx 实测：同一邮箱错 5 次后第 6 次与正确密码均 429（`Retry-After: 900`、「请 15 分钟后再试」），其他账号正常；客户端伪造的 `X-Real-IP` 被 Nginx 覆盖，账本记录真实对端。
- 已知取舍（写入规范）：持续每窗口猜 5 次可让账号保持锁定；Docker 栈中 `AUTH_*` 与既有 `QUOTA_*` 一样未经 compose 透传。
