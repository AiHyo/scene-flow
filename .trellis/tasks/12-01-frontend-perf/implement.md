# frontend-perf 实施计划

每步完成后运行通用验证并单独提交；某步失败就回退该步，不影响其他步骤。

## 通用验证

```bash
pnpm lint                                  # tsgo + biome + ast-grep + tailwind + 冒烟构建
pnpm build && node scripts/first-load-size.mjs
```

## 步骤

### 0. 度量脚本与基线
- [ ] `scripts/first-load-size.mjs`：解析 `dist/index.html`，输出首屏 JS/CSS 的原始体积与 gzip 体积。
- [ ] 在 `main` 上运行一次，把基线写入本任务 `research/baseline.md`（预期 JS gzip 385.6 KB / CSS gzip 328.7 KB）。
- [ ] Playwright 打开 `/scene`，记录 image 请求总字节数作为基线（脚本放在 `e2e/`，可复用于第 4 步验收）。

### 1. 路由懒加载
- [ ] `src/lib/lazyWithRetry.ts`：chunk 加载失败时刷新一次（`sessionStorage` 防止循环刷新）。
- [ ] `src/components/common/RouteFallback.tsx`：延迟 200 ms 后才显示加载指示器。
- [ ] `src/routes.tsx`：除 `Home` 外全部懒加载，用 `<Suspense>` 包住 `<Routes>`。
- [ ] `FloatingCat` 的 GSAP 动态导入改为静态导入，消除 `INEFFECTIVE_DYNAMIC_IMPORT` 警告。
- [ ] 验证：首屏 JS gzip ≤ 230 KB；`pnpm dev` 下逐个访问 11 个路由，无白屏、无控制台报错。

### 2. Sentry 按需加载
- [ ] `src/components/common/AppErrorBoundary.tsx`（兜底文案不变；Sentry 已加载时调用 `captureException`）。
- [ ] `main.tsx`：有 DSN 时先 `await import('@sentry/react')` 并 init，再渲染；没有 DSN 时直接渲染。
- [ ] 验证：未配置 DSN 时构建产物的首屏 chunk 里不含 `@sentry` 代码（`rg -l "sentry" dist/assets` 只命中异步 chunk）；临时配置一个假 DSN 并在页面中抛错，能看到兜底文案和发往 Sentry 的请求。

### 3. 字体
- [ ] `pnpm add @fontsource-variable/noto-sans-sc`；`pnpm remove @fontsource/noto-sans-sc @fontsource/noto-serif-sc`。
- [ ] `main.tsx` 改为导入可变字体；`index.css` 中 `.font-display` 的 font-family 改为 `'Noto Sans SC Variable'`，删除 `.font-serif-display`，同步更新注释。
- [ ] 验证：首屏 CSS gzip ≤ 98 KB；`ls dist/assets | grep -c '\.woff$'` = 0；首页标题截图与基线对比，字重观感一致（字重 900、700）。
- [ ] 若字体 CSS 实测 gzip > 60 KB：停下来，回到 design §4 重新评估子集化方案，并告知用户。

### 4. 图片
- [ ] `pnpm add -D sharp`（必要时在 `pnpm-workspace.yaml` 的 `allowBuilds` 中放行）；编写 `scripts/optimize-images.mjs` 与输出清单。
- [ ] 生成场地图的 `-800.webp` / `-1672.webp`，以及头像、小猫的 webp。
- [ ] `venueSamples.ts` 增加展示字段与 `sampleDisplay()`；`SceneStart`、`SceneModule`、对比滑块组件和工作台中显示 `beforeUrl` 的位置改用 webp + `srcSet`；`assets.ts` 中的头像、小猫路径改为 webp。
- [ ] 删除无引用资源（删除前逐个用 `rg` 复核文件名）和已被替换的头像、小猫 PNG；更新 `CREDITS.md`。
- [ ] 验证：`/scene` 图片传输量较基线下降 ≥ 70%；运行时没有 >500 KB 的图片请求；「下载原图 / 效果图」仍下载 PNG；`cd backend && uv run pytest -q` 全绿（样例场地种子不受影响）。

### 5. nginx
- [ ] 按 design §6 修改 `docker/nginx.conf`。
- [ ] 验证：`docker compose up -d --build frontend` 后：
  - `curl -sI -H 'Accept-Encoding: gzip' http://127.0.0.1:8080/assets/<入口>.js` 响应带 `Content-Encoding: gzip` 和 `immutable`；
  - `curl -sI http://127.0.0.1:8080/` 的 `Cache-Control` 为 `no-cache`；
  - `curl -sI http://127.0.0.1:8080/assets/nope.js` 返回 404；
  - 浏览器中 AI 共策对话仍逐字流式输出。

### 6. 端到端与视觉复核
- [ ] `pnpm e2e:demo` 通过（演示模式完整走通「以这个场地开始 → 识图 → 生成布置图」）。
- [ ] 桌面和 390px 移动端截图：首页、场景布置页（卡片与大图弹窗）、工作台场景卡、头像、小猫。
- [ ] 把前后对比数据写入 README 的工程要点（首屏 JS/CSS、`/scene` 图片传输量）。

### 7. 收尾
- [ ] `.trellis/spec/frontend/quality-guidelines.md` 补充：页面一律懒加载、图片走 `optimize-images.mjs`、展示图与原图分离的约定。
- [ ] 更新 `11-24-frontend-perf-ux` 的 PRD：去掉已经完成的 P1~P3，并把基线数据更新为本任务完成后的结果。
- [ ] 更新本地 `main`，并在需要时重建本地 Docker 服务。

## 审查节点

- 第 1、3 步完成后各截一次首页截图自查。
- 第 4 步删除文件前，把待删清单贴给用户（若与 PRD 列表不一致）。
- 全部完成后运行 `trellis-check`。
