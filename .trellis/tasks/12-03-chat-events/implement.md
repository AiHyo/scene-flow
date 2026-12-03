# Implement：对话结构化事件与调整卡流程校验

1. [x] 读 TS 解析函数与调用点；确认历史卡片持久化方式与 `sourceText` 语义。
2. [x] golden 生成脚本（vitest，调用现有 TS）→ `backend/tests/golden/chat_events_cases.json`（≥ 20 条）。
3. [x] `app/ai/chat_events.py` + golden 测试逐字一致。
4. [x] 流包装：累积文本、`[DONE]` 前发事件、中断不发；mock provider 同路径；后端测试。
5. [x] `evals/assertions.py` 改用共享解析器；`uv run python -m evals.run`（回放）通过。
6. [x] 前端：`ai.ts` 事件回调、`useAssistantChat` 以事件建卡、删除不再使用的 TS 解析；单测。
7. [x] `checkScheduleAfterAdjust` + `computeAdjust` 接入 + 单测（排序 / 缺时长 / 重叠 / 超总时长）。
8. [x] 规范：`backend/ai-orchestration.md` 事件契约；`frontend/ai-output-and-facts.md` 解析归属。
9. [x] 门禁 + 演示栈四组 E2E。
10. [x] 真实模型复测（主会话）：全流程 17/17 + 「加 15 分钟抽奖环节放在茶歇后」。

门禁：前端 `pnpm lint && pnpm test && pnpm build`；后端 `cd backend && uv run --no-sync ruff check . && uv run --no-sync ruff format --check . && TEST_DATABASE_URL=postgresql+asyncpg://sceneflow:sceneflow_test@127.0.0.1:55432/sceneflow_test uv run --no-sync pytest -q`（临时库 55432，绝不用 5432）。

## 验证记录（2026-12-03）

- 后端 ruff 通过、pytest 357（golden 39 条 + 流包装 / 断开 / 超限 / 中断测试）；前端 lint SUCCESS、单测 266、build 通过。
- `trellis-check`：3000 条随机输入差分测试 Python 移植与原 TS，0 不一致；修复客户端断开未关闭上游（既有问题）、缓冲无上限、无可读开始时间的新环节被静默排到末尾、重试清空流程提示。
- 评测回放通过；新旧 `_check_adjust_card` 对录制输出结果相同，无需重录。
- 无密钥演示栈：`e2e:demo` 13/13（方向卡与调整卡均来自事件）、`e2e:edit-during-gen` 6/6、`e2e:conflict` 13/13、路由冒烟无错误。
- 真实模型隔离栈（CPA）：全流程 17/17（改动前后各一次）；「加 15 分钟抽奖放在茶歇后」两次运行：事件在 `[DONE]` 前到达、调整卡由事件生成、位置正确、流程按时间排序；两次模型都在 `scheduleAdd` 里把时长留空、开始时间与茶歇重叠，卡片「尚需确认」均显示程序检出的「新增环节「抽奖」时长待定」与重叠提示（此前会被静默写入）。
- 后续：提示词要求 `scheduleAdd` 必须带时长、挤占相邻环节时同步 `schedulePatch`（改提示词需真实模型评测，单独任务）。
