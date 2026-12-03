import { sendStreamRequest } from '@/lib/sse';
import { aiChat, type ChatEvents } from '@/services/ai';
import { replyFromEvents } from '@/services/chatEvents';
import type { ProjectData } from '@/types/types';

vi.mock('@/lib/sse', () => ({ sendStreamRequest: vi.fn() }));
const mockedStream = vi.mocked(sendStreamRequest);

const chunk = (content: string) => JSON.stringify({ choices: [{ index: 0, delta: { content } }] });

/** 按给定的 data 帧回放一次流 */
async function streamOf(frames: string[]) {
  mockedStream.mockReset();
  mockedStream.mockImplementation(async (opts) => {
    for (const f of frames) opts.onData(f);
    opts.onComplete();
  });
  const deltas: string[] = [];
  const result = await aiChat('chat', { id: 'p1', chatLog: [] } as ProjectData, '加抽奖', (d) => deltas.push(d));
  return { result, deltas };
}

const BLOCK = '```调整建议\n{"change":"加抽奖","plan":{"scheduleAdd":[{"name":"抽奖"}]}}\n```';
const EVENT: ChatEvents = {
  adjust: {
    change: '在茶歇后加抽奖',
    affects: ['流程'],
    keep: ['费用'],
    pending: ['奖品预算待定'],
    manualWarn: [],
    plan: { scheduleAdd: [{ name: '抽奖', time: '15:30', duration: '15 分钟', note: '茶歇后' }] },
    sourceText: '加抽奖',
  },
  directions: [{ id: 'ab12cd34', name: '茶话会', style: '温馨', highlights: [], note: '适合小团队' }],
};

describe('aiChat：流末结构化事件', () => {
  it('事件帧不进正文，作为 events 返回', async () => {
    const { result, deltas } = await streamOf([chunk('好的，'), chunk(`排在茶歇后。\n${BLOCK}`), JSON.stringify({ sceneflow: EVENT }), '[DONE]']);
    expect(deltas.join('')).toBe(`好的，排在茶歇后。\n${BLOCK}`);
    expect(result.text).toBe(deltas.join(''));
    expect(result.events).toEqual(EVENT);
  });

  it('没有事件（无结构化内容或流中断）：events 为 null，正文里的协议块不会被前端解析成卡片', async () => {
    const { result } = await streamOf([chunk(`排在茶歇后。\n${BLOCK}`)]);
    expect(result.events).toBeNull();
    expect(replyFromEvents(result.text, result.events, { id: 'p1' }).adjustCard).toBeUndefined();
  });

  it('事件形状不对：丢弃无效卡片与方向，不让渲染崩溃', async () => {
    const bad = { adjust: { change: '缺 plan' }, directions: [{ id: 'x', name: '缺风格' }, null, EVENT.directions[0]] };
    const { result } = await streamOf([chunk('好的'), JSON.stringify({ sceneflow: bad })]);
    expect(result.events).toEqual({ adjust: null, directions: [EVENT.directions[0]] });
  });

  it('卡片列表字段缺失时补空数组', async () => {
    const { result } = await streamOf([chunk('好的'), JSON.stringify({ sceneflow: { adjust: { change: 'x', plan: {} } } })]);
    expect(result.events).toEqual({
      adjust: { change: 'x', plan: {}, affects: [], keep: [], pending: [], manualWarn: [] },
      directions: [],
    });
  });
});

describe('replyFromEvents：事件 → 消息与卡片', () => {
  const data: ProjectData = {
    id: 'p1',
    schedule: [
      { id: 's1', name: '茶歇', time: '15:00', duration: '30 分钟', note: '' },
      { id: 's2', name: '自由交流', time: '15:30', duration: '30 分钟', note: '' },
    ],
  };

  it('有调整卡：正文剥掉协议块，卡片待确认并带原值快照与流程提示', () => {
    const text = `好的，抽奖排在茶歇后。  \n${BLOCK}`;
    const r = replyFromEvents(text, EVENT, data);
    expect(r.content).toBe('好的，抽奖排在茶歇后。');
    expect(r.adjustCard).toMatchObject({ ...EVENT.adjust, status: 'pending' });
    expect(r.adjustCard?.orig).toBeDefined();
    /* 15:30 与自由交流同时开始 → 程序提示与 pending 同处展示 */
    expect(r.adjustCard?.scheduleNotes).toEqual(['「自由交流」（15:30 起 30 分钟）与「抽奖」（15:30 开始）时间重叠']);
    expect(r.directions).toEqual(EVENT.directions);
  });

  it('只有方向：不出卡、正文不动', () => {
    const r = replyFromEvents('可以考虑茶话会\n建议方向：茶话会|温馨|适合小团队', { adjust: null, directions: EVENT.directions }, data);
    expect(r.adjustCard).toBeUndefined();
    expect(r.content).toBe('可以考虑茶话会\n建议方向：茶话会|温馨|适合小团队');
    expect(r.directions).toHaveLength(1);
  });
});
