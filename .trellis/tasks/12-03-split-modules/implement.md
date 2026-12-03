# Implement：拆分 PlanModule 与 SceneModule

1. [ ] PlanModule 纯计算 → `services/schemeResult.ts`（+ 单测）；门禁。
2. [ ] `useRequirementsEditor` + 需求条 / 抽屉组件；门禁。
3. [ ] `usePlanGeneration`（方向 / 主题 / 方案 / 文案 / 补条件 / 待确认恢复）；门禁。
4. [ ] 区块组件（方向 / 主题 / 流程 / 文案 / 弹窗）；PlanModule ≤ 450 行；门禁。
5. [ ] SceneModule：`useVenueUpload`、`useSceneGeneration`、三个区块组件；≤ 450 行；门禁。
6. [ ] 演示栈 E2E：`e2e:demo`、`e2e:edit-during-gen`、`e2e:conflict`、路由冒烟。
7. [ ] README「前端结构」表补两行；规范 `frontend/directory-structure.md`（或 index）补 `plan/`、`scene/` 子目录约定。
8. [ ] 真实模型复测（主会话）：识图 3/3、全流程 17/17。

门禁：`pnpm lint && pnpm test && pnpm build`。
演示栈：`docker compose -p sf-e2e -f docker-compose.yml -f e2e/compose.e2e.yml -f e2e/compose.demo.yml up -d --build`，`E2E_CHANNEL=chrome pnpm e2e:demo` 等，结束 `down -v --rmi local`。
