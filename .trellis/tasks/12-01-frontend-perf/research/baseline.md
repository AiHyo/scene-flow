# Baseline（2026-12-01，`b140d79`）

测量方式：

```bash
pnpm build && node scripts/first-load-size.mjs
pnpm preview --port 4173 &
E2E_CHANNEL=chrome node e2e/image-weight.mjs / /scene
```

`first-load-size.mjs` 使用 Node 默认 gzip 级别，结果与 Vite 构建报告略有差异（JS 383.2 对 385.6 kB）。之后的对比一律以脚本输出为准。

## 首屏 JS / CSS

| | 原始 | gzip |
|---|---|---|
| JS（1 个入口文件） | 1200.6 kB | 383.2 kB |
| CSS | 791.3 kB | 320.1 kB |

## 图片（1440×900 视口，首屏 / 滚动到底）

| 页面 | 首屏 | 滚动后 | 最大的请求 |
|---|---|---|---|
| `/` | 1634.2 kB | 1634.2 kB | `default-avatar.png` 957 kB（导航栏头像）、`sceneflow-ai-cat.png` 359 kB（悬浮小猫） |
| `/scene` | 18590.4 kB | 18590.4 kB | 6 张 `layout-reference/*.png`，每张 1.9~3.7 MB |
