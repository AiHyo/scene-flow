# 前端结构与 UI 细节打磨

> 原「前端性能与 UI 细节打磨」。性能部分（原 P1~P3）已由 `12-01-frontend-perf` 完成并归档；本任务负责 P4 组件拆分和 U1~U4 UI 细节。
> 2026-12-01 用户授权「做完之后允许下一步」：本任务按 design / implement 直接实施，只有 U4（导航合并）这类产品决策需要用户确认。

## Goal

把两个巨型组件拆到可读、可讲解的规模，行为不变；修正截图审查中发现的 UI 细节。

## Baseline（2026-12-01，`main` = `90ba025`）

- `src/pages/Workbench.tsx` 1923 行：28 useState / 15 useEffect / 31 useCallback / 17 useRef。
- `src/components/workbench/AiAssistant.tsx` 1709 行：14 useState / 5 useEffect / 11 useRef，文件内含 `DraftCardView` / `AdjustCardView` 两个子组件。
- 首页截图（1440×900）：悬浮小猫游走到右侧时遮挡分幕进度点；副标题末尾「整。」单独成行。
- 首页桌面端由 GSAP Observer 接管滚轮，共 5 拍，没有显式的「跳过」入口（键盘 End 可以跳到末拍，但用户不知道）。移动端和 `prefers-reduced-motion` 已降级为自然堆叠。
- 安全网：`pnpm e2e:demo`（13 项，覆盖工作台对话、方向、方案、主题、文案、调整卡、样例生图），`pnpm e2e:conflict`（多窗口版本冲突两种选择），`pnpm e2e:routes`。

## Requirements

### P4 组件拆分（行为不变）
- `Workbench.tsx` 按职责拆为 hooks、纯函数模块和子组件：持久化与版本冲突、对话记录、调整卡写入、面板宽度、页面布局。
- `AiAssistant.tsx` 拆出对话主流程 hook、意图识别等纯函数、消息卡片子组件。
- 不改变任何对外行为：保存节奏（800ms 防抖 + 关键变更立即落库 + 串行队列）、乐观锁冲突交互、任务锁、对话协议解析结果。
- 请求缓存层：不引入（理由见 design）。

### UI/UX
- U1 首页桌面端提供「跳过动画」入口，一次操作直达末拍（CTA 与页脚）；触控板、键盘、移动端与减少动效的路径都可用。
- U2 悬浮小猫：在已有吉祥物插画的页面（活动广场侧栏）隐藏；在首页不遮挡右侧进度点。
- U3 标题使用 `text-wrap: balance`，正文段落使用 `text-wrap: pretty`，消除孤字换行。首页标题第二行的缩进是刻意的错位排版（`md:motion-safe:pl-[2.2vw]`），保留。
- U4 导航收敛：合并「找灵感 / 案例探索」与否、「AI 共策」用语统一，**需用户确认**；未确认前不改。

## Acceptance Criteria

- [x] `Workbench.tsx` 与 `AiAssistant.tsx` 单文件均 < 600 行；拆出的每个文件也 < 600 行。（1923→442、1709→221；拆出文件最大 534 行）
- [x] 行为不变：`pnpm e2e:demo` 13/13、`pnpm e2e:conflict` 13/13、`pnpm e2e:routes` 通过；`pnpm lint` 通过；新增 `pnpm test` 65 条。
- [x] 首页桌面端 1 次点击即到达末拍；键盘 End、移动端堆叠、减少动效路径不受影响。（「跳过动画」复用 End 的 `goToStep(4)`，只在 `md:motion-safe` 显示）
- [x] 桌面与 390px 移动端截图复核：小猫不遮挡首页进度点、活动广场不出现两只猫；首页副标题无孤字换行。（实施中改为首页不显示小猫：左侧通道会挤到首屏 CTA）
- [x] 首屏体积不回退（`pnpm size` JS gzip 180.5 kB、CSS gzip 58.6 kB）。

## Outcome

- U4：用户确认保持「找灵感 / 案例探索」两个入口；入口与按钮统一为「AI 共策 / 开始 AI 共策」，说明文字用「与 AI 共同策划」。
- 补单测时发现并修复 3 个既有问题（与拆分分开提交，均带回归用例）：
  - 「只改配色，其余不变」清空主题 / 场景 / 文案（`adjustApply`）。
  - 配色幂等判断文案三项误用 `||`。
  - 正反问「能不能 / 要不要」被识别为否定（`facts.classifyUserIntent`）。
- 删除无引用的 `SCENE_GEN_RE` / `SCHEME_GEN_RE` / `NEG_GEN_RE`。
- 仍 > 600 行、可后续拆分：`PlanModule.tsx` 1473、`SceneModule.tsx` 1339、`ScrollShowcase.tsx` 955。
