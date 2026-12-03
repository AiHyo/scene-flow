import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { isUnknownReqText } from '@/services/deliverables';
import { parseBudgetLimit } from '@/services/factsMerge';
import { isExplicitUnknown } from '@/services/requirementsEdit';
import type { ProjectData, ProjectRequirements, ReqSource } from '@/types/types';

export interface RequirementsEditorOptions {
  data: ProjectData;
  /** 更新 data（触发工作台统一自动保存） */
  patch: (partial: Partial<ProjectData>) => void;
  /** 外部请求打开需求摘要（对话同步标签「查看」入口） */
  openSignal?: number;
  /** 外部请求直接打开「全部字段」编辑弹窗并定位第一个未确定项（预览「未知条件→去处理」入口）；
   * 可跳过：弹窗关闭不提交、未知项可留空保存 */
  reqEditSignal?: number;
}

/* 需求字段展示配置 */
const REQ_FIELDS: { key: keyof ProjectRequirements; label: string; kind?: 'rv' }[] = [
  { key: 'visualTheme', label: '活动主题', kind: 'rv' },
  { key: 'headcount', label: '人数', kind: 'rv' },
  { key: 'budget', label: '预算', kind: 'rv' },
  { key: 'region', label: '地区', kind: 'rv' },
  { key: 'date', label: '日期', kind: 'rv' },
  { key: 'venueType', label: '场地类型', kind: 'rv' },
  { key: 'style', label: '风格', kind: 'rv' },
];

/** 需求摘要：常驻条上的即时操作（类型冲突确认 / 采纳）与「全部字段」抽屉草稿（保存 / 取消 / 定位未知项），含预算上限同步 */
export function useRequirementsEditor({ data, patch, openSignal, reqEditSignal }: RequirementsEditorOptions) {
  const [reqOpen, setReqOpen] = useState(false);
  const reqBodyRef = useRef<HTMLDivElement | null>(null);
  const focusFirstEmptyRef = useRef(false);
  /* 抽屉草稿：打开时从当前需求复制；取消不保存（已保存内容保留），保存一次性写入 */
  const [draft, setDraft] = useState<ProjectRequirements | null>(null);

  /* 对话「查看」入口：打开抽屉并滚动到需求摘要 */
  useEffect(() => {
    if (!openSignal) return;
    setDraft({ ...(data.requirements ?? {}) });
    setReqOpen(true);
    document.getElementById('req-summary-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [openSignal]);

  const req = data.requirements ?? {};

  /* ---------- 需求值更新（即时写入，用于常驻条上的采纳/冲突确认等即时操作；抽屉字段走草稿） ---------- */
  /* isExplicitUnknown 见 services/requirementsEdit */
  const setReqRV = (key: keyof ProjectRequirements, value: string) => {
    const current = req[key] as { value: string | null; source: ReqSource } | undefined;
    /* 预算字段：明确未知→取消上限；数字→同步上限；无效输入→不动上限 */
    if (key === 'budget') {
      const budget = data.budget;
      const oldLimit = budget?.limit ?? null;
      let nextLimit = oldLimit;
      if (isExplicitUnknown(value)) {
        nextLimit = null; /* 明确未知：取消旧硬约束（费用明细保留不动） */
      } else {
        const parsed = parseBudgetLimit(value);
        if (parsed != null) nextLimit = parsed;
      }
      patch({
        requirements: {
          ...req,
          [key]: {
            value: value || null,
            source: isExplicitUnknown(value) ? 'undecided' : 'confirmed',
          },
        },
        ...(nextLimit !== oldLimit ? { budget: { ...(budget ?? { limit: null, items: [] }), limit: nextLimit } } : {}),
      });
      void current;
      return;
    }
    patch({
      requirements: {
        ...req,
        [key]: { value: value || null, source: value ? 'confirmed' : 'undecided' },
      },
    });
    void current;
  };
  /* ---------- 需求抽屉草稿操作（编辑不即时落库，保存/取消见抽屉底部按钮） ---------- */
  const setDraftValue = (key: keyof ProjectRequirements, value: string) => {
    if (!draft) return;
    setDraft({ ...draft, [key]: value || undefined });
  };
  const setDraftRV = (key: keyof ProjectRequirements, value: string) => {
    if (!draft) return;
    setDraft({
      ...draft,
      [key]: { value: value || null, source: value ? ('confirmed' as const) : ('undecided' as const) },
    });
  };
  /* 预览「未知条件→去处理」：直接打开全部字段编辑并定位第一个未确定项（不强迫填写，可留空保存/关闭） */
  useEffect(() => {
    if (!reqEditSignal) return;
    setDraft({ ...req });
    setReqOpen(true);
    focusFirstEmptyRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqEditSignal]);
  /* 弹窗渲染后把焦点放到第一个未填写字段（仅在明确请求定位时，不抢普通打开的焦点） */
  useEffect(() => {
    if (!reqOpen || !focusFirstEmptyRef.current) return;
    const t = setTimeout(() => {
      const inputs = reqBodyRef.current?.querySelectorAll<HTMLInputElement>('input, textarea') ?? [];
      /* 未知=空串或「还没想好/日期待定」类占位串（与预览/PDF 同一判定）：焦点定位相应未知字段，
       * 不因占位串非空而落到开头（活动目标） */
      const empty = Array.from(inputs).find((el) => !el.value.trim() || isUnknownReqText(el.value));
      empty?.focus();
      empty?.scrollIntoView({ block: 'center' });
      focusFirstEmptyRef.current = false;
    }, 60);
    return () => clearTimeout(t);
  }, [reqOpen]);

  const openReqDrawer = (focusFirstEmpty = false) => {
    setDraft({ ...req });
    setReqOpen(true);
    focusFirstEmptyRef.current = focusFirstEmpty;
  };
  const cancelReqDrawer = () => {
    setReqOpen(false);
    setDraft(null);
  };
  const saveReqDrawer = () => {
    if (!draft) return;
    /* 预算字段：与旧表单同规则同步上限（明确未知→取消；数字→更新；无效→不动） */
    const bv = (draft.budget?.value as string | null) ?? '';
    const oldLimit = data.budget?.limit ?? null;
    let nextLimit = oldLimit;
    if (isExplicitUnknown(bv)) nextLimit = null;
    else {
      const parsed = parseBudgetLimit(bv);
      if (parsed != null) nextLimit = parsed;
    }
    patch({
      requirements: draft,
      ...(nextLimit !== oldLimit
        ? { budget: { ...(data.budget ?? { limit: null, items: [] }), limit: nextLimit } }
        : {}),
    });
    setReqOpen(false);
    setDraft(null);
    toast.success('需求摘要已保存');
  };
  const adoptReq = (key: keyof ProjectRequirements) => {
    const rv = req[key] as { value: string | null; source: ReqSource } | undefined;
    if (rv?.source === 'ai') {
      /* 采纳 AI 预算建议时同步解析上限（保持摘要与预算页一致） */
      if (key === 'budget') {
        const limit = parseBudgetLimit(String(rv.value ?? ''));
        if (limit != null) {
          patch({
            requirements: { ...req, [key]: { ...rv, source: 'confirmed' } },
            budget: { ...(data.budget ?? { limit: null, items: [] }), limit },
          });
          toast.success('已采纳为确定信息');
          return;
        }
      }
      patch({ requirements: { ...req, [key]: { ...rv, source: 'confirmed' } } });
      toast.success('已采纳为确定信息');
    }
  };

  /* 类型冲突确认：选定后写入 requirements.type 并清除待确认（随项目保存，刷新重开保持）；选「还没想好」保持待定、不残留旧硬约束 */
  const resolveTypePending = (choice: string) => {
    const nextReq: ProjectRequirements = { ...req };
    delete nextReq.typePending;
    if (choice === '还没想好') delete nextReq.type;
    else nextReq.type = choice;
    patch({ requirements: nextReq });
    toast.success(choice === '还没想好' ? '活动类型保持待定' : `活动类型已确认：${choice}`);
  };

  const rvEntries = REQ_FIELDS.filter((f) => f.kind === 'rv' && req[f.key]);

  return {
    req,
    reqOpen,
    draft,
    reqBodyRef,
    setReqRV,
    setDraftValue,
    setDraftRV,
    openReqDrawer,
    cancelReqDrawer,
    saveReqDrawer,
    adoptReq,
    resolveTypePending,
    rvEntries,
  };
}

export type RequirementsEditor = ReturnType<typeof useRequirementsEditor>;
