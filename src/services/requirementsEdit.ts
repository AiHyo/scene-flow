import { parseBudgetLimit } from '@/services/factsMerge';
import type { ProjectData } from '@/types/types';

/* 摘要预算值解析为数字上限（如「80,000 元」「8万」）；
 * 明确未知表达（待定/还没想好等）= 未确定 → 取消旧上限（清除硬约束）；
 * 其他解析失败 = 无效输入 → 不动已有上限（不静默取消有效条件） */
export const UNKNOWN_BUDGET_WORDS = ['待定', '未定', '还没想好', '没想好', '不确定', '未确定', '不知道', '暂无', '再说', '待确认', '以后再说', 'no idea'];
export const isExplicitUnknown = (v: string) => {
  const s = v.trim().toLowerCase();
  return s === '' || UNKNOWN_BUDGET_WORDS.some((w) => s.includes(w));
};

/** 生成完整方案前补充卡的输入 */
export type SuppDraft = { headcount: string; region: string; budget: string; date: string };

/**
 * 补充卡输入 → 要写入的需求摘要、预算与提示片段（纯计算，调用方负责 patch 与生成）。
 * budget：未改上限时原样返回传入的同一引用（调用方据此判断是否写 budget）。
 */
export function buildSuppConditions(
  requirements: ProjectData['requirements'],
  budget: ProjectData['budget'],
  suppDraft: SuppDraft
): { requirements: NonNullable<ProjectData['requirements']>; budget: ProjectData['budget']; parts: string[] } {
  const r = { ...(requirements ?? {}) };
  const parts: string[] = [];
  const hc = suppDraft.headcount.trim();
  if (hc) {
    r.headcount = { value: hc, source: 'confirmed' as const };
    parts.push(`大概人数 ${hc}`);
  }
  const rg = suppDraft.region.trim();
  if (rg) {
    r.region = { value: rg, source: 'confirmed' as const };
    parts.push(`所在地区 ${rg}`);
  }
  const dt = suppDraft.date.trim();
  if (dt) {
    r.date = { value: dt, source: 'confirmed' as const };
    parts.push(`时间 ${dt}`);
  }
  const bl = parseBudgetLimit(suppDraft.budget);
  if (suppDraft.budget.trim() && bl != null) {
    /* 0 元：显示「0 元以内（免费）」并作为硬上限同步（bl==0 也同步，不再用真假吞掉） */
    r.budget = { value: `${bl.toLocaleString('zh-CN')} 元以内`, source: 'confirmed' as const };
    parts.push(`预算上限 ${bl.toLocaleString('zh-CN')} 元`);
  }
  const nextBudget = bl != null && suppDraft.budget.trim() ? { ...(budget ?? { limit: null, items: [] }), limit: bl } : budget;
  return { requirements: r, budget: nextBudget, parts };
}
