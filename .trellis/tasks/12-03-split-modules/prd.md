# 拆分 PlanModule 与 SceneModule

## Goal

`Workbench.tsx`（1923 → 442 行）与 `AiAssistant.tsx`（1709 → 221 行）已按职责拆分（README「前端结构」）。剩下两个巨型组件：

- `src/components/workbench/PlanModule.tsx` 1470 行：需求摘要抽屉、创意方向、主题、完整方案（含补条件弹窗、时长收敛、文案事实校验、概览消息）、文案、待确认恢复、流程编辑全部在一个组件里。
- `src/components/workbench/SceneModule.tsx` 1274 行：场地上传状态机、布置选项、生图提交与轮询、结果对比与下载在一个组件里。

难以评审、难以测试；`12-03-scheme-stale-limit` 的 bug 就藏在 `doGenScheme` 140 行的闭包里。

## Requirements

- R1 **搬移不改写**：行为、文案、样式、DOM 结构（含按钮名、placeholder、aria）保持不变；E2E 依赖的可见文本不变。
- R2 `PlanModule.tsx`、`SceneModule.tsx` 各自 ≤ 450 行，只负责组合：状态 hook + 区块组件。
- R3 生成逻辑进 hook（`src/hooks/`），区块 UI 进组件（`src/components/workbench/plan/`、`scene/`），无 React 依赖的计算进 `src/services/` 并补 vitest 单测。
- R4 拆分后仍满足既有规范：生成返回后读 `getLatestData()`（`hook-guidelines.md`），资源组件 props 类型显式导出。
- R5 README「前端结构」表补两行（拆分前 / 拆分后 / 拆出）。

## Acceptance Criteria

- [ ] 两个文件 ≤ 450 行；新文件无循环依赖；`pnpm lint && pnpm test && pnpm build` 通过，新增纯函数有单测。
- [ ] 无密钥演示栈：`e2e:demo` 13/13、`e2e:edit-during-gen` 6/6、`e2e:conflict` 13/13、路由冒烟通过。
- [ ] 真实模型隔离栈：识图复测 3/3、全流程复测 17/17（覆盖方案生成、预算同步、生图）。
- [ ] CI 三个任务（含 E2E）通过。

## Out of Scope

- 功能改动、文案调整、视觉改版。
- `BudgetModule.tsx`（661 行）：本次不拆。
