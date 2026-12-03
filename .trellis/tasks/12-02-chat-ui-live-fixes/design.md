# Design：AI 共策真实模型走查修复

## 1. 回复清理（F1 / R1）

把 `useAssistantChat` 里的内联清理抽成 `src/services/chatIntent.ts` 中的纯函数 `sanitizeReply(text)`：

```ts
text
  .replace(PROMPT_ECHO_RE, '')          // 原有：剥离模型照抄的提示词残句
  .replace(/[ \t　]{2,}/g, ' ')    // 只压行内空白
  .replace(/[ \t]+\n/g, '\n')          // 去行尾空白
  .replace(/\n{3,}/g, '\n\n')
  .trim();
```

取舍：原代码 `\s{2,}` 的本意是清理剥离残句后留下的双空格，行内压缩足以覆盖；不再把换行视为可压缩空白。抽成纯函数是为了能直接单测（hook 内的内联表达式无法单测，这正是该 bug 存活至今的原因之一）。

## 2. 事实抽取（F2 / R2–R4）

`facts.ts` 新增 `normalizeCnNumerals(clause)`，只在数字后紧跟单位时转换，避免误伤「一起」「十分」「一下」：

- 识别 `[零〇一二两三四五六七八九十百千万]+` 后接 `万|千|元|块|人|位|名|个人` 的片段；`X万Y`（Y 为单个数字）按口语读作 `X*10000 + Y*1000`，`X千Y` 读作 `X*1000 + Y*100`。
- 转换结果写回子句后再交给原有 `BUDGET_RE` / `HEADCOUNT_RE`。

`BUDGET_RE` 在关键词与金额之间允许一个白名单连接短语（控制在 / 压到 / 压缩到 / 降到 / 定在 / 放在 / 不超过 / 不要超过 / 别超过 / 最多 / 就是 / 在 / 大概…），并识别 `千`、`k/K`、`w/W` 单位。不使用「任意 N 个字符」，因为「再多加 2000」「省 2000」这类增减量会被误认为上限。

`DATE_RE` 把 `(?:下|这|本)?周[一二三四五六日末]` 放在单独「下周」分支之前。

## 3. 事实合并（F3 / R5）

新增纯函数 `src/services/factsMerge.ts`：

```ts
mergeFacts(prev: { requirements?: Requirements; budget?: Budget }, facts: ExplicitFacts)
  : { requirements: Requirements; budget?: Budget; written: string[] }
```

规则从 `useChatWriteback.syncConditions` 原样搬出（硬上限 vs 参考、已确认不同值不覆盖、相同值不重复写、0 元有效、时长并入其他需求并去重、地区 / 日期写入）。

- `syncConditions` 改为调用 `mergeFacts`，`patchNow` 的写入方式保持函数式合并不变。
- `PlanStart` 先把引导字段（人数 / 城市 / 日期 / 预算框，经 `parseBudgetLimit`）组装成优先事实，再与自由描述的抽取结果按「引导优先」合并，最后用 `mergeFacts({ requirements: { goal } }, facts)` 生成初始 `requirements` 与 `budget`。

取舍：入口页与对话本应是同一份业务规则，分叉正是 F3 的来源；抽纯函数也让规则可测。

## 4. 生图风格解析（F4 / R6）

新增 `resolveSceneStyle(data, override?)`（放在 `src/services/sceneGen.ts`），统一回退顺序：

`override` → `scene.style`（用户在面板上手选）→ `requirements.style` → `requirements.visualTheme` → `'现代温馨'`

`sceneGen.submitSceneGeneration`、`useChatActions` 快照、`SceneModule` 的「要求已变化」比较都改用它：比较时以 `resolveSceneStyle(data)` 作为当前风格，而不是原始的 `scene.style`。删除 `SceneModule` 中从未被调用的 `buildPrompt`（重复的前端提示词副本）。

取舍：统一顺序后，`useChatActions` 原先「visualTheme 优先于 scene.style」的行为改变为「用户手选风格优先」。用户在场景面板显式选的风格本就应胜过方案主题的视觉词，这是有意的行为修正。

## 5. 方案汇总（F5 / R7）

把 `suppMissing` 的计算抽成纯函数 `missingConditions(requirements, budget)`。`applySuppAndGen` 把刚合并出的 `requirements` / `budget` 传给 `doGenScheme`，汇总时用 `missingConditions(传入值 ?? 当前 data)` 计算，不再读闭包里的 memo。

## 6. 效果图转存（F6 / R8）

后端同步与异步两条路径都经过 `_store_generated`，返回的一定是本桶 URL。前端成功分支保留空白图校验（已下载的 blob 只用于校验），直接把 `q.images[0].url` 写入 `afterUrl`；删除 `compressImage + uploadImage(…,'venue')` 与「临时链接约 30 天」提示。

## 兼容与回滚

- 数据结构不变；历史项目照常读取。
- 每项修复独立提交，可单独 revert。
