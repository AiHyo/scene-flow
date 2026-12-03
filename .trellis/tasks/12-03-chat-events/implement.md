# Implement：对话结构化事件与调整卡流程校验

1. [ ] 读 TS 解析函数与调用点；确认历史卡片持久化方式与 `sourceText` 语义。
2. [ ] golden 生成脚本（vitest，调用现有 TS）→ `backend/tests/golden/chat_events_cases.json`（≥ 20 条）。
3. [ ] `app/ai/chat_events.py` + golden 测试逐字一致。
4. [ ] 流包装：累积文本、`[DONE]` 前发事件、中断不发；mock provider 同路径；后端测试。
5. [ ] `evals/assertions.py` 改用共享解析器；`uv run python -m evals.run`（回放）通过。
6. [ ] 前端：`ai.ts` 事件回调、`useAssistantChat` 以事件建卡、删除不再使用的 TS 解析；单测。
7. [ ] `checkScheduleAfterAdjust` + `computeAdjust` 接入 + 单测（排序 / 缺时长 / 重叠 / 超总时长）。
8. [ ] 规范：`backend/ai-orchestration.md` 事件契约；`frontend/ai-output-and-facts.md` 解析归属。
9. [ ] 门禁 + 演示栈四组 E2E。
10. [ ] 真实模型复测（主会话）：全流程 17/17 + 「加 15 分钟抽奖环节放在茶歇后」。

门禁：前端 `pnpm lint && pnpm test && pnpm build`；后端 `cd backend && uv run --no-sync ruff check . && uv run --no-sync ruff format --check . && TEST_DATABASE_URL=postgresql+asyncpg://sceneflow:sceneflow_test@127.0.0.1:55432/sceneflow_test uv run --no-sync pytest -q`（临时库 55432，绝不用 5432）。
