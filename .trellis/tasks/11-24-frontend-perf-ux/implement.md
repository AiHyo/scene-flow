# frontend-perf-ux 实施计划

## 通用验证

```bash
pnpm lint && pnpm test
wc -l src/pages/Workbench.tsx src/components/workbench/AiAssistant.tsx
# 行为回归（隔离全栈，演示模式）
docker compose -p sf-e2e -f docker-compose.yml -f e2e/compose.e2e.yml -f e2e/compose.demo.yml up -d --build
E2E_CHANNEL=chrome pnpm e2e:demo && E2E_CHANNEL=chrome E2E_BASE=http://127.0.0.1:58080 pnpm e2e:conflict
```

## 步骤

### 1. UI 细节（U1~U3，改动小，先做）
- [ ] U3 `index.css` 加入 text-wrap 规则；截图首页、场景布置、案例页对比。
- [ ] U2 `FloatingCat`：移除 `/plaza`；首页避开右侧进度点。
- [ ] U1 `ScrollShowcase` 增加「跳过动画」按钮。
- [ ] 验证：桌面与 390px 截图；首页 1 次点击到末拍；`pnpm e2e:routes`。

### 2. 前端单测接入
- [ ] `package.json` 增加 `test` 脚本；CI 增加 `pnpm test` 步骤。

### 3. AiAssistant 拆分
- [ ] `chatIntent.ts`（含单测）→ `DraftCardView` / `AdjustCardView` 移出 → `useAssistantChat` → 拆分主 JSX。
- [ ] 每一小步后跑 `pnpm lint`。

### 4. Workbench 拆分
- [ ] `adjustApply.ts`（含单测）→ `usePanelWidth` → `useProjectPersistence` → `useChatLog` → 对话动作 hook → 布局子组件。
- [ ] 每一小步后跑 `pnpm lint`。

### 5. 回归
- [ ] 隔离全栈：`e2e:demo` 13/13、`e2e:conflict` 通过；`pnpm e2e:routes`；`pnpm size` 不回退。

### 6. 收尾
- [ ] U4 导航方案请用户确认（附推荐）。
- [ ] 更新前端规范（目录约定：hooks / services / 组件拆分边界）。
- [ ] 合并到 main，更新本地 main，并重建本地 Docker 服务。
