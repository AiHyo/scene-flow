# Implement：认证接口限流

1. [ ] `app/core/ratelimit.py` 抽出原语，`enforce_quota` 改用；既有配额测试保持通过。
2. [ ] 模型 + 迁移 `0004_auth_attempt.py`（升级 / 降级）；启动时清理 1 天前记录。
3. [ ] `client_ip` + 配置项 + `.env.example`。
4. [ ] `auth_limits` 接入 `auth_service`（login / register / anon 新建）。
5. [ ] 测试：PRD 验收全部场景（含并发、受信代理）。
6. [ ] `docker-compose.yml` 后端端口绑定 127.0.0.1；前端 429 提示核对。
7. [ ] README 工程要点表；规范 `backend/conventions.md` 或 `ai-orchestration.md` 记录限流约定。
8. [ ] 门禁：ruff + pytest（`TEST_DATABASE_URL` 指向 55432 临时库）、前端 lint/test/build、无密钥 `pnpm e2e:demo`。
