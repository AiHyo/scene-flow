import { type MergeableFacts, mergeFacts, missingConditions, parseBudgetLimit } from '@/services/factsMerge';

const none: MergeableFacts = { headcount: null, budgetLimit: null, budgetKind: null, otherNeeds: null, region: null, date: null, duration: null };

describe('mergeFacts（入口页与对话共用的事实合并规则）', () => {
  it('硬上限：写入「N 元以内」并同步费用上限，保留既有费用明细', () => {
    const items = [{ id: 'b1', name: '气球', qty: 10, unitPrice: 5 }];
    const r = mergeFacts({ requirements: {}, budget: { limit: null, items } }, { ...none, budgetLimit: 8000, budgetKind: 'hard' });
    expect(r.requirements.budget).toEqual({ value: '8,000 元以内', source: 'confirmed' });
    expect(r.budget).toEqual({ limit: 8000, items });
    expect(r.written).toEqual(['budget']);
  });

  it('参考估价：只记摘要建议，不返回费用上限', () => {
    const r = mergeFacts({ requirements: {} }, { ...none, budgetLimit: 5000, budgetKind: 'reference' });
    expect(r.requirements.budget).toEqual({ value: '参考约 5,000 元', source: 'ai' });
    expect(r.budget).toBeUndefined();
  });

  it('0 元是有效硬上限（不被真假判断吞掉）', () => {
    const r = mergeFacts({}, { ...none, budgetLimit: 0, budgetKind: 'hard' });
    expect(r.requirements.budget).toEqual({ value: '0 元以内', source: 'confirmed' });
    expect(r.budget).toEqual({ limit: 0, items: [] });
  });

  it('已确认的不同值不覆盖，相同值不重复写；AI 建议值可被用户明确值覆盖', () => {
    const prev = {
      requirements: {
        headcount: { value: '20 人', source: 'confirmed' as const },
        region: { value: '上海', source: 'confirmed' as const },
        date: { value: '月底', source: 'ai' as const },
      },
    };
    const r = mergeFacts(prev, { ...none, headcount: '30 人', region: '上海', date: '下周六' });
    expect(r.requirements.headcount?.value).toBe('20 人');
    expect(r.requirements.region?.value).toBe('上海');
    expect(r.requirements.date).toEqual({ value: '下周六', source: 'confirmed' });
    expect(r.written).toEqual(['date']);
  });

  it('地区 / 日期写入，保留原有其他字段（goal）', () => {
    const r = mergeFacts({ requirements: { goal: '团建' } }, { ...none, region: '北京', date: '下周六' });
    expect(r.requirements).toEqual({
      goal: '团建',
      region: { value: '北京', source: 'confirmed' },
      date: { value: '下周六', source: 'confirmed' },
    });
    expect(r.written).toEqual(['region', 'date']);
  });

  it('时长并入其他需求并去重；与已手填内容合并', () => {
    const r = mergeFacts({ requirements: { otherNeeds: '不要上台表演' } }, { ...none, otherNeeds: '需要无障碍通道', duration: '活动2小时' });
    expect(r.requirements.otherNeeds).toBe('不要上台表演；需要无障碍通道；活动2小时');
    expect(r.written).toEqual(['otherNeeds']);
    const again = mergeFacts({ requirements: r.requirements }, { ...none, duration: '活动2小时' });
    expect(again.written).toEqual([]);
    expect(again.requirements.otherNeeds).toBe(r.requirements.otherNeeds);
  });

  it('无事实时无变更', () => {
    const r = mergeFacts({ requirements: { goal: 'x' } }, none);
    expect(r.written).toEqual([]);
    expect(r.budget).toBeUndefined();
  });
});

describe('mergeFacts：用户明确修改已确认条件', () => {
  const confirmed10k = {
    requirements: { budget: { value: '10,000 元以内', source: 'confirmed' as const } },
    budget: { limit: 10000, items: [] },
  };

  it('带修改指令：覆盖已确认预算，摘要与费用上限一起更新', () => {
    const r = mergeFacts(confirmed10k, { ...none, budgetLimit: 8000, budgetKind: 'hard', changes: ['budget'] });
    expect(r.requirements.budget).toEqual({ value: '8,000 元以内', source: 'confirmed' });
    expect(r.budget?.limit).toBe(8000);
    expect(r.written).toEqual(['budget']);
  });

  it('无修改指令：已确认预算不动，费用上限也不动（摘要与上限不分叉）', () => {
    const r = mergeFacts(confirmed10k, { ...none, headcount: '20 人', budgetLimit: 8000, budgetKind: 'hard' });
    expect(r.requirements.budget?.value).toBe('10,000 元以内');
    expect(r.budget).toBeUndefined();
    expect(r.written).toEqual(['headcount']);
  });

  it('带修改指令：覆盖已确认人数', () => {
    const prev = { requirements: { headcount: { value: '20 人', source: 'confirmed' as const } } };
    const r = mergeFacts(prev, { ...none, headcount: '30 人', changes: ['headcount'] });
    expect(r.requirements.headcount?.value).toBe('30 人');
  });

  it('摘要已是同值但费用上限缺失（历史数据）：补写上限', () => {
    const prev = { requirements: confirmed10k.requirements, budget: { limit: null, items: [] } };
    const r = mergeFacts(prev, { ...none, budgetLimit: 10000, budgetKind: 'hard' });
    expect(r.budget?.limit).toBe(10000);
    expect(r.written).toEqual(['budget']);
  });
});

describe('missingConditions（补问卡与方案汇总「尚待确认」）', () => {
  it('全空时四项都缺', () => {
    expect(missingConditions(undefined, undefined)).toEqual(['headcount', 'region', 'budget', 'date']);
  });

  it('人数 / 日期须已确认；地区有值即可；预算有上限（含 0）或摘要值即可', () => {
    expect(
      missingConditions(
        {
          headcount: { value: '20 人', source: 'ai' },
          region: { value: '北京', source: 'ai' },
          date: { value: '下周六', source: 'confirmed' },
        },
        { limit: 0, items: [] }
      )
    ).toEqual(['headcount']);
    expect(missingConditions({ budget: { value: '参考约 5,000 元', source: 'ai' } }, undefined)).toEqual(['headcount', 'region', 'date']);
  });

  /* F5 回归：补条件弹窗刚写入地区，汇总用写入后的条件计算，不再列「地区」 */
  it('写入后的最新条件不再列已补充的地区', () => {
    const before = { headcount: { value: '20 人', source: 'confirmed' as const } };
    expect(missingConditions(before, undefined)).toContain('region');
    const after = { ...before, region: { value: '北京', source: 'confirmed' as const } };
    expect(missingConditions(after, undefined)).not.toContain('region');
  });
});

describe('parseBudgetLimit（预算框文本 → 上限）', () => {
  it.each([
    ['1.5万', 15000],
    ['5000', 5000],
    ['5,000元以内', 5000],
    ['0', 0],
    ['看情况', null],
    /* 参考估价不是硬上限（与对话抽取 budgetKind 同一判定） */
    ['1万左右', null],
    ['约5000', null],
    ['大概8000元', null],
    ['参考约 10,000 元', null],
    ['1万以内', 10000],
  ] as const)('%s → %s', (input, out) => {
    expect(parseBudgetLimit(input)).toBe(out);
  });
});
