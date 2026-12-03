import { buildSuppConditions, isExplicitUnknown } from '@/services/requirementsEdit';
import type { ProjectData } from '@/types/types';

/* 记录从 PlanModule 拆出前的行为 */

describe('isExplicitUnknown（预算明确未知 → 取消上限）', () => {
  it.each(['', '  ', '待定', '还没想好', '预算不确定', 'No Idea', '以后再说'])('「%s」算明确未知', (v) => {
    expect(isExplicitUnknown(v)).toBe(true);
  });
  it.each(['8000', '8,000 元', '1.5万', '大概三千'])('「%s」不算明确未知', (v) => {
    expect(isExplicitUnknown(v)).toBe(false);
  });
});

describe('buildSuppConditions（生成前补充卡）', () => {
  const empty = { headcount: '', region: '', budget: '', date: '' };

  it('全部留空：需求不变、budget 原引用返回、无提示片段', () => {
    const budget: ProjectData['budget'] = { limit: 5000, items: [] };
    const out = buildSuppConditions({ type: '生日派对' }, budget, empty);
    expect(out.parts).toEqual([]);
    expect(out.budget).toBe(budget);
    expect(out.requirements).toEqual({ type: '生日派对' });
  });

  it('人数 / 地区 / 日期写为已确认，并生成补充说明片段', () => {
    const out = buildSuppConditions(undefined, undefined, { ...empty, headcount: ' 25 人 ', region: '杭州', date: '下周六' });
    expect(out.requirements.headcount).toEqual({ value: '25 人', source: 'confirmed' });
    expect(out.requirements.region).toEqual({ value: '杭州', source: 'confirmed' });
    expect(out.requirements.date).toEqual({ value: '下周六', source: 'confirmed' });
    expect(out.parts).toEqual(['大概人数 25 人', '所在地区 杭州', '时间 下周六']);
    expect(out.budget).toBeUndefined();
  });

  it('预算写入摘要并同步硬上限，0 元也同步', () => {
    const out = buildSuppConditions({}, { limit: 9000, items: [{ id: 'b', name: 'x', qty: 1, unitPrice: 1 }] }, { ...empty, budget: '5000' });
    expect(out.requirements.budget).toEqual({ value: '5,000 元以内', source: 'confirmed' });
    expect(out.budget).toEqual({ limit: 5000, items: [{ id: 'b', name: 'x', qty: 1, unitPrice: 1 }] });
    expect(out.parts).toEqual(['预算上限 5,000 元']);
    const zero = buildSuppConditions({}, undefined, { ...empty, budget: '0' });
    expect(zero.budget).toEqual({ limit: 0, items: [] });
    expect(zero.requirements.budget?.value).toBe('0 元以内');
  });

  it('预算无法解析：不写摘要、不动上限', () => {
    const budget: ProjectData['budget'] = { limit: 3000, items: [] };
    const out = buildSuppConditions({}, budget, { ...empty, budget: '看情况' });
    expect(out.requirements.budget).toBeUndefined();
    expect(out.budget).toBe(budget);
    expect(out.parts).toEqual([]);
  });
});
