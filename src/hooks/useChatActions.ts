import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ProjectPersistence } from '@/hooks/useProjectPersistence';
import type { useChatLog } from '@/hooks/useChatLog';
import { resolveSceneStyle, submitSceneGeneration } from '@/services/sceneGen';
import type { ChatMessage, ProjectData, SceneState } from '@/types/types';

type ModuleKey = 'plan' | 'scene' | 'budget';

/** 对话触发的生成与跳转：方案 / 主题 / 文案 / 布置效果图分发（共用全局任务锁）、成果页签定位、
 *  模块任务结果写入对话、预览弹窗「去处理」定位、生图失败反馈 */
export function useChatActions({
  id,
  data,
  patch,
  patchNow,
  appendChat,
  patchChat,
  aiTask,
  taskLocked,
  taskLabel,
  modTab,
  setModTab,
  setAiPanel,
  setAiOpen,
  setFreshTabs,
  setAllCollapsed,
  setPreviewOpen,
}: Pick<ProjectPersistence, 'data' | 'patch' | 'patchNow'> &
  Pick<ReturnType<typeof useChatLog>, 'appendChat' | 'patchChat'> & {
    id: string | undefined;
    aiTask: { label: string } | null;
    taskLocked: boolean;
    taskLabel: string;
    modTab: string | null;
    setModTab: Dispatch<SetStateAction<string | null>>;
    setAiPanel: Dispatch<SetStateAction<boolean>>;
    setAiOpen: Dispatch<SetStateAction<boolean>>;
    setFreshTabs: Dispatch<SetStateAction<ModuleKey[]>>;
    setAllCollapsed: Dispatch<SetStateAction<boolean>>;
    setPreviewOpen: Dispatch<SetStateAction<boolean>>;
  }) {
  /* 对话入口 → 打开需求摘要（活动方案页签+滚动）与场景生成（切页签+滚到布置要求） */
  const [reqSignal, setReqSignal] = useState(0);
  /* 预览「未知条件→去处理」：直接打开全部字段编辑并定位未确定项 */
  const [reqEditSignal, setReqEditSignal] = useState(0);
  const [sceneSignal, setSceneSignal] = useState(0);
  /** 对话内「生成完整方案」信号：触发 PlanModule 复用按钮同一生成流程（含补问/替换确认/会话概览） */
  /* 触发来源随任务入口传递：对话分发复用用户原消息（不追加第二条用户请求），
   * 按钮触发才由模块合成一条对应用户请求 */
  const [schemeSignal, setSchemeSignal] = useState<{ seq: number; viaChat: boolean } | null>(null);
  /* 对话明确「只改主题」：与主题按钮同一草稿确认链路（新主题先入会话待确认，确认才替换） */
  const [themeSignal, setThemeSignal] = useState<{ seq: number; viaChat: boolean; text?: string } | null>(null);
  /* 对话明确请求单独生成文案：复用文案按钮同一流程（任务锁/草稿确认/概述共用） */
  const [copiesSignal, setCopiesSignal] = useState<{ seq: number; viaChat: boolean } | null>(null);
  /* 生图任务提交中（防快速连点重复提交生图任务） */
  const sceneSubmittingRef = useRef(false);

  /* 对话明确请求单独生成文案：复用文案按钮同一流程（任务锁/待确认草稿/内容概述共用），不动方案其余部分 */
  const handleCopiesFromChat = useCallback(
    (_text: string): boolean => {
      /* 重新发起同任务：旧失败消息的重试入口标记失效（防止成功后再点旧入口重复执行） */
      /* 标记旧失败重试入口失效：基于 prev 的函数式更新——并发时闭包快照不含刚 append 的用户原文，
       * 直接覆盖会把本次用户消息抹掉（忙碌期间/完成后/刷新后都看不到原文） */
      patchChat((log) =>
        log.some((m) => m.retryAction && !m.retryAction.resolved && m.retryAction.kind === 'copies')
          ? log.map((m) => (m.retryAction && !m.retryAction.resolved && m.retryAction.kind === 'copies' ? { ...m, retryAction: { ...m.retryAction, resolved: true } } : m))
          : log
      );
      if (aiTask) {
        toast.info('当前有 AI 任务进行中，请稍候再生成文案～');
        return true;
      }
      setModTab('plan');
      setAiPanel(true);
      setCopiesSignal((v) => ({ seq: (v?.seq ?? 0) + 1, viaChat: true }));
      return true;
    },
    [aiTask, patchChat]
  );

  /* 同步标签「查看」→ 切到活动方案页签（桌面先展开成果栏）并滚动到需求摘要 */
  const openRequirements = useCallback(() => {
    setModTab('plan');
    setAiPanel(true);
    setTimeout(() => document.getElementById('req-summary-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  }, []);
  /* 对话「生成布置效果」→ 切到场景页签并滚到布置要求（用户确认才生图） */
  const openSceneFromChat = useCallback(() => {
    /* 事件处理守卫：与按钮外观/aria 同一忙碌状态（防键盘或辅助技术绕过 disabled） */
    if (taskLocked) {
      toast.info(`${taskLabel ?? 'AI 任务'}进行中，请稍后再生成布置效果`);
      return;
    }
    setModTab('scene');
    setAiPanel(true);
    setSceneSignal((v) => v + 1);
  }, [taskLocked, taskLabel]);

  /** AI 策划伙伴在对话中直接唤起场地布置生图（与「生成布置效果图」按钮同源共用同一流程） */
  const triggerSceneFromAi = useCallback(
    async (opts?: { density?: 'simple' | 'medium' | 'rich'; tags?: string[]; extra?: string; style?: string }) => {
      if (!data) return { ok: false, message: '项目未就绪' };
      /* 全局任务锁：文本生成进行中不允许同时生图（同一活动同一时间只允许一个 AI 任务） */
      if (aiTask) return { ok: false, busy: true, message: '当前有 AI 任务进行中，请稍候再生成布置图…' };
      if (!data.scene?.beforeUrl) {
        return { ok: false, needsBefore: true, message: '缺少场地原图' };
      }
      if (data.scene.genTask?.status === 'querying') {
        return { ok: false, busy: true, message: '布置效果图正在生成中，请稍候片刻…' };
      }
      /* 提交中防重入：快速连点只提交一次 */
      if (sceneSubmittingRef.current) {
        return { ok: false, busy: true, message: '正在提交生成任务，请稍候…' };
      }
      sceneSubmittingRef.current = true;
      try {
        const { taskId, prompt } = await submitSceneGeneration(data, opts);
        /* 任务与要求快照绑定当时原图：晚到结果据此判定是否作废 */
        const snap: NonNullable<SceneState['genTask']> = {
          taskId,
          status: 'querying',
          prompt,
          beforeUrl: data.scene.beforeUrl,
          /* 与生成请求、「要求已变化」比较同一解析规则（用户手选风格优先于视觉主题） */
          style: resolveSceneStyle(data, opts?.style),
          tags: opts?.tags ?? data.scene.tags,
          density: opts?.density ?? data.scene.density ?? 'medium',
          extra: opts?.extra ?? data.scene.extra,
          submittedAt: Date.now(),
        };
        patchNow({ scene: { ...data.scene, genTask: snap } });
        /* 任务启动确认消息单点写入（对话触发与场景卡按钮共用同一路径）：末条为 assistant，
         * 刷新/切页回来不误报「回复未完成」，也不诱导重复触发生图 */
        appendChat({
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: `收到！我正在依据当前场地原图与已确认的布置要求生成效果图（约需 1–2 分钟）。\n\n我会严格保留场地原有的建筑结构与门窗透视，仅布置可移动软装。生成期间你可以自由阅读或切换页面，任务进度会自动恢复；完成后我会在对话中直接呈现对比效果。`,
          ts: Date.now(),
        });
        return { ok: true, taskId };
      } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : '提交生成失败，请重试' };
      } finally {
        sceneSubmittingRef.current = false;
      }
    },
    [data, patchNow, aiTask, appendChat]
  );

  /** 成果更新标签「查看」入口：切到对应成果页签并确保可见；移动端先收起 AI 抽屉，并用 toast 明确反馈成果位置 */
  const openModuleTab = useCallback(
    (module: 'plan' | 'scene' | 'budget', focusKey?: string) => {
      setModTab(module);
      setAiPanel(true);
      setAiOpen(false);
      setFreshTabs((prev) => prev.filter((m) => m !== module));
      /* 展开目标模块的全部卡片（此前仅切页签：卡片全收起时目标内容仍不可见）；
       * 关键：必须同时解除全局收起 allCollapsed（卡片 open = !(allCollapsed || collapsed[k])，
       * 只清明细不清全局时全部卡片仍处于折叠——这就是「定位后目标卡仍折叠」的根因） */
      setAllCollapsed(false);
      const SECTIONS: Record<'plan' | 'scene' | 'budget', string[]> = {
        plan: ['directions', 'theme', 'schedule', 'copies'],
        scene: ['venue', 'reqs', 'effect'],
        budget: ['budget', 'materials', 'refs', 'tasks'],
      };
      const ui = data?.ui;
      const collapsed = { ...(ui?.collapsed ?? {}) };
      let opened = false;
      for (const k of SECTIONS[module]) {
        if (collapsed[k]) {
          collapsed[k] = false;
          opened = true;
        }
      }
      if ((opened || ui?.allCollapsed) && data) patchNow({ ui: { ...ui, collapsed, allCollapsed: false } });
      const names = { plan: '活动方案', scene: '场景布置', budget: '预算与准备' } as const;
      const where = window.innerWidth < 768 ? '下方成果区' : '右侧成果栏';
      toast.success(`已为你打开${where}「${names[module]}」`);
      /* 待页签内容渲染后滚动定位到模块区（不止滚到面板顶部） */
      /* 卡片/字段级定位：优先滚动到目标卡锚点（sf-sec-*），无指定时滚到模块区 */
      requestAnimationFrame(() => {
        const el: HTMLElement | null =
          (focusKey
            ? (document.getElementById(focusKey.startsWith('sf-') ? focusKey : `sf-sec-${focusKey}`) ??
              document.getElementById(focusKey))
            : null) ?? document.getElementById(`mod-${module}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    },
    [data, patchNow]
  );

  /* 预览弹窗（iframe embed）内的「去处理」：校验来源与活动 ID 后关闭预览并回到本工作区定位目标，
   * 不在 iframe 内再加载第二套工作区；独立预览页（非 embed）仍走页面跳转 */
  useEffect(() => {
    const fn = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const msg = e.data as { type?: string; projectId?: string; tab?: string; field?: string } | null;
      if (!msg || msg.type !== 'sf-locate' || !msg.projectId || msg.projectId !== id) return;
      setPreviewOpen(false);
      if (msg.field === 'requirements') {
        /* 未知条件（人数/地区/日期/预算等）入口：切到活动方案并直接打开「全部字段」编辑弹窗，
         * 焦点定位第一个未确定项（可留空保存、可关闭跳过，不强迫填写） */
        setModTab('plan');
        setAiPanel(true);
        setReqEditSignal((v) => v + 1);
        return;
      }
      if (msg.tab === 'plan' || msg.tab === 'scene' || msg.tab === 'budget') openModuleTab(msg.tab, msg.field);
    };
    window.addEventListener('message', fn);
    return () => window.removeEventListener('message', fn);
  }, [id, openModuleTab, openRequirements]);

  /** 对话中明确请求生成完整方案：与右侧按钮同一能力/条件/任务锁/保存流程；
   * 无候选方向时在会话中说明并引导，有方向则交给方案模块（选择与生成分离，未要求不自动生成） */
  const handleSchemeFromChat = useCallback(
    (_text: string): boolean => {
      if (!data) return false;
      /* 重新发起同任务：旧失败消息的重试入口标记失效（防止成功后再点旧入口重复执行） */
      /* 同上：函数式更新防止抹掉刚 append 的用户原文 */
      patchChat((log) =>
        log.some((m) => m.retryAction && !m.retryAction.resolved && m.retryAction.kind === 'scheme')
          ? log.map((m) => (m.retryAction && !m.retryAction.resolved && m.retryAction.kind === 'scheme' ? { ...m, retryAction: { ...m.retryAction, resolved: true } } : m))
          : log
      );

      if (aiTask) {
        toast.info('当前有 AI 任务进行中，请稍候再生成方案～');
        return true;
      }
      const dirs = data.directions ?? [];
      const selected = dirs.find((d) => d.id === data.selectedDirectionId);
      /* 未选方向：单条明确反馈（方向为空→推荐方式；已有候选→直接去选），同一请求不再产生第二份回复 */
      if (!selected) {
        appendChat({
          id: `a-${Date.now()}`,
          role: 'assistant',
          content:
            dirs.length > 0
              ? `候选方向已经有 ${dirs.length} 个啦，先在「活动方案 → 候选方向」里点选一个，我马上按它整理完整方案（主题、流程、预算、物料、任务、文案都会生成）。`
              : '整理完整方案前需要先定一个大方向～\n\n你可以告诉我活动想要的风格或重点（比如「轻松聊天为主」「想要互动游戏」），我来推荐几个候选方向；选好后再让我按该方向整理完整方案。',
          ts: Date.now(),
        });
        return true;
      }
      /* 已有方案时等待覆盖确认属正常待确认状态（非中断）：先给一条自然的 AI 过程说明，
       * 会话末条保持 assistant，不触发「回复未完成」误报；取消亦有正常结束反馈 */
      const hasScheme = (data.schedule?.length ?? 0) > 0;
      if (hasScheme) {
        appendChat({
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: `收到！按「${selected.name}」重新生成前，先确认整套替换范围——上面弹出了覆盖确认：确认后我开始重写全部内容（主题、流程、预算、物料、任务、文案，含手动修改都会替换）；取消则现有方案原样保留，不算失败也不会重复生成。`,
          ts: Date.now(),
        });
      }
      setSchemeSignal((v) => ({ seq: (v?.seq ?? 0) + 1, viaChat: true }));
      return true;
    },
    [data, aiTask, appendChat, patch]
  );

  /** 对话中明确请求只改主题（主题名/口号/亮点）：走主题模块同一草稿链路——
   * 新主题先作为待确认草稿进入会话，用户确认后才替换主题字段，取消保留旧主题；
   * 其余模块（流程/预算/物料/任务/文案）一律不动；讨论类主题建议不进此分发 */
  const handleThemeFromChat = useCallback(
    (text: string): boolean => {
      if (!data) return false;
      /* 重新发起同任务：旧失败消息的重试入口标记失效（防止成功后再点旧入口重复执行） */
      /* 同上：函数式更新防止抹掉刚 append 的用户原文 */
      patchChat((log) =>
        log.some((m) => m.retryAction && !m.retryAction.resolved && m.retryAction.kind === 'theme')
          ? log.map((m) => (m.retryAction && !m.retryAction.resolved && m.retryAction.kind === 'theme' ? { ...m, retryAction: { ...m.retryAction, resolved: true } } : m))
          : log
      );

      if (aiTask) {
        toast.info('当前有 AI 任务进行中，请稍候再生成主题～');
        return true;
      }
      /* 用户原文随信号传递：主题生成据此采用用户选中的那组内容（名称/口号/亮点），不再另行创作 */
      setThemeSignal((v) => ({ seq: (v?.seq ?? 0) + 1, viaChat: true, text }));
      return true;
    },
    [aiTask, patchChat]
  );

  /* 模块内 AI 任务结果以自然消息进入策划对话（真实发生才记录，不额外调用 AI 写寒暄）；
   * actionTag：成功写入成果后附加「已更新到XX」标签与查看入口 */
  const logTaskToChat = useCallback(
    (
      msg: string,
      actionTag?: ChatMessage['actionTag'],
      draft?: { kind: 'theme' | 'copies'; theme?: ProjectData['theme']; copies?: ProjectData['copies'] },
      retry?: { kind: 'theme' | 'copies' | 'scheme' }
    ) => {
      appendChat({
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: msg,
        actionTag,
        ts: Date.now(),
        /* 待确认草稿随消息持久化：刷新/重进保持待确认，确认动作只在草稿卡上发生 */
        ...(draft
          ? {
              draftCard: {
                ...draft,
                /* 快照原值：差异展示固定用草稿创建时的原主题，不随当前成果漂移 */
                ...(draft.kind === 'theme' ? { origTheme: data?.theme } : {}),
                status: 'pending' as const,
              },
            }
          : {}),
        /* 失败消息的手动重试入口随消息持久化：刷新后仍可点击，继续原任务不追加用户请求 */
        ...(retry ? { retryAction: { ...retry } } : {}),
      });
      /* 成果更新且对应页签未处于活跃浏览时，卡片收起态显示红点提示（不强制展开） */
      if (actionTag && actionTag.module !== modTab) {
        setFreshTabs((prev) => (prev.includes(actionTag.module) ? prev : [...prev, actionTag.module]));
      }
    },
    [appendChat, modTab, data]
  );

  /** 模块按钮触发的生成：先在会话流插入一条自然用户请求（与直接对话同一任务，仅一次模型调用） */
  const logUserRequest = useCallback(
    (msg: string) => {
      appendChat({ id: `u-${Date.now()}`, role: 'user', content: msg, ts: Date.now() });
      /* 移动端模块主区触发时展开 AI 抽屉；桌面端会话常驻左侧，不再弹出第二个聊天窗 */
      if (window.innerWidth < 768) setAiOpen(true);
    },
    [appendChat]
  );

  /* 生图任务失败：在会话中明确反馈并保留旧结果（按 taskId 去重，刷新/切页不重复发送） */
  useEffect(() => {
    const t = data?.scene?.genTask;
    if (!t?.taskId || t.status !== 'failed' || !data) return;
    const failId = `scene-fail-${t.taskId}`;
    if ((data.chatLog ?? []).some((m) => m.id === failId)) return;
    appendChat({
      id: failId,
      role: 'assistant',
      content: `抱歉，这次布置效果图生成没能完成（${t.error ?? '原因待确认'}）。已有的场地照片与成果都已保留，你可以调整布置要求后再试一次，或直接和我聊聊想怎么调整～`,
      ts: Date.now(),
    });
  }, [data?.scene?.genTask?.taskId, data?.scene?.genTask?.status, data?.chatLog, appendChat, data]);

  return {
    reqSignal,
    reqEditSignal,
    sceneSignal,
    schemeSignal,
    themeSignal,
    copiesSignal,
    handleCopiesFromChat,
    openRequirements,
    openSceneFromChat,
    triggerSceneFromAi,
    openModuleTab,
    handleSchemeFromChat,
    handleThemeFromChat,
    logTaskToChat,
    logUserRequest,
  };
}
