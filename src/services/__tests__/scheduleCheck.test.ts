import { checkScheduleAfterAdjust, explicitDurationTarget, sortByStartTime } from '@/services/scheduleCheck';
import type { ScheduleItem } from '@/types/types';

const item = (id: string, name: string, time: string, duration: string): ScheduleItem => ({ id, name, time, duration, note: '' });

const prev = (): ScheduleItem[] => [
  item('s1', '签到', '14:00', '30 分钟'),
  item('s2', '主题分享', '14:30', '30 分钟'),
  item('s3', '茶歇', '15:00', '30 分钟'),
  item('s4', '自由交流', '15:45', '45 分钟'),
];

describe('explicitDurationTarget（方案生成与调整卡共用的明确时长提取）', () => {
  it.each([
    ['活动全程2小时，不要超时', '活动全程2小时', 120],
    ['整场 90 分钟', '整场 90 分钟', 90],
    ['活动大概 1.5 小时', '活动大概 1.5 小时', 90],
  ])('%s', (text, label, minutes) => {
    expect(explicitDurationTarget(text)).toEqual({ label, minutes });
  });

  it('没有「活动/全程/整场」限定的时长不算总时长', () => {
    expect(explicitDurationTarget('抽奖 15 分钟')).toBeNull();
    expect(explicitDurationTarget('')).toBeNull();
    expect(explicitDurationTarget(undefined)).toBeNull();
  });
});

describe('sortByStartTime', () => {
  it('按开始时间稳定排序，无时间的环节保持原相对顺序排在末尾', () => {
    const out = sortByStartTime([
      item('a', '无时间甲', '', ''),
      item('b', '下午', '15:00', ''),
      item('c', '无时间乙', '待定', ''),
      item('d', '上午', '9:30', ''),
      item('e', '区间写法', '14:00-14:30', ''),
      item('f', '全角冒号', '14：45', ''),
    ]);
    expect(out.map((x) => x.name)).toEqual(['上午', '区间写法', '全角冒号', '下午', '无时间甲', '无时间乙']);
  });
});

describe('checkScheduleAfterAdjust（调整卡流程校验）', () => {
  it('新增环节按时间插到正确位置，时长齐全且无重叠时没有提示', () => {
    const next = [...prev(), item('n1', '抽奖', '15:30', '15 分钟')];
    const r = checkScheduleAfterAdjust(prev(), next, null);
    expect(r.items.map((x) => x.name)).toEqual(['签到', '主题分享', '茶歇', '抽奖', '自由交流']);
    expect(r.notes).toEqual([]);
  });

  it('新增环节缺时长 / 时长无法识别 → 「时长待定」', () => {
    const next = [...prev(), item('n1', '合影', '16:30', ''), item('n2', '抽奖', '16:40', '一会儿')];
    expect(checkScheduleAfterAdjust(prev(), next, null).notes).toEqual(['新增环节「合影」时长待定', '新增环节「抽奖」时长待定']);
  });

  it('新增环节没有可识别的开始时间：排在末尾并如实提示（缺时长时合并成一句）', () => {
    const next = [...prev(), item('n1', '抽奖', '茶歇后', '15 分钟'), item('n2', '合影', '', '')];
    const r = checkScheduleAfterAdjust(prev(), next, null);
    expect(r.items.slice(-2).map((x) => x.name)).toEqual(['抽奖', '合影']);
    expect(r.notes).toEqual(['新增环节「抽奖」开始时间待定，暂排在流程末尾', '新增环节「合影」开始时间和时长待定，暂排在流程末尾']);
  });

  it('整个流程都没有时间时不提「排在末尾」，只提缺时长', () => {
    const base = [item('s1', '签到', '', '30 分钟')];
    expect(checkScheduleAfterAdjust(base, [...base, item('n1', '合影', '', '')], null).notes).toEqual(['新增环节「合影」时长待定']);
  });

  it('相邻环节重叠 → 说明哪两个环节、各自时间', () => {
    const next = [...prev(), item('n1', '抽奖', '15:20', '15 分钟')];
    expect(checkScheduleAfterAdjust(prev(), next, null).notes).toEqual([
      '「茶歇」（15:00 起 30 分钟）与「抽奖」（15:20 开始）时间重叠',
    ]);
  });

  it('区间写法 / 全角冒号的时间在提示里统一成 HH:mm', () => {
    const base = [item('s1', '分享', '14:00-14:40', '40 分钟')];
    const next = [...base, item('n1', '合影', '14：30', '10 分钟')];
    expect(checkScheduleAfterAdjust(base, next, null).notes).toEqual(['「分享」（14:00 起 40 分钟）与「合影」（14:30 开始）时间重叠']);
  });

  it('同一时刻开始也算重叠（即使前一环节时长未知）', () => {
    const base = [item('s1', '签到', '14:00', '')];
    const next = [...base, item('n1', '合影', '14:00', '10 分钟')];
    expect(checkScheduleAfterAdjust(base, next, null).notes).toEqual(['「签到」（14:00 开始）与「合影」（14:00 开始）时间重叠']);
  });

  it('调整前就存在的重叠不重复提示', () => {
    const base = [item('s1', '签到', '14:00', '40 分钟'), item('s2', '分享', '14:30', '30 分钟')];
    const next = [...base, item('n1', '合影', '16:00', '10 分钟')];
    expect(checkScheduleAfterAdjust(base, next, null).notes).toEqual([]);
  });

  it('总时长超出明确时长 → 提示取舍，不自动压缩', () => {
    const next = [...prev(), item('n1', '抽奖', '15:30', '15 分钟')];
    const r = checkScheduleAfterAdjust(prev(), next, { label: '活动全程2小时', minutes: 120 });
    expect(r.notes).toEqual(['调整后流程总时长约 2 小时 30 分钟，超过「活动全程2小时」的明确要求，需要你取舍（缩短或删减环节）']);
    expect(r.items.map((x) => x.duration)).toEqual(['30 分钟', '30 分钟', '30 分钟', '15 分钟', '45 分钟']);
  });

  it('未超出明确时长：无提示', () => {
    const next = [...prev(), item('n1', '抽奖', '15:30', '15 分钟')];
    expect(checkScheduleAfterAdjust(prev(), next, { label: '活动 3 小时', minutes: 180 }).notes).toEqual([]);
  });
});
