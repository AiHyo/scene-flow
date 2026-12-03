# 方案生成期间手改的预算上限被覆盖

## Goal

完整方案生成约 1–2 分钟。期间对话输入被锁定，但「预算与准备」里的预算上限仍可手动编辑（`BudgetModule` 同时写 `budget.limit` 与 `requirements.budget`）。生成结束时 `PlanModule.doGenScheme` 用**生成开始时的快照** `cur` 写回：

- `budget: { limit: cur.budget?.limit, … }` → 把用户刚改的上限写回旧值，`requirements.budget` 却是新值，两处不一致。
- 概览「尚待确认」用 `missingConditions(cur.requirements, cur.budget)` → 生成期间补上的条件仍被列为待确认。
- AI 未产出某类结果时的保留值（主题 / 物料 / 任务 / 文案 / 费用明细）同样取自旧快照，会撤销生成期间的手动修改。

## Requirements

- R1 生成请求仍用 `cur`（发给模型的是开始时的条件，不变）。
- R2 生成返回后，所有「保留用户现有数据」与「按条件校验 / 概览」的读取改用最新已提交的项目状态：由常驻挂载的 `useProjectPersistence` 暴露 `getLatestData()`（读其 `dataRef`），经 `ModulesPanel` 传给 `PlanModule`。
- R3 AI 产出的内容照常覆盖对应模块（方案生成本就替换流程、明细、物料、任务、文案）。

## Acceptance Criteria

- [x] 无密钥 demo 栈脚本复测：拦截 `/ai/plan/scheme` 延迟返回，期间在预算模块把上限改为 8888；完成后 `budget.limit` 与 `requirements.budget` 均为 8888，概览不把预算列为待确认。修复前同一脚本失败。
- [x] `pnpm lint && pnpm test && pnpm build` 通过；无密钥 `pnpm e2e:demo` 13/13。
- [x] 规范 `hook-guidelines.md` 补「异步任务返回后读最新状态」一条。

## Out of Scope

- 生成期间是否应锁定预算模块（锁定会妨碍用户边等边核对明细，不改）。

## 验证记录（2026-12-03）

- 复现脚本（demo 栈，`page.route` 延迟 `/ai/plan/scheme` 8 秒，期间在预算模块改上限为 8888）：
  - 修复前 4/6：上限被写回空值、需求摘要仍显示 8,888，概览「尚待确认：地区、预算」。
  - 首版修复（PlanModule 内 ref）仍 4/6：切页签时 PlanModule 已卸载，ref 冻结。
  - 改为持久化层 `getLatestData()` 后 6/6：上限 8888，概览只列「地区」。
- `pnpm lint` SUCCESS、单测 187、build 通过；无密钥 `pnpm e2e:demo` 13/13。
