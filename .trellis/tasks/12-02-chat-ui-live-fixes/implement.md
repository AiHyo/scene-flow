# Implement：AI 共策真实模型走查修复

每步完成后跑 `pnpm lint && pnpm test`，通过后单独提交。

1. [ ] F1 `sanitizeReply` 抽到 `chatIntent.ts` 并在 `useAssistantChat` 使用；单测：段落 + 表格 + 3 条建议方向 → 换行保留、解析 3 个方向、展示隐藏协议行。
2. [ ] F2 `facts.ts`：`normalizeCnNumerals`、`BUDGET_RE` 连接短语白名单与千 / k / w 单位、人数中文数字、`DATE_RE` 组合周几；单测用 PRD 抽取用例表 + 既有用例。
3. [ ] F3 `factsMerge.ts` 纯函数 + 单测；`useChatWriteback.syncConditions` 与 `PlanStart` 改用它。
4. [ ] F4 `resolveSceneStyle` + 单测；`sceneGen` / `useChatActions` / `SceneModule` 比较改用；删除 `SceneModule.buildPrompt`。
5. [ ] F5 `missingConditions` 纯函数；`applySuppAndGen` → `doGenScheme` 传入最新条件。
6. [ ] F6 删除效果图前端转存与过时提示。
7. [ ] 全量：`pnpm lint && pnpm test && pnpm build`。
8. [ ] 无密钥栈 `pnpm e2e:demo`（`e2e/demo-flow.mjs` 头部命令）13/13。
9. [ ] 用本分支重建本地 Docker 栈（live 模式），按 2026-12-02 走查步骤复测 PRD 中的真实模型验收项，记录结果到本文件末尾。
10. [ ] 规范：`.trellis/spec/frontend` 补充「模型输出清理不得压换行」「事实写入只走 mergeFacts」「风格只走 resolveSceneStyle」。

回滚点：每步一个提交。
