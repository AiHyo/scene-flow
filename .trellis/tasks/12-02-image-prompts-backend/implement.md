# Implement：识图 / 生图提示词迁到后端

1. [ ] 截获 golden：临时 vitest 文件（不提交）调用当前 `buildScenePrompt`，≥ 16 组合 → `backend/tests/golden/scene_prompt_cases.json`。
2. [ ] 后端 `prompts/image.toml` + `scene_prompt.py` + golden 测试通过。
3. [ ] 路由 `SceneSubmitIn` / `VisionRequestIn` 新契约（forbid 旧字段）+ 响应带 `prompt`；更新受影响的后端测试，新增 422 测试。
4. [ ] 前端 `sceneGen` / `api.understandImage` 改新契约，删除 `buildScenePrompt` 与识图问题；`sceneGen.test.ts` 中依赖 `buildScenePrompt` 的用例改为校验请求体。
5. [ ] README「提示词归后端所有」。
6. [ ] `pnpm lint && pnpm test && pnpm build`；`cd backend && ruff check . && ruff format --check . && pytest -q`（需 `TEST_DATABASE_URL`）。
7. [ ] 无密钥 `pnpm e2e:demo` 13/13；真实模型复测识图 + 生图。
8. [ ] 规范：`backend` / `frontend` spec 记录图像链路契约。
