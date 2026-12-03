# Implement：识图 / 生图提示词迁到后端

1. [x] 截获 golden：临时 vitest 文件（不提交）调用当前 `buildScenePrompt`，≥ 16 组合 → `backend/tests/golden/scene_prompt_cases.json`。
2. [x] 后端 `prompts/image.toml` + `scene_prompt.py` + golden 测试通过。
3. [x] 路由 `SceneSubmitIn` / `VisionRequestIn` 新契约（forbid 旧字段）+ 响应带 `prompt`；更新受影响的后端测试，新增 422 测试。
4. [x] 前端 `sceneGen` / `api.understandImage` 改新契约，删除 `buildScenePrompt` 与识图问题；`sceneGen.test.ts` 中依赖 `buildScenePrompt` 的用例改为校验请求体。
5. [x] README「提示词归后端所有」。
6. [x] `pnpm lint && pnpm test && pnpm build`；`cd backend && ruff check . && ruff format --check . && pytest -q`（需 `TEST_DATABASE_URL`）。
7. [x] 无密钥 `pnpm e2e:demo` 13/13；真实模型复测识图 + 生图。
8. [x] 规范：`backend` / `frontend` spec 记录图像链路契约。

## 验证记录（2026-12-02）

- 前端单测 187、`pnpm lint` SUCCESS、`pnpm build` 通过；后端 ruff 通过、pytest 282（含 26 条 golden、10 条拒收客户端提示词 / 越界选项、项目字段截断、JS 假值语义）。
- golden 截获于 `b4a1534`（改动前），Python 组装逐字一致。
- `trellis-check`：补项目字段截断（原仅 256 KB 总量限制，可在 `requirements.avoid` 塞整段替换提示词）；主会话补纯空白 `style` → 422。
- 无密钥 `pnpm e2e:demo`：13 / 13。
- 真实模型（CPA，隔离 live 栈）：
  - 识图 3 / 3：入口页上传中式庭院照片，请求体只有 `url`，首条消息带后端识图描述（「白墙灰瓦的中式院落……左侧是有顶的木柱走廊」）。
  - 全流程 17 / 17（含上一任务的 16 项 + `lastReq.prompt` 为后端组装）。效果图截图核对：墙面、门、立柱、窗保持，新增围坐桌 / 灯串 / 气球，风格取视觉主题「茶歇自由聊」。
