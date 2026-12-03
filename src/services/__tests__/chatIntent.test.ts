import { INSPIRATIONS } from '@/data/inspiration';
import { parseSuggestedDirections } from '@/services/ai';
import {
  DETAIL_INDEX,
  DETAIL_OPTIONS,
  FACT_LABEL,
  parseInspirationRefs,
  RESOURCE_HINT_RE,
  sanitizeReply,
  stripProtocolLines,
} from '@/services/chatIntent';
import { classifyUserIntent } from '@/services/facts';

/* 这些用例记录的是当前行为（拆分前后必须一致），不是理想行为 */

const idOf = (title: string) => {
  const hit = INSPIRATIONS.find((e) => e.title === title);
  if (!hit) throw new Error(`灵感库缺少测试依赖条目：${title}`);
  return hit.id;
};

describe('RESOURCE_HINT_RE（send：用户主动问购买 / 场地才展示资源提示）', () => {
  it.each(['这些气球在哪里买比较便宜', '场地租赁大概多少钱', '帮我列一份采购清单', '有没有靠谱的采购渠道'])(
    '命中：%s',
    (text) => {
      expect(RESOURCE_HINT_RE.test(text)).toBe(true);
    }
  );

  it('只提到场地也会命中（「场地」本身就是关键词）', () => {
    expect(RESOURCE_HINT_RE.test('场地在公司三楼会议室')).toBe(true);
  });

  it.each(['帮我把流程排得紧凑一点', '主题换成森林风', '人数大概 30 人，预算 5000'])('不命中：%s', (text) => {
    expect(RESOURCE_HINT_RE.test(text)).toBe(false);
  });
});

/* 生成类意图由 facts.ts 的 classifyUserIntent 统一识别（send / retryLast 据此分发），这里用真实短语固定其判定 */
describe('classifyUserIntent（对话里的生成意图）', () => {
  it.each(['帮我生成布置效果图', '帮我画一张场地效果图', '渲染一张现场图'])('生图请求：%s', (text) => {
    const intent = classifyUserIntent(text);
    expect(intent.allowScene).toBe(true);
    expect(intent.allowScheme).toBe(false);
  });

  it.each(['帮我生成方案', '给我一个完整方案', '帮我制定一份活动计划'])('方案请求：%s', (text) => {
    const intent = classifyUserIntent(text);
    expect(intent.allowScheme).toBe(true);
    expect(intent.allowScene).toBe(false);
  });

  it.each(['先不生成方案，聊聊预算', '暂时不出完整方案'])('否定方案不触发生成：%s', (text) => {
    expect(classifyUserIntent(text).allowScheme).toBe(false);
  });

  it.each(['不用做效果图', '别重新生成图片'])('否定生图不触发生成，并标记 sceneNegated：%s', (text) => {
    const intent = classifyUserIntent(text);
    expect(intent.allowScene).toBe(false);
    expect(intent.sceneNegated).toBe(true);
  });

  /* 回归：正反问里的「不」曾被当成否定，「能不能帮我出效果图」既不生图还被标记为禁止生图 */
  it.each([
    ['能不能帮我出一张效果图', 'allowScene'],
    ['可不可以生成一张布置图', 'allowScene'],
    ['能不能帮我生成完整方案', 'allowScheme'],
    ['要不要先做一份活动计划', 'allowScheme'],
  ] as const)('正反问是请求不是否定：%s', (text, field) => {
    const intent = classifyUserIntent(text);
    expect(intent[field]).toBe(true);
    expect(intent.sceneNegated).toBe(false);
  });

  it('真正的否定仍然生效：不要生成效果图', () => {
    const intent = classifyUserIntent('不要生成效果图');
    expect(intent.allowScene).toBe(false);
    expect(intent.sceneNegated).toBe(true);
  });

  /* 「来一张…」不算生成请求：「来」太常见（来自、原来、来宾），不加入动作词，保持保守 */
  it('「来一张场地效果图」目前不识别为生图请求', () => {
    expect(classifyUserIntent('来一张场地效果图').allowScene).toBe(false);
  });

  it.each(['人数大概 30 人，预算 5000', '这个场地能容纳多少人', '场地在公司三楼会议室'])('只聊条件不触发生成：%s', (text) => {
    const intent = classifyUserIntent(text);
    expect(intent.allowScheme).toBe(false);
    expect(intent.allowScene).toBe(false);
  });
});

describe('详略档位与字段标签', () => {
  it('DETAIL_INDEX 与 DETAIL_OPTIONS 顺序一致（滑块索引 ↔ 档位）', () => {
    for (const o of DETAIL_OPTIONS) {
      expect(DETAIL_OPTIONS[DETAIL_INDEX[o.key]].key).toBe(o.key);
    }
  });

  it('FACT_LABEL 覆盖条件同步会写入的字段', () => {
    expect(['headcount', 'budget', 'region', 'date', 'otherNeeds'].map((k) => FACT_LABEL[k])).toEqual([
      '人数',
      '预算',
      '地区',
      '时间',
      '其他要求',
    ]);
  });
});

describe('stripProtocolLines（展示层隐藏协议行）', () => {
  it('隐藏「建议方向：」「参考灵感：」行（全角、半角冒号），保留正文', () => {
    const text = [
      '可以考虑两个方向：',
      '建议方向：温馨小聚｜轻松氛围',
      '  建议方向:户外露营｜自然',
      '参考灵感：你画我猜、破冰宾果',
      '你更倾向哪一个？',
    ].join('\n');
    expect(stripProtocolLines(text)).toBe('可以考虑两个方向：\n你更倾向哪一个？');
  });

  it('剥离已闭合的「调整建议」块，块前后的正文保留', () => {
    const text = '我建议把签到提前：\n```调整建议\n{"change":"签到提前 10 分钟"}\n```\n确认后我再更新流程。';
    expect(stripProtocolLines(text)).toBe('我建议把签到提前：\n\n确认后我再更新流程。');
  });

  it('流式期间协议块未闭合：从围栏起点整段截断，不露出半截 JSON', () => {
    const text = '我建议这样调整：\n```调整建议\n{"change":"签到提';
    expect(stripProtocolLines(text)).toBe('我建议这样调整：');
  });

  it('当前行为：任何残留的代码围栏（包括普通代码块）都从起点截断', () => {
    expect(stripProtocolLines('示例：\n```js\nconsole.log(1)\n```\n后文')).toBe('示例：');
  });

  it('没有协议内容时原样返回', () => {
    expect(stripProtocolLines('好的，预算按 5000 来。\n还需要别的吗？')).toBe('好的，预算按 5000 来。\n还需要别的吗？');
  });
});

describe('parseInspirationRefs（参考灵感 → 可点击标签）', () => {
  it('解析灵感库中存在的标题，支持多种分隔符与半角冒号', () => {
    const text = '可以试试这些互动。\n参考灵感：你画我猜、歌曲竞猜，破冰宾果\n参考灵感:团队问答';
    expect(parseInspirationRefs(text)).toEqual([
      { id: idOf('你画我猜'), title: '你画我猜' },
      { id: idOf('歌曲竞猜'), title: '歌曲竞猜' },
      { id: idOf('破冰宾果'), title: '破冰宾果' },
      { id: idOf('团队问答'), title: '团队问答' },
    ]);
  });

  it('标题必须与灵感库完全一致，不匹配的不伪造来源；重复条目去重', () => {
    const text = '参考灵感：你画我猜；不存在的灵感；你画我猜 ；你画我';
    expect(parseInspirationRefs(text)).toEqual([{ id: idOf('你画我猜'), title: '你画我猜' }]);
  });

  it('正文里提到灵感名但没有协议行时不产生标签', () => {
    expect(parseInspirationRefs('可以玩你画我猜，也可以玩破冰宾果。')).toEqual([]);
  });

  it('协议行必须在行首（去掉首尾空白后）', () => {
    expect(parseInspirationRefs('  参考灵感：你画我猜')).toEqual([{ id: idOf('你画我猜'), title: '你画我猜' }]);
    expect(parseInspirationRefs('我的参考灵感：你画我猜')).toEqual([]);
  });
});

/* 回归（12-02 真实模型走查 F1）：旧清理用 \s{2,} 把 \n\n 压成空格，段落塞进表格、协议行露出、方向只解析出 1 个且串位 */
describe('sanitizeReply（模型回复兜底清理）', () => {
  const reply = [
    '好的，按 20 人、一万以内来看，有三种轻松的方向：',
    '',
    '| 方向 | 体力 | 预算 |',
    '| --- | --- | --- |',
    '| 茶歇轻互动 | 低 | 约 3000 |',
    '| 桌面手作 | 低 | 约 5000 |',
    '',
    '你更想偏聊天还是偏动手？  选好后我再细化流程。',
    '',
    '',
    '',
    '建议方向：茶歇轻互动|自在聊天|难度低，最省体力',
    '建议方向：桌面手作|安静动手|难度中，成品可带走',
    '建议方向：看展再小聚|自由漫游|难度中，需步行转场',
  ].join('\n');

  it('保留段落与表格换行，只压行内多余空格，3 个以上换行收敛为 2 个', () => {
    const out = sanitizeReply(reply);
    expect(out).toContain('有三种轻松的方向：\n\n| 方向 | 体力 | 预算 |\n| --- | --- | --- |');
    expect(out).toContain('你更想偏聊天还是偏动手？ 选好后我再细化流程。\n\n建议方向：');
    expect(out).not.toMatch(/\n{3,}/);
  });

  it('清理后 parseSuggestedDirections 解析出 3 个方向且字段不串位', () => {
    let n = 0;
    const ds = parseSuggestedDirections(sanitizeReply(reply), () => `d${++n}`);
    expect(ds.map((d) => [d.name, d.style, d.note, d.budgetLevel])).toEqual([
      ['茶歇轻互动', '自在聊天', '难度低，最省体力', undefined],
      ['桌面手作', '安静动手', '难度中，成品可带走', undefined],
      ['看展再小聚', '自由漫游', '难度中，需步行转场', undefined],
    ]);
  });

  it('展示层隐藏协议行，正文表格完整', () => {
    const shown = stripProtocolLines(sanitizeReply(reply));
    expect(shown).not.toContain('建议方向');
    expect(shown).toContain('| 桌面手作 | 低 | 约 5000 |');
  });

  it('剥离照抄的提示词残句，去掉行尾空白', () => {
    expect(sanitizeReply('你好（如果昵称未知则用"你"），今天   想聊什么？  \n下一行')).toBe('你好，今天 想聊什么？\n下一行');
  });
});
