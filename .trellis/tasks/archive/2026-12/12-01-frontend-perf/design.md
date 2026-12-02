# 前端性能瘦身：技术方案

## 1. 问题拆解

首屏体积来自三个互相独立的来源，分别处理、分别验证：

| 来源 | 基线（gzip） | 根因 | 手段 |
|---|---|---|---|
| JS | 385.6 KB | 11 个页面全部静态导入；Sentry 无 DSN 也打包 | 路由懒加载 + Sentry 按需加载 |
| CSS | 328.7 KB | 6 个 fontsource 字重 × 101 个 unicode-range 分片 × 2 种格式 = 1,212 条 `@font-face`（应用 CSS 只占 gzip 13.9 KB） | 只保留首页标题需要的一套可变字体 |
| 图片 | 场地图单张 1.9~3.6 MB | 照片类内容存成无损 PNG，且原尺寸直接用于缩略图 | webp 派生图 + srcset，原图仅用于下载与后端 |
| 传输 | — | Docker 前端 nginx 未开 gzip，以上体积按原始大小传输 | 开启 gzip + 哈希资源长期缓存 |

实验已验证路由懒加载的效果（临时改动后构建，已还原）：首屏 JS = 入口 129.9 + 共享 `utils` 69.6 + 其余 3 个小块 5.8 ≈ **205 KB gzip（−47%）**。

## 2. 路由懒加载（R1）

- `src/routes.tsx`：除 `Home` 外的页面改为 `lazy(() => import(...))`，`<Routes>` 外包一层 `<Suspense>`。
- **首页保持静态导入**：它是落地页，懒加载会多一次「入口 JS → 首页 chunk」的请求瀑布；首页依赖的 GSAP 也被 `usePageEntrance` 等共用，拆出去收益很小。
- **加载态**：`RouteFallback` 延迟约 200 ms 才显示一个居中的轻量指示器，避免快速切换时闪一下。
- **新版本部署后的旧标签页**：长期缓存 + 每次构建哈希变化，会导致已打开的旧页面去请求已不存在的 chunk。`lazyWithRetry` 包装 `import()`，失败时用 `sessionStorage` 标记后整页刷新一次；仍失败则抛给错误边界。
- `RouteConfig.element` 的形状不变，`SiteNav` 等读取 `routes` 的地方不受影响。

放弃的方案：

- `manualChunks` 手工拆分 vendor：rolldown 自动拆出的共享 chunk 已经合理，手工规则需要长期维护，收益是缓存命中率而非首屏体积，本轮不做。
- 鼠标悬停预加载：收益不确定，以后需要时再加。

## 3. Sentry 按需加载（R2）

- 新增 `AppErrorBoundary`（类组件），兜底文案与现在一致：「应用发生错误，请刷新页面重试」。
- `main.tsx`：读取 `VITE_SENTRY_DSN`。
  - 未配置：直接渲染，不下载 Sentry。
  - 已配置：先 `await import('@sentry/react')` 并 `init`，再渲染。错误边界捕获错误时调用 `Sentry.captureException`。
- 取舍：配置 DSN 时先加载再渲染，多一个并行请求，换来与现在完全一致的上报范围（首屏期间的错误也能上报）。本项目演示环境不配置 DSN，这个代价实际不会发生。

## 4. 字体（R3）

使用方现状：正文是系统字体栈（PingFang SC / Microsoft YaHei 优先，Noto Sans SC 兜底）；`.font-display` 只用于首页 `ScrollShowcase` 的大标题（字重 700/900）；`.font-serif-display` 无人使用。

**方案（已确认 2026-12-01）**：删除全部 6 个静态字重导入，改用 `@fontsource-variable/noto-sans-sc`：

- 一套 woff2 可变字体覆盖 100~900，不再按字重各下载一套，也去掉 woff 后备格式（目标浏览器都支持 woff2）。
- 仍按 unicode-range 分片，浏览器只下载页面实际出现的字所在的分片。
- 删除 `.font-serif-display` 及 Noto Serif SC 依赖；正文字体栈不变。
- 预计字体 CSS 从 gzip ~315 KB 降到 ~30 KB（实现时实测，未达标时回到下面的子集化方案）。

放弃的方案：

- **按页面文字子集化成一个字体文件**：体积最小（单文件约 30 KB、CSS 几乎为 0），但需要 fonttools 之类的构建工具，而且首页文案一改就要重新生成，容易漏，维护成本大于收益。
- **完全去掉 Web 字体，用系统粗体**：macOS（PingFang Heavy）效果接近，但 Windows 的微软雅黑只有常规和粗体两档，字重 900 会退化为 700，首页标题的观感会变。用户已选择可变字体方案。
- **字体 CSS 只在首页按需加载**：需要首页也懒加载，或者动态 `import()` CSS 导致标题先用系统字体渲染再切换（FOUT），对首页动画冲击明显。变体字体 CSS 只有约 30 KB 且可长期缓存，不值得为它增加复杂度。

## 5. 图片（R4、R5）

### 5.1 场地参考图：原图不动，增加展示用派生图

PNG 路径是跨层契约（后端 `SAMPLE_VENUES` 的键、`docker-compose` 的种子挂载、`sceneGen.ts` 的样例识别、旧项目数据里可能存着的 `scene.beforeUrl`），因此 **PNG 原图保留在原处、路径不变（已确认 2026-12-01）**，只新增展示用 webp：

```
public/images/layout-reference/
  01-lawn-before.png          # 原图：后端种子、样例识别、「下载原图」
  01-lawn-before-800.webp     # 卡片 / 工作台缩略图
  01-lawn-before-1672.webp    # 大图对比弹窗（原尺寸）
```

- `venueSamples.ts` 增加展示字段（`src` + `srcSet`），`before` / `after` 字段保持 PNG 路径不变。
- 新增 `sampleDisplay(url)`：传入样例 PNG 路径时返回 webp 的 `src/srcSet`，其他 URL 原样返回。工作台中 `scene.beforeUrl` 为样例路径时也显示 webp。
- 对比滑块组件支持 `srcSet` / `sizes` 透传。
- 「以这个场地开始」仍 `fetch(s.before)` 原图后压缩上传，不影响识图质量；「下载原图 / 效果图」仍下载 PNG。

放弃的方案：把 PNG 移到后端目录、前端只留 webp。仓库体积会降得更多，但要同时修改后端种子路径、样例识别键和下载链接，旧项目数据里的 PNG 路径也会失效。本任务的目标是**页面传输量**而非仓库体积，因此不做。

### 5.2 其他 PNG

| 文件 | 用途 | 处理 |
|---|---|---|
| `default-avatar.png`（960²，935 KB） | 未设置头像时的兜底，路径不入库 | → `default-avatar.webp`，256²，删除 PNG |
| `sceneflow-ai-cat.png`（512²，透明） | 悬浮小猫、AI 助手插画 | → webp（保留 alpha），删除 PNG |
| `sceneflow-ai-cat-face.png`（512²） | 聊天头像 | → 256² webp，删除 PNG |

### 5.3 删除无引用资源（已确认 2026-12-01）

PRD 中列出的 `plaza/*`、`plaza-avatars/*`、`user-cat.png`、`ai-companion-*.png`、`ai-cat.png`、模板残留 SVG、`images/favicon.ico`。删除前用 `rg` 对 `src/ backend/ docker/ index.html e2e/` 逐个复核文件名；`CREDITS.md` 中「plaza demo content」措辞同步更新。

### 5.4 转码脚本（已确认 2026-12-01）

- `scripts/optimize-images.mjs`，依赖 `sharp`（devDependency）：读取一个显式的「源文件 → 输出尺寸 / 质量」清单，生成 webp。webp 质量默认 82，透明图 90，effort 6。
- 生成物提交进仓库：构建和 Docker 镜像都不需要运行该脚本，CI 也不需要安装 sharp 的原生二进制。
- `sharp` 0.33+ 通过 `@img/sharp-*` 预编译包安装，一般不需要 postinstall；若 pnpm 12 拦截构建脚本，则在 `pnpm-workspace.yaml` 的 `allowBuilds` 中放行（与 `@ast-grep/cli` 相同处理）。

## 6. nginx（R6）

```nginx
gzip on;
gzip_comp_level 6;
gzip_min_length 1024;
gzip_types text/css application/javascript application/json image/svg+xml;
# gzip_proxied 保持默认 off：/api/ 代理响应（含 SSE）不压缩，不影响流式输出

location /assets/ {            # 文件名带哈希
    add_header Cache-Control "public, max-age=31536000, immutable";
    try_files $uri =404;       # 缺失的 chunk 返回 404，交给 lazyWithRetry，而不是回退成 index.html
}
location /images/ { add_header Cache-Control "public, max-age=604800"; }
location / {
    add_header Cache-Control "no-cache";
    try_files $uri $uri/ /index.html;
}
```

`/assets/` 缺失时必须返回 404：否则 SPA 回退会把 `index.html` 当成 JS 返回，浏览器报 MIME 错误，`lazyWithRetry` 也就无法识别为加载失败。

## 7. 度量

新增 `scripts/first-load-size.mjs`：解析 `dist/index.html` 中直接引用和 modulepreload 的 JS/CSS，输出各自的原始体积与 gzip 体积。PRD 验收和 README 中的前后对比都以它的输出为准。图片传输量用 Playwright 打开 `/scene`，统计 image 请求的字节数。

## 8. 兼容性与回滚

- 每个步骤单独提交，可以单独 `git revert`。
- 对外契约（后端接口、样例 PNG 路径、项目数据结构）均不变，回滚不需要迁移数据。
- 已知遗留：`FloatingCat` 动态导入 GSAP 无效（GSAP 已被静态导入），构建时会出 `INEFFECTIVE_DYNAMIC_IMPORT` 警告。本任务顺手把它改为静态导入以消除警告，不改变行为。
