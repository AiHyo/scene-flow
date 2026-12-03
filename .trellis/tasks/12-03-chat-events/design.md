# Design：对话结构化事件与调整卡流程校验

## 事件契约

`POST /api/v1/ai/plan/chat` 仍是 `text/event-stream`，文本仍是 OpenAI chunk：`data: {"choices":[{"delta":{"content":"…"}}]}`。

流正常结束、上游已发完全部文本后，在 `data: [DONE]` 之前追加最多一条：

```
data: {"sceneflow":{"adjust":{…AdjustCard 去掉 status…}|null,"directions":[…Direction…]}}
```

- 两者都为空时不发。
- 上游异常 / 客户端断开时不发（不能下发基于半截文本的卡片）。
- `adjust` 字段与前端 `Omit<AdjustCard,'status'>` 同形（`change / affects / keep / pending / manualWarn / plan`）；`directions` 与 `Direction` 同形。方向 id 由后端生成（uuid4 hex 前 8 位即可），前端不再 `genId`。
- 前端 `parseAdjustCard(text, sourceText)` 的第二个参数（来源文本，用于某些字段的逐字校验）在后端对应为用户本轮输入 `user_text`。实现前先读 TS 确认它的用途，Python 版保持同一语义。

## 后端

- `app/ai/chat_events.py`：`parse_adjust_card(text, source_text)`、`sanitize_adjust_plan(plan)`、`parse_suggested_directions(text)`；逐行对照 TS 移植（`shortField` 的正则、截断长度、`strArr` 分隔符都要一致）。JS 语义差异参照 `assemble.py` 已有的处理（字符串长度按 UTF-16？TS `length` 对中文与 Python `len` 一致，只有 emoji 等代理对不同——golden 样例里放一条含 emoji 的，若不一致按 JS 语义实现）。
- 包装 `open_plan_chat` 返回的流：边转发边累积 `delta.content`；收到上游 `[DONE]` 时先解析累积文本、发事件，再转发 `[DONE]`。上游未发 `[DONE]` 就结束视为中断，不发事件。
- golden：`backend/tests/golden/chat_events_cases.json` 由一个一次性 vitest 脚本用现有 TS 函数生成（与 `scene_prompt_cases.json` 同一做法，生成脚本不提交或放 `scripts/`），`tests/test_chat_events_golden.py` 比对。
- `evals/assertions.py::_check_adjust_card` 改用 `parse_adjust_card`；`ADJUST_BLOCK` 只保留给「缺少块 / 坏 JSON」的诊断信息。评测录制文件不变（提示词与请求哈希不变）。

## 前端

- `services/ai.ts` 流读取：识别 `parsed.sceneflow`，通过新回调 `onEvents?(ev)` 交给调用方；文本回调不变。
- `useAssistantChat`：流结束后用事件里的 `adjust` / `directions` 建卡，删掉对 `parseAdjustCard` / `parseSuggestedDirections` 的调用。`stripAdjustBlock` 与协议行隐藏（展示层）保留。
- 原 TS 解析函数：仅 golden 生成脚本使用后删除；`sanitizeDirection` 若 `/plan/directions` 结构化接口仍在前端使用则保留。
- `services/scheduleCheck.ts` 新增 `checkScheduleAfterAdjust(prev, next, targetMin)` → `{ items: 排序后, notes: string[] }`；`computeAdjust` 在流程变更后调用：排序结果写入，notes 并入卡片 `pending` 展示（预览阶段同一函数，保证「卡片展示 = 实际写入」）。目标时长复用 `doGenScheme` 的提取（`schemeResult.ts` 里已有，抽成共享函数）。

## 风险

- 卡片出现的时机：原来是流结束后前端解析，现在是事件到达；事件在 `[DONE]` 前，所以时机相同。
- 旧消息：历史 chatLog 里的卡片已持久化在消息上（`draftCard` / `adjustCard`），不依赖重新解析，不受影响——实现时确认。
