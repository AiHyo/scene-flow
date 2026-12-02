# 生成效果图改存 WebP

> 来源：`12-01-frontend-perf` 的 Follow-up。轻量任务，只写 PRD。

## 问题

- 后端 `_store_generated` 把模型返回的图片原样存成 PNG。演示模式的预置效果图（`samples/*-after.png`）每张 1.9~3.6 MB；真实图像模型返回的 1k 图通常也有 2~4 MB。工作台每生成一次，就要下载一张数 MB 的图。
- 工作台、AI 助手和预览页下载效果图时，文件名都写死为 `.jpg`，实际内容却是 PNG，扩展名与内容不符。

## 关键事实

- 生成图只用于显示和下载，不会再作为模型输入：生图请求的参考图始终是场地原图（`sceneGen.ts` 只发送 `scene.beforeUrl`）。因此改变存储格式不影响生图质量。
- 演示模式与真实模型（同步和异步 Provider）都经过 `_store_generated`。在这里统一处理即可同时覆盖三条路径。

## Requirements

- R1 `_store_generated` 把可解码的图片转码为 WebP（质量 82，最长边不超过 2048 px，保留透明通道）后存储，content-type 为 `image/webp`；无法解码时按原逻辑存原始字节，不让生图失败。
- R2 转码在线程中执行，不阻塞事件循环。
- R3 三处效果图下载按响应的 MIME 类型决定扩展名（webp / png / gif / jpg），兼容历史上已经存成 PNG 的生成图。

## Acceptance Criteria

- [x] 演示模式生成的样例效果图为 WebP：尺寸与源图相同，体积小于源 PNG 的 1/4（测试断言）。
- [x] 转码函数的单元测试覆盖 RGB / RGBA / LA / P / L 模式、超大图缩小和无法解码的输入。
- [x] 后端全部测试与 ruff 检查通过；`pnpm lint` 通过。→ pytest 240 passed
- [x] 在隔离 Docker 全栈中 `pnpm e2e:demo` 通过，并实测演示生成图的体积。→ 13/13；草坪效果图 3.6 MB PNG → 477 kB WebP
