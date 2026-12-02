# 前端结构与 UI 细节：技术方案

## 1. 拆分原则

1. **按职责移动，不改写逻辑。** 代码原样搬到新文件，改动只限于参数和返回值的接线。不顺手优化，不改注释以外的行为。
2. **纯逻辑先抽成纯函数。** 不依赖 React 的部分（调整卡合并、配色词替换、意图正则、协议行解析）移到 `src/services/`，并补 vitest 单测。它们是最容易回归、也最值得讲解的业务规则。
3. **有状态逻辑抽成 hook。** 一个 hook 对应一个关注点，返回对象形状保持稳定，组件只做组合与渲染。
4. **每一步都能单独验证、单独回退。** 每拆一块就跑 `pnpm lint`；Workbench 与 AiAssistant 各自完成后，在隔离 Docker 全栈中跑 e2e。

## 2. Workbench 拆分

| 新位置 | 内容（原行号） | 说明 |
|---|---|---|
| `src/hooks/useProjectPersistence.ts` | 加载、串行持久化队列、`scheduleSave` / `patch` / `patchNow`、版本冲突两种处理、离开前保存（≈263–540） | 最关键的一块：800ms 防抖、关键变更立即落库、串行队列、`versionRef` 乐观锁、冲突期间暂停写服务端，全部原样保留。`dataRef` 等「最新快照 ref」随 hook 一起移动，注释里记录的坑（闭包旧快照覆盖 AI 回复）同样保留 |
| `src/hooks/useChatLog.ts` | `appendChat` / `patchChat` / `updateChat`、首次欢迎消息（≈541–618） | 依赖持久化 hook 提供的 `setData` 与 `patchNow` |
| `src/services/adjustApply.ts` | `syncColorWords`、`collectUndone`、范围校验，以及 `applyAdjust` 中不依赖 React 的合并与校验部分（≈937–1342） | 输入 `(data, card, …)`，输出 `{ next, failed, undone }` 之类的纯结果；组件里的 `applyAdjust` 只负责调用、写状态和记录对话。补单测 |
| `src/hooks/usePanelWidth.ts` | 成果栏宽度、拖拽、窗口收敛（≈81–131） | |
| `src/hooks/useChatActions.ts`（名称可调整） | 对话触发的方案 / 主题 / 文案 / 生图与跳转（≈619–936、1342–1494） | 体量大时可以再按「生成类」「写回类」分为两个 hook |
| `src/components/workbench/ModulesPanel.tsx`、`WorkbenchHeader.tsx` 等 | 成果栏页签内容（≈1503–1610）、顶栏与布局 JSX（≈1610–1923） | 纯展示，props 直传 |

`Workbench.tsx` 只保留路由参数、hook 组合和顶层布局，目标 < 600 行。

## 3. AiAssistant 拆分

| 新位置 | 内容 |
|---|---|
| `src/services/chatIntent.ts` | `RESOURCE_HINT_RE` / `SCENE_GEN_RE` / `SCHEME_GEN_RE` / `NEG_GEN_RE`、`stripProtocolLines`、`parseInspirationRefs` 等常量与纯函数（≈61–126）。补单测，覆盖正反例 |
| `src/components/workbench/assistant/DraftCardView.tsx`、`AdjustCardView.tsx` | 文件内已有的两个子组件（≈1356–1709），原样移出 |
| `src/hooks/useAssistantChat.ts` | `respond` / `send` / `handleAdjust` 与相关 ref、状态（≈218–333、424–768） |
| `src/components/workbench/assistant/*` | 主 JSX（≈769–1355）按区域拆：消息列表与单条消息、场景卡、输入栏 |

## 4. 不引入请求缓存层

原 PRD 提到「服务端状态引入请求缓存层」。评估后不引入（如 TanStack Query），原因：

- 工作台的服务端状态只有一个项目文档，写入路径是自定义的「防抖 + 串行队列 + 乐观锁 + 冲突弹窗 + 本地草稿备份」，这正是它的核心工程点。缓存库解决的是「多处读取同一份数据、自动重新验证」，这里用不上；强行套用，要么把写入语义改坏，要么只剩一层包装。
- 其余列表（最近活动、广场）一次性读取，没有共享或失效需求。

拆分后，持久化逻辑集中在 `useProjectPersistence` 一个文件里，可读性的收益已经达到。

## 5. 前端单测接入 CI

- `package.json` 增加 `"test": "vitest run"`；CI 的 frontend job 在 lint 之后运行 `pnpm test`。
- 本任务新增的测试只覆盖抽出的纯函数（`adjustApply`、`chatIntent`），不写依赖 DOM 的组件测试；行为回归由 Playwright e2e 保障。

## 6. UI 细节

- **U1 跳过动画**：桌面动效模式下，在首拍底部「向下，看一次共同策划」旁边增加「跳过动画」按钮，调用现有的 `goToStepRef.current(4, true)` 直达末拍。只在 `md:motion-safe` 下显示，与 Observer 的生效条件一致；移动端和减少动效模式本来就是自然堆叠，不显示。键盘 End、进度点跳转保持不变。
- **U2 小猫**：
  - 活动广场侧栏已经有猫插画，把 `/plaza` 从 `FloatingCat` 的 `SHOW_ROUTES` 中移除。
  - 首页右侧有进度点导航（`fixed`，靠右）。首页上小猫改为沿左侧通道游走（`sideRef` 固定为 `left`），窄屏时右下巡游区让出进度点所在的右边缘。实现时以截图验证。
- **U3 排版**：`index.css` 的 base 层加 `h1, h2, h3 { text-wrap: balance }`、`p { text-wrap: pretty }`。这是渐进增强，不支持的浏览器保持原样。逐页截图检查有没有意外的换行变化。

## 7. 风险与回退

- 拆分最大的风险是 hook 依赖数组和 ref 时序变化，导致保存时机或闭包快照出错。对策：ref 与 state 原样搬迁；拆分完成后立即跑 `e2e:demo`（含自动保存后刷新的检查）和 `e2e:conflict`（乐观锁）。
- 每块拆分单独提交；e2e 失败就二分定位到具体一块并回退。
