# Implement：拆分 PlanModule 与 SceneModule

1. [x] PlanModule 纯计算 → `services/schemeResult.ts`（+ 单测）；门禁。
2. [x] `useRequirementsEditor` + 需求条 / 抽屉组件；门禁。
3. [x] `usePlanGeneration`（方向 / 主题 / 方案 / 文案 / 补条件 / 待确认恢复）；门禁。
4. [x] 区块组件（方向 / 主题 / 流程 / 文案 / 弹窗）；PlanModule ≤ 450 行；门禁。
5. [x] SceneModule：`useVenueUpload`、`useSceneGeneration`、三个区块组件；≤ 450 行；门禁。
6. [x] 演示栈 E2E：`e2e:demo`、`e2e:edit-during-gen`、`e2e:conflict`、路由冒烟。
7. [x] README「前端结构」表补两行；规范 `frontend/directory-structure.md`（或 index）补 `plan/`、`scene/` 子目录约定。
8. [x] 真实模型复测（主会话）：识图 3/3、全流程 17/17。

门禁：`pnpm lint && pnpm test && pnpm build`。
演示栈：`docker compose -p sf-e2e -f docker-compose.yml -f e2e/compose.e2e.yml -f e2e/compose.demo.yml up -d --build`，`E2E_CHANNEL=chrome pnpm e2e:demo` 等，结束 `down -v --rmi local`。

## 验证记录（2026-12-03）

- PlanModule 1470 → 114 行、SceneModule 1274 → 169 行；新增 5 个 hook、15 个区块组件、3 个纯函数模块（+ sceneGen.sceneReqChange）。
- `pnpm lint` SUCCESS、单测 238（新增 40）、build 通过。
- `trellis-check`：原文件逐行正向 / 反向比对 + 按渲染顺序比对 JSX，无行为漂移；effect 依赖数组逐一相同；两处 effect 顺序变化确认互不读写；仅修正规范文档一处字段描述。
- 无密钥演示栈：`e2e:demo` 13/13、`e2e:edit-during-gen` 6/6、`e2e:conflict` 13/13、路由冒烟无错误。
- 真实模型隔离栈（CPA）：识图 3/3、全流程 17/17。
- 拆分中发现、按「搬移不改写」未修的既有问题（后续单独修）：上传弹窗「重新选择」的 `pickRef` 未绑定；`#scene-req-anchor` 不存在导致滚动无目标；`ModulesPanel` 未把 `chatLog` 传给 PlanModule，选用历史主题建议永远落空；`applySample` 依赖数组；下载文件名只替换 `/`。
