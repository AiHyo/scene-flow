/**
 * 用户明确条件（facts）→ 需求摘要 / 费用上限的合并规则（纯函数，不依赖 React）。
 * 入口页创建（PlanStart）与对话条件同步（useChatWriteback.syncConditions）共用同一套规则，
 * 两处分叉曾导致入口页丢地区 / 日期 / 时长、预算一律按硬上限写入且吞掉 0 元。
 */
import type { ProjectData, ProjectRequirements, ReqSource } from '@/types/types';
import { BUDGET_REF_RE } from '@/services/facts';

export interface MergeableFacts {
  headcount: string | null;
  budgetLimit: number | null;
  budgetKind?: 'hard' | 'reference' | null;
  otherNeeds: string | null;
  region?: string | null;
  date?: string | null;
  duration?: string | null;
  /** 用户本句明确下达修改指令的字段：允许覆盖已确认值（见 ExplicitFacts.changes） */
  changes?: Array<'headcount' | 'region' | 'date' | 'budget'>;
}

export interface MergeFactsResult {
  requirements: ProjectRequirements;
  /** 仅在用户给出明确硬上限时返回（含 0 元）；参考估价或无预算时为 undefined，不动费用上限 */
  budget?: ProjectData['budget'];
  /** 实际发生变更的字段（headcount / region / date / budget / otherNeeds）；为空表示无需写库 */
  written: string[];
}

/** 用户明确条件 → 写入需求摘要（区分硬上限与参考估价；已确认的既有决定不被顺带提及的数字覆盖，
 * 用户本句明确说「改成 / 控制在…」时才覆盖） */
export function mergeFacts(
  prev: { requirements?: ProjectRequirements; budget?: ProjectData['budget'] },
  facts: MergeableFacts
): MergeFactsResult {
  const r = prev.requirements ?? {};
  const nextReq = { ...r };
  const written: string[] = [];
  const changes = new Set(facts.changes ?? []);
  /** 返回 'blocked'（被已确认值挡下）/ 'same'（值未变）/ 'written' */
  const put = (key: 'headcount' | 'region' | 'date' | 'budget', value: string, source: ReqSource) => {
    const cur = nextReq[key];
    if (cur && cur.value === value && cur.source !== 'undecided') return 'same';
    /* 已确认的不同值不静默覆盖（防聊天复述盖掉手填成果）；用户明确修改指令除外 */
    if (cur && cur.source === 'confirmed' && cur.value !== value && !changes.has(key)) return 'blocked';
    nextReq[key] = { value, source };
    written.push(key);
    return 'written';
  };
  if (facts.headcount) put('headcount', facts.headcount, 'confirmed');
  /* 城市/时间：用户原文保留（「下周」等相对时间保持原意，不静默确定具体日期） */
  if (facts.region) put('region', facts.region, 'confirmed');
  if (facts.date) put('date', facts.date, 'confirmed');
  let hardLimit: number | null = null;
  /* 0 是有效硬上限（免费）：用 != null 判定，不用真假（0 会被吞） */
  if (facts.budgetLimit != null) {
    if (facts.budgetKind === 'reference') {
      /* 参考估价：只记入摘要建议，不设硬上限、不动费用上限 */
      put('budget', `参考约 ${facts.budgetLimit.toLocaleString('zh-CN')} 元`, 'ai');
    } else if (put('budget', `${facts.budgetLimit.toLocaleString('zh-CN')} 元以内`, 'confirmed') !== 'blocked') {
      /* 明确上限才同步费用上限；摘要被已确认值挡下时上限也不动，避免摘要与上限两处不一致 */
      hardLimit = facts.budgetLimit;
      /* 摘要已是同值但费用上限缺失 / 不同（历史数据），也要补写上限 */
      if (prev.budget?.limit !== hardLimit && !written.includes('budget')) written.push('budget');
    }
  }
  /* 明确时长并入其他需求携带（后续方案生成与时长校验的同一数据源）；已含同值不重复 */
  const durToMerge = facts.duration && !(nextReq.otherNeeds ?? '').includes(facts.duration) ? facts.duration : null;
  const needsInput = [facts.otherNeeds, durToMerge].filter((x): x is string => !!x && x.trim() !== '').join('；') || null;
  /* 其他需求：与用户已手填内容合并去重，不覆盖用户自己的表述 */
  if (needsInput) {
    const existing = (nextReq.otherNeeds ?? '').trim();
    if (!existing) {
      nextReq.otherNeeds = needsInput;
      if (!written.includes('otherNeeds')) written.push('otherNeeds');
    } else if (!existing.includes(needsInput)) {
      nextReq.otherNeeds = `${existing}；${needsInput}`;
      if (!written.includes('otherNeeds')) written.push('otherNeeds');
    }
  }
  return {
    requirements: nextReq,
    /* 硬上限=0（免费）也同步；null=无上限不同步。防「0元以内」残留旧上限 */
    ...(hardLimit != null ? { budget: { ...(prev.budget ?? { items: [] }), limit: hardLimit } } : {}),
    written,
  };
}

export type ConditionKey = 'headcount' | 'region' | 'budget' | 'date';

/** 方案关键条件中尚未确定的项（方案前补问卡与方案汇总「尚待确认」共用）：
 * 人数 / 日期须为已确认值；地区有值即可；预算有上限或摘要有值即可 */
export function missingConditions(requirements: ProjectRequirements | undefined, budget: ProjectData['budget'] | undefined): ConditionKey[] {
  const confirmed = (k: 'headcount' | 'region' | 'date') => {
    const rv = requirements?.[k];
    return rv?.source === 'confirmed' && rv.value != null && String(rv.value).trim() !== '';
  };
  const out: ConditionKey[] = [];
  if (!confirmed('headcount')) out.push('headcount');
  if (!(confirmed('region') || (requirements?.region?.value != null && String(requirements.region.value).trim() !== ''))) out.push('region');
  const hasBudget = budget?.limit != null || (requirements?.budget?.value != null && String(requirements.budget.value).trim() !== '');
  if (!hasBudget) out.push('budget');
  if (!confirmed('date')) out.push('date');
  return out;
}

/** 预算输入文本 → 硬上限数值（「1.5万」「5000」「5000元以内」）；无法解析返回 null，0 是有效预算 */
export const parseBudgetLimit = (v: string): number | null => {
  const s = v.replace(/[,，\s]/g, '');
  /* 「1万左右」「约5000」「参考约 10,000 元」是参考估价不是硬上限：与对话抽取的 budgetKind 同一判定，不写入上限 */
  if (BUDGET_REF_RE.test(s)) return null;
  const m = s.match(/(\d+(?:\.\d+)?)万/);
  if (m) {
    const n = Number(m[1]) * 10000;
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
  }
  const m2 = s.match(/^(\d+(?:\.\d+)?)(?:元.*)?$/);
  if (m2) {
    const n = Number(m2[1]);
    /* 0 是有效预算（免费活动）：返回 0 而非 null——不能用 n>0 真假判断吞掉 0 */
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  return null;
};
