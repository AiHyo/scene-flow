# Journal - ahyo (Part 1)

> AI development session journal
> Started: 2026-11-25

---



## Session 1: repo-hygiene：仓库门面与工程卫生清理
<!-- trellis-session: v=2 fp=a0d8f740a594477e -->

**Date**: 2026-11-25
**Task**: repo-hygiene：仓库门面与工程卫生清理
**Branch**: `worktree-portfolio-polish`

### Summary

清理脚手架残留与 10 个备份文件；删除 35 个未用 UI 组件与 38 个依赖并修复 frozen-lockfile；修复 lint 脚本在新克隆下不可用（执行权限、ast-grep、沙箱路径）；11 张外链商品图本地化并新增 CREDITS；新增 MIT、前端 CI、重写 README。干净环境与 GitHub CI 均通过，已快进合并 main。发现访客项目迁移越权（S6）与样例场地生图因相对路径失效，记入 backend-hardening。

### Git Commits

| Hash | Message |
|------|---------|
| `b7db469` | chore: 清理脚手架残留（包名、无关 lint 规则、过期任务归档） |
| `54a2fa9` | chore: 删除已提交的备份文件并忽略备份与本地会话目录 |
| `f1a5259` | chore: 精简依赖、同步锁文件并修复 lint 脚本在本机不可用的问题 |
| `aa9a0d6` | fix: 合作伙伴商品图本地化，移除第三方 CDN 外链与来源不明图片 |
| `e43ae93` | docs: 新增 MIT 许可、前端 CI 与重写 README |

### Status

[OK] **Completed**


## Session 2: backend-hardening：后端安全与工程基座
<!-- trellis-session: v=2 fp=d7fc0d14856b88e9 -->

**Date**: 2026-11-25
**Task**: backend-hardening：后端安全与工程基座
**Branch**: `worktree-portfolio-polish`

### Summary

ruff 与真实 Postgres 测试基座（81 测试）+ 后端 CI；AppError 统一错误、请求 ID、共享 HTTP 客户端、CORS 白名单、prod 弱密钥拒绝启动；SSRF 改为唯一白名单入口经存储读取并经变异测试验证，修复样例场地生图失效；上传魔数校验；ai_task 持久化+重启恢复+咨询锁限流；访客迁移改凭证证明（S6）；项目乐观锁+冲突弹窗（方案 A），Docker 全栈 Playwright 双窗口 13 项检查通过；修复前端 Dockerfile 忽略锁文件、补 .dockerignore。开发中测试套件偶发挂起两次未复现，已加锁/连接池/任务/用例级超时护栏。GitHub CI 前后端均绿。

### Git Commits

| Hash | Message |
|------|---------|
| `6ffa662` | style(backend): 引入 ruff 并统一格式与现代类型注解 |
| `4f30a40` | test(backend): 搭建真实 Postgres 测试基座与后端 CI |
| `e3a3eae` | feat(backend): 领域异常、请求 ID 日志、共享 HTTP 客户端与安全配置默认值 |
| `c33d0ee` | fix(security): 修复 SSRF、样例场地生图失效并加固图片上传 |
| `a306456` | feat(backend): AI 任务持久化、重启恢复与基于用量账本的限流 |
| `7cb40dc` | fix(security): 访客项目迁移改为凭证证明所有权，修复越权转移 |
| `3174327` | feat: 项目乐观锁与多窗口冲突弹窗，修复前端 Docker 构建忽略锁文件 |
| `f493373` | docs: 后端工程要点、测试与端到端运行说明，新增后端规范 |
| `faced2f` | ci: 所有分支推送均运行 CI，合并前即可验证 |

### Status

[OK] **Completed**


## Session 3: ai-orchestration：AI 编排后端化、演示模式与离线评测
<!-- trellis-session: v=2 fp=43f5e3d64159f951 -->

**Date**: 2026-11-26
**Task**: ai-orchestration：AI 编排后端化、演示模式与离线评测
**Branch**: `worktree-portfolio-polish`

### Summary

Provider 抽象（OpenAI 兼容 / 可灵 / Mock）与无密钥演示模式；提示词与组装逻辑迁到后端，golden 测试证明与原前端 45 例逐字一致，规则重新编号并以版本哈希约束；/ai/plan/chat 与 /ai/plan/{mode} 接口，json_schema strict + 校验 + 一次修复重试，拒绝客户端 messages/model；前端删除全部提示词，旧透传接口 404；演示模式协议行完整，无密钥 Docker 全栈 Playwright 13/13；19 条离线评测真实模型 19/19，CI 回放录制结果并逐用例比对消息哈希（改一字即 21 个测试失败）。修复原 deriveTimeRange 跨午夜未标记跨日。后端测试 94→230，GitHub CI 前后端均绿。遗留：场景页刚生成即提示效果图对应旧要求（前端老问题，待 frontend 子任务排查）。

### Git Commits

| Hash | Message |
|------|---------|
| `73e0428` | feat(ai): Provider 抽象与演示模式基座，测试不再读取本机 .env |
| `81e50ce` | feat(ai): 提示词组装逻辑移植到后端，golden 测试证明与原前端逐字一致 |
| `e2bdd93` | fix: 流程结束时间跨过午夜时正确标记为跨日 |
| `0df9a98` | refactor(ai): 系统提示词规则连续编号，并以测试约束版本与无损 |
| `26d1f32` | feat(ai): 共策接口由后端组装提示词，结构化输出加校验与一次修复重试 |
| `8304e5e` | feat: 前端切换到后端共策接口，删除前端提示词与旧透传接口 |
| `588dfba` | feat(ai): 演示模式可完整走通共策流程，并以无密钥端到端测试验证 |
| `20355b8` | feat(ai): 提示词离线评测——真实模型录制、CI 回放，提示词改动必须实测 |
| `fe5be6e` | docs: AI 编排工程要点、演示模式与提示词修改流程，新增 AI 编排规范 |

### Status

[OK] **Completed**


## Session 4: AI 共策真实模型走查与前端修复
<!-- trellis-session: v=2 fp=cdae48e9e4394447 -->

**Date**: 2026-12-02
**Task**: AI 共策真实模型走查与前端修复
**Branch**: `worktree-chat-ui-live-fixes`

### Summary

用 CPA 真实模型模拟用户走查 AI 共策，发现 8 个前端问题；修复回复换行被压、预算/人数中文数字与动词句式抽取、入口页丢地区日期、对话修改已确认条件被挡、生图风格三处回退不一致导致旧要求误报、方案汇总读旧闭包、生成图重复转存。单测 65→184，demo E2E 13/13，真实模型复测 6/16→16/16，CI 绿。新增规范 frontend/ai-output-and-facts.md。

### Git Commits

| Hash | Message |
|------|---------|
| `9d9a585` | chore(task): 规划 chat-ui-live-fixes（真实模型走查前端修复） |
| `661d4b0` | fix(web): AI 回复保留换行；预算 / 人数中文数字与动词句式抽取；入口页与对话共用事实合并 |
| `315b85a` | fix(web): 生图风格统一解析，消除「旧布置要求」误报；效果图不再前端重复转存 |
| `6e2df34` | docs(spec): 模型输出到界面 / 数据的约定；真实模型走查要求；patch 后读旧闭包 |
| `cea6a3a` | chore(task): chat-ui-live-fixes 验证记录与后续项 |

### Status

[OK] **Completed**


## Session 5: 识图 / 生图提示词迁到后端
<!-- trellis-session: v=2 fp=5a0df6301a4e7677 -->

**Date**: 2026-12-02
**Task**: 识图 / 生图提示词迁到后端
**Branch**: `worktree-image-prompts-backend`

### Summary

识图问题与布置生图提示词改由后端组装（image.toml + scene_prompt.py），客户端只发数据，旧 prompt / question 字段 422；golden 26 条逐字一致；项目字段组装时截断防止塞入替换提示词。后端 pytest 282、前端 187、demo E2E 13/13、真实模型识图 3/3 + 全流程 17/17。

### Git Commits

| Hash | Message |
|------|---------|
| `b4a1534` | chore(task): 规划 image-prompts-backend（识图 / 生图提示词迁到后端） |
| `d90e1ce` | feat(ai): 识图问题与布置生图提示词由后端组装，客户端只发数据 |
| `4e22502` | refactor(web): 删除前端生图提示词与识图问题，改发结构化选项 |
| `116eb73` | docs: 提示词归后端覆盖识图与生图；规范记录图像链路契约 |
| `6f21540` | chore(task): image-prompts-backend 验证记录 |

### Status

[OK] **Completed**


## Session 6: 认证接口限流
<!-- trellis-session: v=2 fp=69df961d1e480598 -->

**Date**: 2026-12-02
**Task**: 认证接口限流
**Branch**: `worktree-auth-rate-limit`

### Summary

登录 / 注册 / 新建访客按 IP 与邮箱限流（auth_attempt 账本 + Postgres 咨询锁，原语与 AI 配额共用）；仅信任受信代理的 X-Real-IP，后端端口只绑本机。pytest 295、demo E2E 13/13、隔离栈经 Nginx 实测 429 与伪造 IP 无效。

### Git Commits

| Hash | Message |
|------|---------|
| `da6b2e5` | chore(task): 规划 auth-rate-limit（登录 / 注册 / 访客会话限流） |
| `cec7e4a` | feat(auth): 登录 / 注册 / 新建访客按 IP 与邮箱限流 |
| `f2bb74d` | docs: 工程要点补认证限流；规范记录限流原语与客户端 IP 信任规则 |
| `04c8a4c` | chore(task): auth-rate-limit 验证记录 |

### Status

[OK] **Completed**


## Session 7: 方案生成期间手改的预算上限被覆盖
<!-- trellis-session: v=2 fp=72e9d7ef442b9493 -->

**Date**: 2026-12-03
**Task**: 方案生成期间手改的预算上限被覆盖
**Branch**: `worktree-scheme-stale-limit`

### Summary

doGenScheme 返回后改读持久化层 getLatestData()，不再用生成开始时的快照写回预算上限与计算待确认；PlanModule 自身 ref 不可用（Tabs 卸载）。demo 栈复现脚本修复前 4/6、修复后 6/6；demo E2E 13/13。

### Git Commits

| Hash | Message |
|------|---------|
| `2ac57a5` | fix(web): 方案生成返回后读最新项目状态，不再覆盖期间手改的预算上限 |
| `8cb2b02` | chore(task): scheme-stale-limit PRD 与验证记录 |

### Status

[OK] **Completed**


## Session 8: 预算解析小修、Docker 限额透传、E2E 进 CI
<!-- trellis-session: v=2 fp=8d44ab43de4e4abb -->

**Date**: 2026-12-03
**Task**: 预算解析小修、Docker 限额透传、E2E 进 CI
**Branch**: `worktree-small-fact-fixes`

### Summary

参考估价不当硬上限、对话 0 元预算可抽取、合作商品名不写死 50 人（单测 198）；Docker 栈可配置 QUOTA_*/AUTH_*（env_ignore_empty，默认值只在 config.py）；CI 新增无密钥 E2E 任务（共策全流程、生成期间改预算、版本冲突、路由冒烟），修复 demo-flow 响应监听竞态。

### Git Commits

| Hash | Message |
|------|---------|
| `6e2b3f2` | fix(web): 参考估价不当硬上限、对话 0 元预算可抽取、合作商品名不写死人数 |
| `d04673d` | feat(ops): Docker 栈可配置 AI 配额与认证限流 |
| `c31b8ab` | ci: 无密钥演示栈端到端测试进入 CI |
| `76089f6` | test(e2e): 修复 demo-flow 的响应监听竞态与文案检查空等 |

### Status

[OK] **Completed**


## Session 9: 拆分 PlanModule 与 SceneModule
<!-- trellis-session: v=2 fp=91b2bfe9bf42d496 -->

**Date**: 2026-12-03
**Task**: 拆分 PlanModule 与 SceneModule
**Branch**: `worktree-split-modules`

### Summary

PlanModule 1470→114、SceneModule 1274→169 行（5 个 hook、15 个区块组件、3 个纯函数模块，单测 +40 共 238）；trellis-check 逐行比对无行为漂移；演示栈四组 E2E 与真实模型识图 3/3、全流程 17/17 通过。另修拆分中发现的四个既有问题（重新选择无效、锚点缺失、历史主题选用落空、下载文件名）。

### Git Commits

| Hash | Message |
|------|---------|
| `32bfefe` | chore(task): 规划 split-modules（拆分 PlanModule 与 SceneModule） |
| `45f777a` | refactor(web): 拆分 PlanModule 与 SceneModule（搬移不改写） |

### Status

[OK] **Completed**


## Session 10: 对话结构化事件与调整卡流程校验
<!-- trellis-session: v=2 fp=87a16e1416c61184 -->

**Date**: 2026-12-03
**Task**: 对话结构化事件与调整卡流程校验
**Branch**: `worktree-chat-events`

### Summary

调整卡 / 建议方向改由后端解析（golden 39 条与原 TS 逐字一致，3000 条随机差分 0 不一致），以 sceneflow SSE 事件在 [DONE] 前下发，前端只用事件建卡；应用调整时流程排序并提示缺时长 / 开始时间待定 / 重叠 / 超总时长。pytest 357、单测 266、演示栈四组 E2E、真实模型全流程 17/17；抽奖用例暴露模型 scheduleAdd 缺时长（卡片已提示），提示词修复另立任务。

### Git Commits

| Hash | Message |
|------|---------|
| `c0e891a` | chore(task): 规划 chat-events（对话结构化事件与调整卡流程校验） |
| `530d75d` | feat(ai): 对话回复由后端解析调整卡与建议方向，以 SSE 事件下发 |
| `78ea8b3` | feat(web): 以后端事件生成调整卡与方向卡；应用调整时校验流程 |
| `0d8c4c6` | docs: 规范记录对话事件契约与流程校验；README 更新解析归属 |

### Status

[OK] **Completed**


## Session 11: 新增环节必须带时长并消除重叠
<!-- trellis-session: v=2 fp=3bc3578ba526e55d -->

**Date**: 2026-12-03
**Task**: 新增环节必须带时长并消除重叠
**Branch**: `worktree-prompt-schedule-add`

### Summary

抽奖复测暴露 scheduleAdd 缺时长。根因：方案实况流程行只给开始时间（模型看不到环节何时结束）+ 准则 18 未要求时长、schedulePatch 禁写连带字段。实况补时长，准则 18 要求 time/duration 并消除重叠，promptVersion 2026-12-03.1；新增 2 条评测，放宽 2 条过严预算断言。真实评测 21/21，抽奖复测 9/9，全流程 17/17，pytest 361。

### Git Commits

| Hash | Message |
|------|---------|
| `668b831` | fix(ai): 新增环节必须带时长并消除重叠；方案实况补上环节时长 |
| `2669656` | docs: 规范记录方案实况须含推理所需字段；README 评测与测试计数 |

### Status

[OK] **Completed**
