# Design：识图 / 生图提示词迁到后端

## 契约

```
POST /api/v1/ai/scene/submit
{ "project": {...},                       // 同 plan/*，MAX_PROJECT_BYTES 校验
  "options": { "style": "现代温馨", "density": "medium", "tags": ["桌椅"], "extra": "" },
  "image_list": [{ "image": "<url|样例路径>" }],
  "resolution": "1k", "aspect_ratio": "auto" }
→ { "task_id": "...", "task_status": "...", "prompt": "<后端组装的提示词>" }

POST /api/v1/ai/vision/request
{ "url": "<url>" }  → { "taskId": "..." }
```

两个请求模型 `extra="forbid"`：旧字段 `prompt` / `question` 直接 422。

## 后端

- 模板：`backend/app/ai/prompts/image.toml`（`[scene]` 各段文字 + `[vision] question`），`string.Template` 占位符与对话模板同风格。不加入 `prompts.template_files()`，因此不改变对话 `PROMPT_VERSION`；模块 docstring 说明图像模板由 golden 测试锁定。
- 组装：`backend/app/ai/scene_prompt.py::build_scene_prompt(project: dict, options: SceneOptions) -> str`，逐段移植 TS：`structureRule`（仅有底图分支）、`densityPart`、`themePart`、`condParts`（人数 / 地区 / 预算上限优先于预算文字 / 其他要求 / 明确排除 / 已就绪物料）、`scopeRule`、收尾句，`。` 连接、过滤空段。
- 路由：`SceneSubmitIn` 改为 `project + options + image_list + resolution + aspect_ratio`；`service.submit_scene` 签名不变（仍收 `prompt: str`），由路由先组装，再把 `prompt` 合并进响应。
- 识图：`VisionRequestIn` 只留 `url`；路由取模板问题传给 `service.submit_vision`。

## 前端

- `sceneGen.submitSceneGeneration` 发送 `project`（完整快照）与 `options`（`style: resolveSceneStyle(data, opts?.style)`、density、tags、extra），返回值的 `prompt` 取自响应。
- 删除 `buildScenePrompt`；`understandImage(imageUrl)` 去掉 `question` 参数，`submitImageUnderstanding(url)`。

## golden

1. 先在当前代码上用临时 vitest 文件调用原 `buildScenePrompt` 截获用例 → `backend/tests/golden/scene_prompt_cases.json`（`{ project, options, prompt }`，`options.style` 记录解析后的风格）。截获脚本不提交，测试 docstring 记录截获时的 commit。
2. `backend/tests/test_scene_prompt_golden.py` 逐条断言 `build_scene_prompt == prompt`。
3. 再删除前端实现。

## 取舍

- 风格作为数据传入，而不是后端再实现一遍 `resolveSceneStyle`：同一规则还驱动前端「要求已变化」比较，两层各一份会再次分叉（上一个任务刚修过三处不一致）。
- `service.submit_scene` 仍收字符串提示词：任务表 `input.prompt` 与 demo / 真实 Provider 不受影响，改动面最小。
