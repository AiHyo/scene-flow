# Design：拆分 PlanModule 与 SceneModule

沿用 Workbench / AiAssistant 拆分的做法（见 `.trellis/spec/frontend/` 与 README「前端结构」）：先搬纯计算到 services（可单测），再把有状态的生成流程搬进 hook，最后把 JSX 区块搬成组件；每一步都跑门禁。

## PlanModule

目标形状（名称可按实际调整，职责边界不变）：

| 新文件 | 内容 |
|---|---|
| `services/schemeResult.ts` | `doGenScheme` 返回后的纯计算：时长收敛（`fitScheduleDur` 调用与提示文案）、文案时间同步与事实 / 日期校验、概览消息六行拼装（流程 / 费用 / 物料 / 任务 / 文案 / 待确认） |
| `hooks/usePlanGeneration.ts` | `genLoading`、方向 / 主题 / 完整方案 / 文案的 `doGen*` 与 `try*` 入口、确认弹窗状态、补条件弹窗状态与 `applySuppAndGen`、待确认恢复、各 `*Signal` 触发 effect |
| `hooks/useRequirementsEditor.ts` | 需求抽屉草稿、`setReqRV` / `setDraftRV` / `saveReqDrawer` / `adoptReq`、预算上限同步 |
| `plan/RequirementsCard.tsx`、`plan/RequirementsDrawer.tsx` | 常驻需求条与编辑抽屉 |
| `plan/DirectionsSection.tsx`、`plan/ThemeSection.tsx`、`plan/ScheduleSection.tsx`、`plan/CopiesSection.tsx` | 各区块 UI |
| `plan/SupplementDialog.tsx`、`plan/PlanConfirmDialog.tsx` | 弹窗 |

`PlanModule` 保留：props 解构、`secOpen` / `toggleSec`、调用两个 hook、渲染区块。

## SceneModule

| 新文件 | 内容 |
|---|---|
| `hooks/useVenueUpload.ts` | 四态上传状态机（失败保留文件可重试、成功才绑定场地） |
| `hooks/useSceneGeneration.ts` | 提交 / 轮询 / 结果写回、`genSignal` 触发、旧要求判定 |
| `scene/VenueSection.tsx`、`scene/SceneOptionsForm.tsx`、`scene/SceneResult.tsx` | 场地、选项（风格 / 密度 / 元素标签 / 补充说明）、结果对比与下载 |

## 约束

- 闭包语义：搬进 hook 后，异步函数仍按原样在返回后通过 `getLatestData()` 读最新状态；不要把 `data` 存进 ref 代替（Tabs 卸载问题）。
- 依赖方向：`components/workbench/plan|scene/*` → `hooks/*` → `services/*`；services 不 import React 或组件。
- 每个 hook 返回对象的类型显式导出（`ReturnType` 也可），组件 props 用该类型的 `Pick`，避免重复声明。

## 验证

门禁 + 演示栈四个 E2E + 真实模型复测（`live-retest.mjs` 17 项、`vision-retest.mjs` 3 项）。拆分只搬代码，真实模型复测用于确认生成链路的闭包与写回没有在搬移中走样。
