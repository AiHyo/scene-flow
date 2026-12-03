# 识图 / 生图提示词迁到后端

## Goal

README 写明「提示词归后端所有：前端不再包含任何提示词」，但识图与布置生图仍由前端拼好提示词发给后端，后端原样转给付费模型：

- `POST /api/v1/ai/scene/submit` 接受任意 `prompt`（`backend/app/routers/ai.py` `SceneSubmitIn.prompt`）→ 任何登录 / 访客用户都能借本站的生图额度生成任意内容（仅受小时配额限制）。
- `POST /api/v1/ai/vision/request` 接受任意 `question`。
- 前端 `src/services/sceneGen.ts::buildScenePrompt` 约 80 行生图提示词；`src/services/api.ts::understandImage` 默认识图问题。

本任务让两条图像链路与对话链路一致：前端只发送数据，后端组装提示词。

## Requirements

- R1 `scene/submit` 请求改为：`project`（项目快照，与 `plan/*` 相同大小上限）、`options`（`style` 必填、`density` ∈ simple/medium/rich、`tags` ≤ 12 个且每个 ≤ 20 字、`extra` ≤ 300 字）、`image_list`、`resolution`、`aspect_ratio`。请求中出现 `prompt` 字段返回 422（与 `plan/*` 拒绝 `messages` / `model` 一致）。
- R2 后端按原前端规则组装生图提示词（结构保持、布置程度、主题 / 风格、当前条件、布置范围、收尾约束），模板文字放在后端模板文件中。
- R3 `vision/request` 只接受 `url`；识图问题固定在后端模板；请求中出现 `question` 返回 422。
- R4 前端删除 `buildScenePrompt` 与识图问题文本；风格仍由前端 `resolveSceneStyle` 解析后作为数据传入（同一规则还用于「要求已变化」比较，不在两层重复实现）。
- R5 `scene/submit` 响应附带后端实际使用的 `prompt`，前端照旧写入 `genTask` / `lastReq` 快照（便于排查，不再由前端生成）。
- R6 「无场地照片的氛围概念图」分支删除：前端提交前强制要求场地原图、后端要求 `image_list` 至少一项，该分支不可达。
- R7 README「提示词归后端所有」一节如实覆盖识图与生图。

## Acceptance Criteria

- [ ] golden 测试：用原 TS `buildScenePrompt` 在 vitest 中截获 ≥ 16 种组合（3 档布置程度 × 标签 / 说明有无 × 视觉主题有无 × 人数 / 地区 / 预算上限 / 预算文字 / 其他要求 / 排除 / 可复用物料），Python 组装逐字一致。
- [ ] 后端测试：`scene/submit` 带 `prompt` → 422；`vision/request` 带 `question` → 422；合法请求的任务输入记录后端组装的提示词；样例场地 / SSRF 校验行为不变。
- [ ] `git grep -n "图像编辑任务\|请详细描述这张场地照片" -- src` 无输出。
- [ ] `pnpm lint && pnpm test && pnpm build`、`ruff check && ruff format --check && pytest` 通过；无密钥 `pnpm e2e:demo` 13/13。
- [ ] 真实模型复测（CPA，隔离 live 栈）：上传场地识图成功；样例场地生图成功，效果图结构保持，`genTask.prompt` 为后端返回值。

## Out of Scope

- 生图提示词措辞调整（逐字移植，行为不变）。
- 对话提示词 `PROMPT_VERSION`：图像模板不计入其哈希，不需要重跑对话 live 评测（图像链路由 golden + 真实生图复测覆盖）。
