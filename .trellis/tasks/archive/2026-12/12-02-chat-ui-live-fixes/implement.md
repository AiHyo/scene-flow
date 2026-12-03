# Implement：AI 共策真实模型走查修复

每步完成后跑 `pnpm lint && pnpm test`，通过后单独提交。

1. [x] F1 `sanitizeReply` 抽到 `chatIntent.ts` 并在 `useAssistantChat` 使用；单测：段落 + 表格 + 3 条建议方向 → 换行保留、解析 3 个方向、展示隐藏协议行。
2. [x] F2 `facts.ts`：`normalizeCnNumerals`、`BUDGET_RE` 连接短语白名单与千 / k / w 单位、人数中文数字、`DATE_RE` 组合周几；单测用 PRD 抽取用例表 + 既有用例。
3. [x] F3 `factsMerge.ts` 纯函数 + 单测；`useChatWriteback.syncConditions` 与 `PlanStart` 改用它。
4. [x] F4 `resolveSceneStyle` + 单测；`sceneGen` / `useChatActions` / `SceneModule` 比较改用；删除 `SceneModule.buildPrompt`。
5. [x] F5 `missingConditions` 纯函数；`applySuppAndGen` → `doGenScheme` 传入最新条件。
6. [x] F6 删除效果图前端转存与过时提示。
7. [x] 全量：`pnpm lint && pnpm test && pnpm build`。
8. [x] 无密钥栈 `pnpm e2e:demo`（`e2e/demo-flow.mjs` 头部命令）13/13。
9. [x] 用本分支重建本地 Docker 栈（live 模式），按 2026-12-02 走查步骤复测 PRD 中的真实模型验收项，记录结果到本文件末尾。
10. [x] 规范：`.trellis/spec/frontend` 补充「模型输出清理不得压换行」「事实写入只走 mergeFacts」「风格只走 resolveSceneStyle」。

回滚点：每步一个提交（实际按「对话与条件」「场景布置」「规范」「任务」四个提交分组：F1/F2/F3/F5 改动交织在同几个文件中）。

## 验证记录（2026-12-02）

- 单测 184 / 184；`pnpm lint` SUCCESS；`pnpm build` 通过。
- `trellis-check`：另修 `facts.ts` 5 处既有抽取问题（千分位逗号被拆成子句 → 「预算3,000元」得 3；冒号；区间取上限；「人数上限30人」误作预算；人均金额），`doGenScheme` 参数改名 `latestConds` 避免遮蔽 prop。
- 无密钥隔离栈 `pnpm e2e:demo`：13 / 13。
- 真实模型复测脚本（CPA，隔离 live 栈 `sf-e2e`，16 项断言，读项目数据而非页面文字）：
  - 修复前（main@9929403，本地 :8080）：6 / 16（反例对照，证明断言能失败）。
  - 修复后首轮：15 / 16，暴露 R9（对话改已确认预算被挡下）。
  - R9 修复后：16 / 16。截图核对：首条回复段落 + 表格 + 推荐段排版完整、协议行隐藏、3 张方向卡；当前条件含人数 / 预算上限 / 北京；改 8000 后预算进度 ¥5,900 / 74%。
  - 生图风格来源变更后真实生图正常（约 35 s），`afterUrl` 为 `/media/generated/*.webp`，无 `media/upload`，无「旧布置要求」误报。

## 后续（不在本任务）

- 结构化事件流（调整卡与文字不一致、正则抽取的根本解法）。
- 调整卡应用时的时长 / 总时长 / 排序校验。
- 生图提示词迁到后端（`sceneGen.buildScenePrompt` 仍在前端）。
- 方案生成 1–2 分钟期间用户在对话里改条件，结束时的写回会覆盖它（`doGenScheme` 以开始时的 `cur` 写回）。
- 对话中的 0 元预算（「预算为零」）仍不抽取（`n > 0`）；`parseBudgetLimit('1万左右')` 读作硬上限。
