import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { aiChat, classifyAiError, sanitizeDirection } from '@/services/ai';
import { genId } from '@/services/api';
import { missingConditions } from '@/services/factsMerge';
import { buildSuppConditions } from '@/services/requirementsEdit';
import { buildCopiesResult, buildSchemeResult, type SchemeJson } from '@/services/schemeResult';
import { cleanEmphasisText } from '@/services/textFormat';
import { resolveSelectedTheme } from '@/services/themeResolve';
import type { Direction, ProjectData } from '@/types/types';

export interface PlanGenerationOptions {
  data: ProjectData;
  /** 更新 data（触发工作台统一自动保存） */
  patch: (partial: Partial<ProjectData>) => void;
  /** 最新已提交的项目快照（持久化层提供）：异步生成返回后读它 */
  getLatestData?: () => ProjectData | null;
  /** 对话内明确请求生成完整方案：复用按钮同一生成流程（补问/替换确认/概览消息全保留）；
   * viaChat=true 表示由对话分发触发——用户原文已在会话中，模块不再合成第二条用户请求 */
  schemeSignal?: { seq: number; viaChat: boolean } | null;
  /** 对话明确「只改主题」：复用主题按钮同一草稿链路（新主题先待确认，确认才替换）；
   * viaChat=true 时用户原文已在会话中，不合成第二条用户请求 */
  themeSignal?: { seq: number; viaChat: boolean; text?: string } | null;
  /** 策划对话（只读）：用户选择已有主题建议时，程序定位上文候选完整内容（不经模型转述） */
  chatLog?: ReadonlyArray<{ role: string; content: string; draftCard?: { kind: string; theme?: ProjectData['theme'] } | null }>;
  /** 对话明确请求单独生成文案（不重写方案其余部分）：复用 doGenCopies 同一流程；
   * viaChat=true 时用户原文已在会话中，不再合成第二条用户请求 */
  copiesSignal?: { seq: number; viaChat: boolean } | null;
  /** 模块内 AI 任务结果以自然消息进入策划对话（同一份项目数据，不重复调用 AI 写寒暄）；
   * draft：主题/文案替换生成结果作为待确认草稿随消息展示（不直接写入成果，用户确认后落地） */
  onTaskLog?: (
    msg: string,
    actionTag?: { label: string; module: 'plan' | 'scene' | 'budget' },
    draft?: { kind: 'theme' | 'copies'; theme?: ProjectData['theme']; copies?: ProjectData['copies'] },
    /** 失败消息附带的手动重试入口（随消息持久化，点击继续原任务） */
    retry?: { kind: 'theme' | 'copies' | 'scheme' }
  ) => void;
  /** 按钮触发生成前，先在会话流插入一条自然用户请求（与直接对话同任务，只调用一次模型） */
  onUserRequest?: (msg: string) => void;
  /** 全局任务锁：任一 AI 任务（含对话/生图）进行中时为 true，禁用全部生成入口防并发覆盖 */
  taskLocked?: boolean;
  /** 任务开始/结束回调（Workbench 统一登记全局任务，驱动所有入口禁用与状态展示） */
  onTaskBegin?: (label: string) => void;
  onTaskEnd?: () => void;
}

/** 方案模块的二次确认弹窗状态（生成替换确认、删除确认共用） */
export type PlanConfirmState = {
  onCancel?: () => void;
  open: boolean;
  title: string;
  description: string;
  confirmText?: string;
  destructive?: boolean;
  onConfirm: () => void;
};

/**
 * 方案模块的 AI 生成流程：创意方向 / 主题 / 完整方案 / 文案的生成与替换确认、生成前补充卡、
 * 刷新后待确认操作恢复、对话分发的 *Signal 触发。
 * 异步生成返回后一律读 getLatestData()（本组件在 Tabs 切走时会卸载，不能用 data 的 ref 代替）。
 */
export function usePlanGeneration({
  data,
  patch,
  getLatestData,
  schemeSignal,
  themeSignal,
  copiesSignal,
  chatLog,
  onTaskLog,
  onUserRequest,
  taskLocked,
  onTaskBegin,
  onTaskEnd,
}: PlanGenerationOptions) {
  const [genLoading, setGenLoading] = useState<'directions' | 'scheme' | 'theme' | 'copies' | null>(null);
  /* 确认路径标志：区分「确认后关闭」与「真实取消」，杜绝确认成功仍发取消消息 */
  const confirmRef = useRef(false);
  const [confirmState, setConfirmState] = useState<PlanConfirmState>({
    open: false,
    title: '',
    description: '',
    onConfirm: () => {},
  });

  const directions = data.directions ?? [];

  /* ---------- 生成：创意方向 ---------- */
  /* 更新/生成方向：与重新生成方案同一确认通道——已有候选方向时先二次确认，防止误触整批替换 */
  const genDirections = () => {
    /* 全局任务锁：任一 AI 任务进行中（含首轮对话/生图）不允许并发生成，防先后覆盖 */
    if (taskLocked || genLoading) return;
    if (directions.length > 0) {
      patch({ pendingConfirm: { kind: 'directions', directionId: '', viaChat: false, ts: Date.now() } });
      setConfirmState({
        open: true,
        title: '确认更新候选方向？',
        description: '更新会整批替换当前候选方向，并清除已选中的方向（已有方案内容不受影响）。确定要换一批方向吗？',
        confirmText: '确认更新',
        destructive: true,
        onConfirm: () => void doGenDirections(false),
        onCancel: () => {
          patch({ pendingConfirm: null });
          toast.info('已取消，现有候选方向保持不变');
        },
      });
      return;
    }
    void doGenDirections(false);
  };

  const doGenDirections = async (viaChat: boolean) => {
    if (taskLocked || genLoading) return;
    setGenLoading('directions');
    onTaskBegin?.('AI 正在构思创意方向…');
    /* 按钮即对话：先在会话流插入自然用户请求（不额外调用模型写请求寒暄） */
    onUserRequest?.(
      `请结合我们当前讨论，重新给我几个活动方向${viaChat || directions.length > 0 ? '（换一批不一样的）' : ''}。`
    );
    try {
      const { json } = await aiChat('directions', data, '', () => undefined);
      const parsed = json as { directions?: unknown[] } | null;
      if (parsed?.directions?.length) {
        /* 逐条字段级校验（名称/风格长度与非法字符拦截，杜绝协议串漏出或拆错后写入） */
        const list = parsed.directions
          .map((d) => sanitizeDirection(d, genId))
          .filter((d): d is Direction => !!d)
          .slice(0, 3);
        if (list.length === 0) {
          onTaskLog?.('这次方向生成的内容没通过格式校验，已有的候选方向都原样保留，稍后再试一次～');
          toast.error('生成结果校验未通过，请重试');
          return;
        }
        patch({ directions: list, selectedDirectionId: undefined });
        toast.success(`已生成 ${list.length} 个创意方向`);
        onTaskLog?.(
          `我重新整理了 ${list.length} 个创意方向（${list.map((d) => d.name).join('、')}），已加入「候选方向」区，点击即可选中。`,
          { label: '已更新到候选方向', module: 'plan' }
        );
      } else {
        onTaskLog?.('这次方向生成没能解析出有效结果，已有的候选方向都还在，稍后可以再试一次～');
        toast.error('生成结果解析失败，请重试');
      }
    } catch (e) {
      console.error(e);
      onTaskLog?.('方向生成失败了，你现有的候选方向和方案都没有被动到，稍后再试一次吧～');
      toast.error('生成失败，请重试');
    } finally {
      setGenLoading(null);
      onTaskEnd?.();
    }
  };

  /* ---------- 生成：仅主题（不生成流程/预算/物料/任务/文案） ----------
   * 已有主题：生成结果先作为待确认草稿进入会话（展示新主题名/口号/亮点与替换范围），确认后才写入，取消保留旧稿；
   * 初次目标为空：直接形成初稿写入（无可替换内容，无需确认） */
  const doGenTheme = async (viaChat = false, userText = '') => {
    if (taskLocked || genLoading) return;
    setGenLoading('theme');
    onTaskBegin?.('AI 正在构思活动主题…');
    /* 对话分发触发时用户原文已在会话中（「只改主题…其余不要动」），不合成第二条用户请求 */
    if (!viaChat) {
      onUserRequest?.('请只重新想一个活动主题（主题名、口号、亮点），流程、预算、物料、任务和文案都不要动。');
    }
    if (data.theme?.name) {
      onTaskLog?.('正在重新构思主题：完成后会先把新主题给你过目，你确认后才会替换现有主题；在此之前右侧成果保持原样。');
    }
    try {
      /* 用户已选内容优先程序化采用（不经模型转述，杜绝缩写/缺首字）：上文候选可定位 → 直接构造草稿；
       * 引用确实不唯一/无法定位 → 正常走模型生成（提示词已要求逐字采用用户句内容），不再让模型自由转述已选内容 */
      const picked = userText ? resolveSelectedTheme(userText, chatLog ?? []) : null;
      if (picked) {
        const newTheme = { ...data.theme, name: picked.name, slogan: picked.slogan || data.theme?.slogan || '', highlights: picked.highlights };
        if (!data.theme?.name) {
          patch({ theme: newTheme });
          toast.success('活动主题初稿已生成');
          onTaskLog?.(
            `主题已按你的选择定为「${newTheme.name}」${newTheme.slogan ? `，口号「${newTheme.slogan}」` : ''}，亮点 ${newTheme.highlights.length} 条。只更新了主题本身，流程、预算、物料、任务与文案全部保持原样。`,
            { label: '已更新到活动主题', module: 'plan' }
          );
        } else {
          onTaskLog?.(
            `已按你选中的「${newTheme.name}」整理主题草稿：名称/口号/亮点为选定内容的完整原文，未经改写。确认后只替换主题名、口号与亮点；流程、预算、物料、任务与文案（含手动修改）全部保持原样。`,
            undefined,
            { kind: 'theme', theme: newTheme }
          );
          toast.info('主题草稿已按你的选择整理好，请在对话中确认');
        }
        return;
      }
      const { json } = await aiChat('theme', data, userText, () => undefined);
      const t = (json as { theme?: { name?: string; slogan?: string; highlights?: string[] } } | null)?.theme;
      if (t?.name?.trim()) {
        const highlights = (t.highlights ?? [])
          .filter((h) => typeof h === 'string' && h.trim())
          .map((h) => cleanEmphasisText(h.trim()));
        const newTheme = { ...data.theme, name: cleanEmphasisText(t.name.trim()), slogan: cleanEmphasisText(t.slogan?.trim() ?? data.theme?.slogan ?? ''), highlights };
        if (!data.theme?.name) {
          /* 初次生成：直接形成初稿 */
          patch({ theme: newTheme });
          toast.success('活动主题初稿已生成');
          onTaskLog?.(
            `新主题定为「${t.name.trim()}」${t.slogan?.trim() ? `，口号「${t.slogan.trim()}」` : ''}${highlights.length > 0 ? `，亮点 ${highlights.length} 条` : ''}。只更新了主题本身，流程、预算、物料、任务与文案全部保持原样。`,
            { label: '已更新到活动主题', module: 'plan' }
          );
        } else {
          /* 已有主题：待确认草稿（不直接替换，刷新也保留待确认状态） */
          onTaskLog?.(
            `新主题已整理好：「${t.name.trim()}」${t.slogan?.trim() ? `，口号「${t.slogan.trim()}」` : ''}${highlights.length > 0 ? `，亮点 ${highlights.length} 条` : ''}。确认后只替换主题名、口号与亮点；流程、预算、物料、任务与文案（含手动修改）全部保持原样。`,
            undefined,
            { kind: 'theme', theme: newTheme }
          );
          toast.info('新主题已整理好，请在对话中确认是否替换');
        }
      } else {
        /* 格式不符（服务成功返回但内容不是主题格式）≠ 服务失败：分开提示，都给手动重试入口 */
        onTaskLog?.(
          '主题生成返回的内容不符合主题格式（没解析出主题名），现有主题原样保留；可点击下方重试本操作～',
          undefined,
          undefined,
          { kind: 'theme' }
        );
        toast.error('主题生成返回格式异常，可点击重试');
      }
    } catch (e) {
      console.error(e);
      const ei = classifyAiError(e);
      onTaskLog?.(
        `${ei.userMessage}，现有主题与其它内容都完好保留。${ei.waitHint ?? ''}～`,
        undefined,
        undefined,
        { kind: 'theme' }
      );
      toast.error(`${ei.userMessage}，可点击重试`);
    } finally {
      setGenLoading(null);
      onTaskEnd?.();
    }
  };
  const tryGenTheme = () => {
    /* 已有主题：先二次确认再发起 AI 调用，防误触覆盖（生成结果仍先进待确认草稿卡）；
     * 首次生成（无主题）不弹确认 */
    if (taskLocked || genLoading) return;
    if (data.theme) {
      setConfirmState({
        open: true,
        title: '确认重新生成主题？',
        description: '将重新生成活动主题（名称、口号、亮点）；现有主题（含手动修改）会在新内容确认后被替换。确定要重新生成吗？',
        confirmText: '确认重新生成',
        destructive: true,
        onConfirm: () => void doGenTheme(),
        onCancel: () => toast.info('已取消，现有主题保持不变'),
      });
      return;
    }
    void doGenTheme();
  };

  /* 对话明确「只改主题」：与按钮同一草稿链路（待确认草稿卡/确认只替换主题字段/取消保留旧主题） */
  const lastThemeSeqRef = useRef(0);
  useEffect(() => {
    if (!themeSignal || themeSignal.seq === lastThemeSeqRef.current) return;
    lastThemeSeqRef.current = themeSignal.seq;
    if (taskLocked || genLoading) {
      toast.info('当前有 AI 任务进行中，请稍候再生成主题～');
      return;
    }
    void doGenTheme(themeSignal.viaChat, themeSignal.text ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeSignal]);

  /* ---------- 生成：完整方案 ---------- */
  /** latestConds：调用方刚写入、本次渲染闭包里还看不到的最新条件（补条件弹窗），缺省用当前 data。
   * 不叫 fresh：组件已有同名 prop（新内容红点），避免遮蔽 */
  const doGenScheme = async (
    selected: NonNullable<ReturnType<typeof directions.find>>,
    suppText?: string,
    viaChat = false,
    latestConds?: Pick<ProjectData, 'requirements' | 'budget'>
  ) => {
    if (taskLocked || genLoading) return;
    const cur: ProjectData = latestConds ? { ...data, ...latestConds } : data;
    setGenLoading('scheme');
    onTaskBegin?.(`AI 正在按「${selected.name}」整理完整方案…`);
    /* 按钮即对话：按钮触发时用户请求先入会话流；对话分发触发时用户原文已在会话中，
     * 不再合成第二条用户请求（避免一次操作伪造两次请求） */
    if (!viaChat) {
      onUserRequest?.(
        `请结合我们刚才聊到的内容，按「${selected.name}」这个方向整理一份完整方案（主题、流程、预算、物料、任务和文案都要）。${suppText ?? ''}`
      );
    }
    /* 过程进入同一对话：开始时说明正在做什么、更新哪里（完成后另有结果消息，不额外调用 AI 写寒暄） */
    onTaskLog?.(
      `正在按「${selected.name}」方向整理完整方案：主题、流程、预算、物料、任务与文案都会生成，约需 1–2 分钟；完成后更新到对应模块，可在这里继续讨论调整。`
    );
    try {
      const { json } = await aiChat('scheme', cur, `已选定方向：「${selected.name}」（${selected.style}）`, () => undefined);
      const parsed = json as SchemeJson | null;
      if (parsed?.theme || parsed?.schedule?.length) {
        /* 生成返回后一律读持久化层的最新状态：生成约 1–2 分钟，期间预算模块仍可编辑；用开始时的 cur 写回会把
         * 刚改的预算上限覆盖回旧值（requirements.budget 却是新值），概览也会把刚补的条件列为待确认。
         * 不能用本组件的闭包或 ref：切到「预算与准备」页签时本组件已卸载，ref 停在卸载那一刻 */
        const now = getLatestData?.() ?? cur;
        /* 补 id、时长收敛、文案时间同步与事实校验、概览六行拼装：纯计算见 services/schemeResult */
        const { patch: schemePatch, durNote, overview } = buildSchemeResult(parsed, now, selected.name);
        patch(schemePatch);

        if (durNote.length > 0) onTaskLog?.(`时长校验：${durNote.join('；')}。`);
        toast.success('完整方案已生成，可继续编辑调整');
        onTaskLog?.(overview, { label: '已更新到完整方案', module: 'plan' });
      } else {
        onTaskLog?.('方案生成没能解析出有效内容，你现有的方案与所有手动修改都原样保留，稍后再试一次吧～');
        toast.error('方案生成未完成，请重试');
      }
    } catch (e) {
      console.error(e);
      onTaskLog?.('完整方案生成失败了，现有方案内容与手动修改都完好保留，稍后可以再试～');
      toast.error('方案生成失败，请稍后重试');
    } finally {
      setGenLoading(null);
      onTaskEnd?.();
    }
  };

  /* 方案前补问：不看缺几项，只看是否影响当前建议——人数（座位/物料/预算估算）与地区（场地/本地建议）任一缺失时先给可跳过的补充卡；每次最多问这 2 项，预算/日期留待定不追问 */
  const [suppOpen, setSuppOpen] = useState(false);
  const [suppSelected, setSuppSelected] = useState<NonNullable<ReturnType<typeof directions.find>> | null>(null);
  const [suppDraft, setSuppDraft] = useState({ headcount: '', region: '', budget: '', date: '' });
  const suppMissing = useMemo(
    () => missingConditions(data.requirements, data.budget),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.requirements, data.budget?.limit]
  );
  const applySuppAndGen = () => {
    const selected = suppSelected;
    setSuppOpen(false);
    setSuppSelected(null);
    if (!selected) return;
    /* 补充卡输入 → 需求摘要 / 预算上限 / 提示片段：纯计算见 services/requirementsEdit */
    const { requirements: r, budget: nextBudget, parts } = buildSuppConditions(data.requirements, data.budget, suppDraft);
    if (parts.length > 0) {
      patch({
        requirements: r,
        ...(nextBudget !== data.budget ? { budget: nextBudget } : {}),
      });
      toast.success(`已补充：${parts.join('；')}`);
    }
    /* 刚补充的条件直接传入：doGenScheme 的 data 是本次渲染闭包（补充前），
     * 否则生成请求、费用上限写回与汇总「尚待确认」都会用到补充前的旧条件 */
    void doGenScheme(selected, parts.length > 0 ? `补充条件：${parts.join('；')}。` : undefined, false, {
      requirements: r,
      budget: nextBudget,
    });
  };

  const genScheme = (viaChat = false): 'ok' | 'no-direction' | 'locked' => {
    const selected = directions.find((d) => d.id === data.selectedDirectionId);
    if (!selected) return 'no-direction';
    /* 全局任务锁下的按钮已禁用；此处兜底拦截（确认弹窗回调亦可能迟到） */
    if (taskLocked) return 'locked';
    /* 首次生成且直接影响建议的条件（人数/地区）缺失：先弹可跳过的补充卡（缺几项不是门槛） */
    if ((data.schedule?.length ?? 0) === 0 && suppMissing.some((k) => k === 'headcount' || k === 'region')) {
      setSuppDraft({ headcount: '', region: '', budget: '', date: '' });
      setSuppSelected(selected);
      setSuppOpen(true);
      return 'ok';
    }
    /* 已有内容时重生成先给真实弹窗确认机会：用户取消即保留旧方案，不静默覆盖手改内容 */
    if ((data.schedule?.length ?? 0) > 0) {
      /* 待确认操作持久化（目标/范围/来源快照）：刷新或重开后恢复可操作确认入口，不自动执行 */
      patch({ pendingConfirm: { kind: 'scheme', directionId: selected.id, viaChat, ts: Date.now() } });
      setConfirmState({
        open: true,
        title: '确认重新生成完整方案？',
        description: `重新生成会替换现有方案内容（主题、流程、预算明细、物料、任务与文案，含所有手动修改）。确定按「${selected.name}」重新生成吗？`,
        confirmText: '确认重新生成',
        destructive: true,
        onConfirm: () => void doGenScheme(selected, undefined, viaChat),
        /* 取消是正常结束（非失败/中断）：旧成果原样保留，不出现失败重试提示；持久化状态同步清除 */
        onCancel: () => {
          patch({ pendingConfirm: null });
          onTaskLog?.('已取消重新生成～现有方案与所有手动修改原样保留；想再生成随时点「生成方案」或在对话里说一声。');
          toast.info('已取消，现有方案保持不变');
        },
      });
      return 'ok';
    }
    void doGenScheme(selected, undefined, viaChat);
    return 'ok';
  };

  /* ---------- 待确认操作恢复：刷新/重开后由持久化状态重开确认弹窗（真实状态驱动，不自动确认/执行）。
   * 恢复前重新核对目标：方向或方案其间被编辑/删除则快照过期，清除并交用户重新发起，不直接覆盖 ---------- */
  useEffect(() => {
    const pc = data.pendingConfirm;
    if (!pc || confirmState.open) return;
    if (pc.kind === 'directions') {
      if ((data.directions ?? []).length === 0) {
        patch({ pendingConfirm: null });
        return;
      }
      setConfirmState({
        open: true,
        title: '继续上次的更新方向确认？',
        description: '刷新前你请求更新候选方向，尚未确认。更新会整批替换当前候选方向并清除已选中的方向（已有方案内容不受影响）。现在确认执行，或取消保留现有方向。',
        confirmText: '确认更新',
        destructive: true,
        onConfirm: () => void doGenDirections(pc.viaChat),
        onCancel: () => {
          patch({ pendingConfirm: null });
          toast.info('已取消，现有候选方向保持不变');
        },
      });
      return;
    }
    if (pc.kind !== 'scheme') return;
    const sel = (data.directions ?? []).find((d) => d.id === pc.directionId);
    const stillHasScheme = (data.schedule?.length ?? 0) > 0;
    if (!sel || !stillHasScheme) {
      patch({ pendingConfirm: null });
      toast.info('刷新前的重新生成请求已失效（方案或所选方向已变化），需要时请重新发起，现有内容不会被覆盖。');
      return;
    }
    setConfirmState({
      open: true,
      title: '继续上次的重新生成确认？',
      description: `刷新前你请求按「${sel.name}」重新生成完整方案，尚未确认。重新生成会替换现有方案内容（主题、流程、预算明细、物料、任务与文案，含所有手动修改）。现在确认执行，或取消保留现有方案。`,
      confirmText: '确认重新生成',
      destructive: true,
      /* 恢复执行沿用原触发来源：chat 触发不再合成用户请求（原文已在会话历史） */
      onConfirm: () => void doGenScheme(sel, undefined, pc.viaChat),
      onCancel: () => {
        patch({ pendingConfirm: null });
        onTaskLog?.('已取消重新生成～现有方案与所有手动修改原样保留；想再生成随时点「生成方案」或在对话里说一声。');
        toast.info('已取消，现有方案保持不变');
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.pendingConfirm]);

  /* 对话内明确请求生成完整方案：与按钮同一流程；未选方向已在 Workbench handleSchemeFromChat 单点反馈，此处只处理已选方向的生成 */
  const lastSchemeSeqRef = useRef(0);
  useEffect(() => {
    if (!schemeSignal || schemeSignal.seq === lastSchemeSeqRef.current) return;
    lastSchemeSeqRef.current = schemeSignal.seq;
    const r = genScheme(schemeSignal.viaChat);
    if (r === 'locked') {
      toast.info('当前有 AI 任务进行中，请稍候再生成方案～');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schemeSignal]);
  /* 对话明确请求单独生成文案（「生成文案但不要重新生成方案」）：同一 doGenCopies 流程
   * （任务锁/已有文案走待确认草稿/概述来自实际写入），方案其余部分不动 */
  const lastCopiesSeqRef = useRef(0);
  useEffect(() => {
    if (!copiesSignal || copiesSignal.seq === lastCopiesSeqRef.current) return;
    lastCopiesSeqRef.current = copiesSignal.seq;
    void doGenCopies(copiesSignal.viaChat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copiesSignal]);

  /* ---------- 生成：文案（已有文案先确认拟替换范围，取消保留原文） ---------- */
  const hasCopies = !!(data.copies?.invite?.trim() || data.copies?.hosting?.trim() || (data.copies?.onsite ?? []).some((l) => l.trim()));
  const doGenCopies = async (viaChat = false) => {
    if (taskLocked || genLoading) return;
    setGenLoading('copies');
    onTaskBegin?.('AI 正在撰写活动文案…');
    /* 对话分发触发时用户原文已在会话中，不合成第二条用户请求 */
    if (!viaChat) {
      onUserRequest?.('请结合我们当前讨论的主题和流程，重新写一版活动文案（邀请函、主持词、现场指引）。');
    }
    if (hasCopies) {
      onTaskLog?.('正在撰写新文案：完成后会先给你过目（邀请函、主持词与现场指引的新内容），确认后才会替换；现有文案在此之前保持原样。');
    }
    try {
      const { json } = await aiChat('copies', data, '', () => undefined);
      const parsed = json as ProjectData['copies'] | null;
      /* 时间区间修正、事实校验与内容概述：纯计算见 services/schemeResult.buildCopiesResult */
      const copiesRes = buildCopiesResult(parsed, data);
      if (copiesRes) {
        const { newCopies, brief } = copiesRes;
        if (!hasCopies) {
          /* 初次生成：直接形成初稿 */
          patch({ copies: newCopies });
          toast.success('文案初稿已生成');
          onTaskLog?.(`文案初稿已写好：${brief || '邀请函、主持词与现场指引'}。主题、流程、预算、物料与任务保持原样。`, {
            label: '已更新到活动文案',
            module: 'plan',
          });
        } else {
          /* 已有文案：待确认草稿（展示拟替换内容，确认后写入，取消保留旧稿） */
          onTaskLog?.(
            `新文案已整理好：${brief || '邀请函、主持词与现场指引均已改写'}。确认后替换邀请函、主持词与现场指引（含手动修改）；主题、流程、预算、物料与任务保持不变。`,
            undefined,
            { kind: 'copies', copies: newCopies }
          );
          toast.info('新文案已整理好，请在对话中确认是否替换');
        }
      } else {
        onTaskLog?.(
          '文案生成返回的内容不符合文案格式（没解析出邀请函等正文），现有文案原样保留；可点击下方重试本操作～',
          undefined,
          undefined,
          { kind: 'copies' }
        );
        toast.error('文案生成返回格式异常，可点击重试');
      }
    } catch (e) {
      console.error(e);
      const ei = classifyAiError(e);
      onTaskLog?.(
        `${ei.userMessage}，现有文案完好保留。${ei.waitHint ?? ''}～`,
        undefined,
        undefined,
        { kind: 'copies' }
      );
      toast.error(`${ei.userMessage}，可点击重试`);
    } finally {
      setGenLoading(null);
      onTaskEnd?.();
    }
  };
  const tryGenCopies = () => {
    /* 已有文案：先二次确认再发起 AI 调用，防误触覆盖（新内容生成后仍会先给你过目确认）；
     * 首次生成（无文案）不弹确认，直接形成初稿 */
    if (taskLocked || genLoading) return;
    if (hasCopies) {
      setConfirmState({
        open: true,
        title: '确认重新生成文案？',
        description: '将基于当前主题与流程重写邀请函、主持词与现场指引；现有文案（含手动修改）会在新内容确认后被替换。确定要重新生成吗？',
        confirmText: '确认重新生成',
        destructive: true,
        onConfirm: () => void doGenCopies(),
        onCancel: () => toast.info('已取消，现有文案保持不变'),
      });
      return;
    }
    void doGenCopies();
  };

  return {
    genLoading,
    confirmRef,
    confirmState,
    setConfirmState,
    genDirections,
    tryGenTheme,
    genScheme,
    doGenScheme,
    tryGenCopies,
    hasCopies,
    suppOpen,
    setSuppOpen,
    suppSelected,
    setSuppSelected,
    suppDraft,
    setSuppDraft,
    suppMissing,
    applySuppAndGen,
  };
}

export type PlanGeneration = ReturnType<typeof usePlanGeneration>;
