# 前端性能瘦身

> 父任务：`11-24-portfolio-polish`。本任务从 `11-24-frontend-perf-ux` 拆出其中的性能部分（原 P1~P3），组件拆分与 UI 细节留在 `11-24-frontend-perf-ux`，在本任务完成后进行。

## Goal

首屏只加载当前页面需要的 JS、CSS 和图片，让面试官打开首页和场景布置页时不必先下载 1.2 MB 的 JS 和 791 KB 的 CSS。

## Baseline（2026-12-01，`main` = `b140d79`，`pnpm build` 实测）

| 指标 | 数值 |
|---|---|
| 入口 JS | 1 个文件，1,200.6 KB（gzip 385.6 KB），所有页面静态导入 |
| 入口 CSS | 791.3 KB（gzip 328.7 KB），其中字体 `@font-face` 约占 gzip 315 KB（去掉字体后 CSS 仅 gzip 13.9 KB） |
| 字体文件 | 1,176 个（6 个 fontsource 字重 × woff2/woff） |
| `dist/` 总量 | 68 MB |
| `public/images` | 26 MB；6 张场地参考 PNG 共 16.9 MB（每张 1672×941，1.9~3.6 MB） |

已确认的事实：

- 正文字体栈以系统字体（PingFang / 微软雅黑）优先，Noto Sans SC 仅作兜底；只有首页 `.font-display`（字重 700/900）显式使用 Noto Sans SC。
- `.font-serif-display`（Noto Serif SC）全站无引用，其 600/700 两个字重完全没有被使用。
- Sentry 在未配置 `VITE_SENTRY_DSN` 时仍完整打包并初始化。
- 场地参考 PNG 的路径同时是**跨层契约**：后端 `SAMPLE_VENUES`（`backend/app/ai/image_refs.py`）以 `/images/layout-reference/*.png` 为键识别样例场地；`docker-compose.yml` 把该目录挂载为后端种子；前端 `sceneGen.ts` 以 `before` 路径识别样例；「下载原图 / 效果图」下载的就是这些 PNG。
- 以下文件在代码、数据与后端中均无引用（自初始提交起即存在）：`public/images/plaza/*`（6 张）、`public/images/plaza-avatars/*`（15 张）、`assets/user-cat.png`、`assets/ai-companion-welcome.png`、`assets/ai-companion-avatar.png`、`assets/ai-cat.png`（待实现时复核）、模板残留 SVG（`logo/*`、`error/*`、`shape/grid-01.svg`）、`images/favicon.ico`。合计约 3.7 MB。

## Requirements

- R1 路由级代码分割：除首页外的页面按路由懒加载，切换时有轻量加载态，不出现白屏闪烁。
- R2 Sentry 按需加载：未配置 DSN 时不下载 Sentry；配置 DSN 时行为与现在一致（错误上报 + 错误边界兜底）。
- R3 字体瘦身：删除未使用的 Noto Serif SC；正文继续使用系统字体栈；首页展示标题保留与现在一致的粗字重观感；字体相关 CSS 大幅缩减。
- R4 图片瘦身：
  - 场地参考图在页面上显示 webp 版本（按显示尺寸提供缩略图与大图）；PNG 原图保留，供后端种子、样例识别与「下载原图」使用，路径不变。
  - 默认头像、AI 小猫等 PNG 换为尺寸合适的 webp（小猫保留透明通道）。
  - 删除上面列出的无引用资源。
- R5 可复现：图片转码通过仓库内脚本完成，换图后重跑即可得到同样结果。
- R6 静态资源传输：Docker 前端镜像（`docker/nginx.conf`）当前未开启 gzip、也无缓存头，所有 JS/CSS 以原始体积传输。开启文本资源压缩；带哈希的 `/assets/*` 长期缓存，`index.html` 不缓存；`/api/` 代理（含 SSE 流）行为不变。

## Acceptance Criteria

- [x] 首页首屏 JS（`dist/index.html` 直接引用与 modulepreload 的 JS 之和，gzip）≤ 230 KB（较 385.6 KB 下降 ≥ 40%）。→ `pnpm size`：383.2 → **180.3 kB**（−53%）
- [x] 首页首屏 CSS（gzip）≤ 98 KB（较 328.7 KB 下降 ≥ 70%）；构建产物中字体只剩一套 woff2（不再产出 `.woff`，不再有 Noto Serif SC）。→ 320.1 → **58.6 kB**（−82%）；98 个 woff2、0 个 woff
- [x] 场景布置页（`/scene`）首屏图片传输量较当前下降 ≥ 70%（以浏览器 DevTools / Playwright 统计的 image 请求字节数为准，记录前后数值）。→ `pnpm e2e:images`：18590 → **488 kB**（−97%）；首页 1634 → 347 kB
- [~] `public/images` 删除无引用资源后，前端运行时不再请求任何 >500 KB 的图片（「下载原图 / 效果图」按钮主动下载除外）。→ 静态资源达成（最大为大图弹窗的 1672w webp，462 kB）。**未达成**：演示模式生图后显示的预置效果图由后端从 MinIO `samples/*-after.png` 提供，仍是 3.6 MB 的 PNG。这属于后端种子逻辑（本任务 Out of Scope），见 Follow-ups。
- [x] 后端样例场地链路不变：`backend` 测试全绿；演示模式下「以这个场地开始 → 识图 → 生成布置图」走通（`pnpm e2e:demo`）。→ pytest 230 passed；隔离 Docker 全栈 e2e:demo 13/13
- [x] 视觉复核：首页标题字重观感不变；场地对比图、头像、小猫在桌面与 390px 移动端无明显劣化（截图对比）。→ 首页标题区前后像素差异：桌面 0.020%，390px 0.013%；`/scene` 卡片与大图弹窗、工作台场景卡经人工查看无劣化（`/scene` 没有单独做 390px 截图）
- [x] `docker compose up -d --build` 后：`/assets/*.js` 响应带 `Content-Encoding: gzip` 与长期 `Cache-Control`；`index.html` 为 `no-cache`；AI 共策对话的 SSE 流式输出仍逐字出现。→ 在隔离栈中用 curl 验证；缺失 chunk 返回 404；代理响应不带 Content-Encoding（gzip_proxied off），e2e 流式对话通过
- [x] `pnpm lint` 通过；CI 通过。→ 本地 lint 通过；CI 以推送后的结果为准

## Follow-ups

- 演示模式预置效果图（MinIO `samples/*-after.png`，3.6 MB）：建议后端种子同时写入 webp 展示版本，由演示 Provider 返回 webp URL；或者由前端按样例 key 映射到本地 webp，这需要把 `samples/<name>.png` 视为跨层契约。归入后续任务。

## Decisions（2026-12-01 用户确认）

- D1 场地参考 PNG 原图保留在原处、路径不变；页面显示另行生成的 webp 派生图。验收以页面传输量为准，不以仓库体积为准。
- D2 PRD 中列出的无引用资源全部删除（含广场示例图与头像）。
- D3 首页标题改用 `@fontsource-variable/noto-sans-sc` 可变字体；删除 Noto Serif SC。
- D4 引入 `sharp` 开发依赖，并提交 `scripts/optimize-images.mjs`；生成的 webp 提交进仓库。

## Out of Scope

- `Workbench.tsx` / `AiAssistant.tsx` 拆分、请求缓存层、所有 UI/UX 调整（归 `11-24-frontend-perf-ux`）。
- CDN、HTTPS、brotli 等生产部署优化（只改仓库内的 `docker/nginx.conf`）。
- 后端接口与 MinIO 种子逻辑的修改。
