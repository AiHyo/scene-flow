import {
  buildCopiesResult,
  buildSchemeOverview,
  buildSchemeResult,
  finalizeSchemeCopies,
  fitSchemeDuration,
} from '@/services/schemeResult';
import type { ProjectData, ScheduleItem } from '@/types/types';

/* 这些用例记录的是当前行为（从 PlanModule.doGenScheme / doGenCopies 拆出前后必须一致），不是理想行为 */

const sched = (): ScheduleItem[] => [
  { id: 's1', name: '签到', time: '14:00', duration: '60 分钟', note: '' },
  { id: 's2', name: '破冰游戏', time: '15:00', duration: '60 分钟', note: '' },
  { id: 's3', name: '自由交流', time: '16:00', duration: '60 分钟', note: '' },
];

const confirmedReq = (): ProjectData['requirements'] => ({
  headcount: { value: '30 人', source: 'confirmed' },
  region: { value: '杭州', source: 'confirmed' },
  date: { value: '12 月 20 日', source: 'confirmed' },
  budget: { value: '8,000 元以内', source: 'confirmed' },
});

describe('fitSchemeDuration（流程总时长硬约束）', () => {
  it('需求里没有明确时长：流程原样返回，无提示', () => {
    const input = sched();
    const { schedule, durNote } = fitSchemeDuration(input, '不要让个人上台');
    expect(schedule).toBe(input);
    expect(durNote).toEqual([]);
  });

  it('流程超过「活动全程 2 小时」：按比例压缩到 120 分钟内，并说明已收敛', () => {
    const { schedule, durNote } = fitSchemeDuration(sched(), '活动全程2小时，不要超时');
    expect(schedule).toHaveLength(3);
    expect(schedule.map((s) => s.duration)).not.toEqual(['60 分钟', '60 分钟', '60 分钟']);
    expect(schedule[0].time).toBe('14:00');
    expect(durNote).toHaveLength(1);
    expect(durNote[0]).toContain('程序收敛');
    expect(durNote[0]).toContain('活动全程2小时');
  });

  it('压到每环节 5 分钟仍超：保留生成结果，提示需用户取舍', () => {
    const input = sched();
    const { schedule, durNote } = fitSchemeDuration(input, '整场 10 分钟');
    expect(schedule).toBe(input);
    expect(durNote[0]).toContain('刚性环节');
  });

  it('未超时长：不改流程、不提示', () => {
    const input = sched();
    const { schedule, durNote } = fitSchemeDuration(input, '活动 4 小时');
    expect(schedule).toBe(input);
    expect(durNote).toEqual([]);
  });
});

describe('finalizeSchemeCopies（完整方案里的文案）', () => {
  it('模型没给文案：保留现有文案；没有现有文案时为空对象', () => {
    const existing = { invite: '旧邀请函' };
    expect(finalizeSchemeCopies(undefined, sched(), { copies: existing })).toBe(existing);
    expect(finalizeSchemeCopies(undefined, sched(), {})).toEqual({});
  });

  it('文案里的起止时间同步为流程实际区间', () => {
    const out = finalizeSchemeCopies({ invite: '时间：14:00—16:00，欢迎参加。' }, sched(), { requirements: confirmedReq() });
    expect(out?.invite).toContain('14:00–17:00');
  });

  it('日期未定：擦除编造的相对日期；日期已定则保留', () => {
    const copies = { invite: '下周日见！', hosting: '', onsite: [] };
    const unknown = finalizeSchemeCopies(copies, [], { requirements: {} });
    expect(unknown?.invite).toBe('日期待定见！');
    const known = finalizeSchemeCopies(copies, [], { requirements: confirmedReq() });
    expect(known?.invite).toBe('下周日见！');
  });
});

describe('buildSchemeOverview（会话内方案概览）', () => {
  const base = {
    selectedName: '桌游派对',
    parsed: { theme: { name: '桌游之夜', slogan: '一起玩到尽兴', highlights: [] } },
    schedule: sched(),
    budgetItems: [
      { id: 'b1', name: '场地租金', qty: 1, unitPrice: 3000 },
      { id: 'b2', name: '零食饮料', qty: 30, unitPrice: 20 },
      { id: 'b3', name: '主持人', qty: 1, unitPrice: null, priceUnknown: true },
    ],
    materials: [{ id: 'm1', name: '桌游', ready: true }, { id: 'm2', name: '签到板', ready: false }],
    tasks: [
      { id: 't1', name: '订场地', deadline: '12-10' },
      { id: 't2', name: '买零食', deadline: '12-05' },
    ],
  } as unknown as Omit<Parameters<typeof buildSchemeOverview>[0], 'now'>;

  it('六类成果按实际写入数据组织', () => {
    const msg = buildSchemeOverview({ ...base, now: { requirements: confirmedReq() } });
    expect(msg).toContain('我按「桌游派对」方向整理好完整方案啦！');
    expect(msg).toContain('这套方案以「桌游之夜」为主线，一起玩到尽兴；流程从「签到」到「自由交流」递进展开');
    expect(msg).toContain('14:00 签到 → 15:00 破冰游戏 → 16:00 自由交流');
    expect(msg).toContain('已知合计 ¥3,600（大头是场地租金、零食饮料、主持人），另有 1 项待询价未计入');
    expect(msg).toContain('2 项物料（1 项已就绪），如桌游、签到板');
    expect(msg).toContain('2 项准备任务（订场地、买零食），最近的截止是「12-05」');
    expect(msg).toContain('文案这次没有生成（保持原有文案）');
    expect(msg).toContain('关键条件已齐');
  });

  it('待确认项按最新项目状态计算（补条件弹窗刚写入的地区不再列为待确认）', () => {
    const msg = buildSchemeOverview({
      ...base,
      now: { requirements: { region: { value: '杭州', source: 'confirmed' } } },
    });
    expect(msg).toContain('尚待确认：人数、预算、日期');
  });

  it('清单为空时说明保持原有内容', () => {
    const msg = buildSchemeOverview({ ...base, budgetItems: [], materials: [], tasks: [], now: {} });
    expect(msg).toContain('费用清单这次没有生成（保持原有明细）');
    expect(msg).toContain('物料清单这次没有生成（保持原有清单）');
    expect(msg).toContain('任务清单这次没有生成（保持原有任务）');
  });
});

describe('buildSchemeResult（方案返回后的写入内容）', () => {
  it('预算上限取生成返回后的最新值；明细补 id；空清单保留现有内容', () => {
    const now: ProjectData = {
      requirements: confirmedReq(),
      budget: { limit: 6000, items: [{ id: 'old', name: '旧明细', qty: 1, unitPrice: 100 }] },
      materials: [{ id: 'mm', name: '旧物料' }],
      theme: { name: '旧主题' },
    };
    const { patch, durNote } = buildSchemeResult(
      { schedule: sched(), budgetItems: [{ name: '新明细', qty: 1, unitPrice: 200 } as never], materials: [] },
      now,
      '桌游派对'
    );
    expect(patch.budget?.limit).toBe(6000);
    expect(patch.budget?.items).toHaveLength(1);
    expect(patch.budget?.items[0].name).toBe('新明细');
    expect(patch.budget?.items[0].id).toBeTruthy();
    expect(patch.materials).toBe(now.materials);
    expect(patch.tasks).toEqual([]);
    expect(patch.theme).toBe(now.theme);
    expect(patch.copies).toEqual({});
    expect(durNote).toEqual([]);
  });

  it('流程按需求时长收敛后，文案时间与收敛后的流程一致', () => {
    const { patch, durNote } = buildSchemeResult(
      { schedule: sched(), copies: { invite: '14:00—17:00 不见不散' } },
      { requirements: { ...confirmedReq(), otherNeeds: '活动全程2小时' } },
      '桌游派对'
    );
    expect(durNote).toHaveLength(1);
    expect(patch.copies?.invite).toContain('14:00–16:00');
  });
});

describe('buildCopiesResult（单独生成文案）', () => {
  it('没有邀请函也没有主持词：不是文案格式，返回 null', () => {
    expect(buildCopiesResult(null, {})).toBeNull();
    expect(buildCopiesResult({ onsite: ['签到在门口'] }, {})).toBeNull();
  });

  it('文案时间区间按流程推导修正，并在概述里说明', () => {
    const res = buildCopiesResult(
      { invite: '欢迎参加，时间 14:00—16:00。', hosting: '大家好', onsite: ['签到', ' '] },
      { schedule: sched(), copies: { invite: '旧' } }
    );
    expect(res?.newCopies.invite).toContain('14:00—17:00');
    expect(res?.brief).toContain('邀请函围绕「欢迎参加，时间 14:00—16:00。」展开');
    expect(res?.brief).toContain('主持词改为「大家好」的开场脉络');
    expect(res?.brief).toContain('现场指引 1 条');
    expect(res?.brief).toContain('；文案中的时间已按流程表推导修正为 14:00—17:00');
  });
});
