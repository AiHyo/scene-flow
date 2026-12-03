import { extractExplicitFacts, normalizeCnNumerals } from '@/services/facts';

/* 12-02 真实模型走查 F2：用户口语里的中文数字与「控制在 / 压到」类连接词曾全部抽不出预算 / 人数 */

describe('extractExplicitFacts：预算', () => {
  it.each([
    ['预算一万以内', 10000, 'hard'],
    ['预算就是一万以内，这是上限', 10000, 'hard'],
    ['预算控制在8000以内吧', 8000, 'hard'],
    ['预算压到8000', 8000, 'hard'],
    ['预算五千左右', 5000, 'reference'],
    ['预算一万五', 15000, 'hard'],
    ['预算两千五以内', 2500, 'hard'],
    ['预算8千', 8000, 'hard'],
    ['预算1.5万左右', 15000, 'reference'],
    ['预算1万5以内', 15000, 'hard'],
    ['预算5k以内', 5000, 'hard'],
    ['预算大概在3000', 3000, 'reference'],
    ['预算不超过6000元', 6000, 'hard'],
    ['总预算最多五千块', 5000, 'hard'],
    /* 原有阿拉伯数字用例不回退 */
    ['预算1万以内', 10000, 'hard'],
    ['预算10000元', 10000, 'hard'],
    ['预算 8000', 8000, 'hard'],
    ['预算8000以内', 8000, 'hard'],
    ['预算上限 2500', 2500, 'hard'],
    ['花费 5000', 5000, 'hard'],
    ['预算大概 3000', 3000, 'reference'],
    ['3000 元以内的预算', 3000, 'hard'],
  ] as const)('%s → %d（%s）', (text, limit, kind) => {
    const f = extractExplicitFacts(text);
    expect(f.budgetLimit).toBe(limit);
    expect(f.budgetKind).toBe(kind);
  });

  it.each(['预算还没定', '预算再多加2000', '预算再省2000', '把预算减少2000', '预算有限，看着办', '十分感谢', '千万别超支'])(
    '不提取：%s',
    (text) => {
      const f = extractExplicitFacts(text);
      expect(f.budgetLimit).toBeNull();
      expect(f.budgetKind).toBeNull();
    }
  );

  /* 检查补充：千分位逗号 / 冒号曾被当子句分隔（「预算3,000元」→ 3）；区间取上界；「3000多」是下限；增加到 / 提高到是目标值 */
  it.each([
    ['预算3,000元以内', 3000, 'hard'],
    ['预算 3,000 元', 3000, 'hard'],
    ['预算：五千', 5000, 'hard'],
    ['预算:3000，20人', 3000, 'hard'],
    ['预算三千到五千', 5000, 'hard'],
    ['预算1000-2000', 2000, 'hard'],
    ['预算1到2万', 20000, 'hard'],
    ['预算3000多', 3000, 'reference'],
    ['预算三千出头', 3000, 'reference'],
    ['预算增加到8000', 8000, 'hard'],
    ['预算提高到一万', 10000, 'hard'],
    ['人均两百元，预算一万', 10000, 'hard'],
  ] as const)('%s → %d（%s）', (text, limit, kind) => {
    const f = extractExplicitFacts(text);
    expect(f.budgetLimit).toBe(limit);
    expect(f.budgetKind).toBe(kind);
  });

  it.each(['一万个不愿意', '千万别超预算', '预算多给点', '预算砍一半', '人数上限30人', '人数上限是三十个人', '每人100元预算', '人均200', '买点零食和饮料', '零星几个人'])(
    '不提取（日常口语 / 人数 / 人均）：%s',
    (text) => {
      expect(extractExplicitFacts(text).budgetLimit).toBeNull();
    }
  );

  /* 0 是有效预算（免费活动）：明确说 0 / 零时照常提取，不被 n>0 吞掉 */
  it.each([
    ['预算为零', 0, 'hard'],
    ['预算0元', 0, 'hard'],
    ['零预算，大家自带零食', 0, 'hard'],
    ['预算是零，尽量不花钱', 0, 'hard'],
  ] as const)('%s → %d（%s）', (text, limit, kind) => {
    const f = extractExplicitFacts(text);
    expect(f.budgetLimit).toBe(limit);
    expect(f.budgetKind).toBe(kind);
  });

  it('「20人，3000元以内的预算」逗号照常切分：人数与预算都提取', () => {
    const f = extractExplicitFacts('20人，3000元以内的预算');
    expect(f.headcount).toBe('20 人');
    expect(f.budgetLimit).toBe(3000);
  });

  it('「未定」只影响所在子句：城市还没定，预算一万以内', () => {
    const f = extractExplicitFacts('城市还没定，预算一万以内');
    expect(f.region).toBeNull();
    expect(f.budgetLimit).toBe(10000);
  });
});

describe('extractExplicitFacts：人数', () => {
  it.each([
    ['大概三十个人', '30 人'],
    ['二十人左右', '20 人'],
    ['两百人的年会', '200 人'],
    ['一百五十人参加', '150 人'],
    ['给 20 人的团队', '20 人'],
    ['人数改成 18 人', '18 人'],
  ])('%s → %s', (text, headcount) => {
    expect(extractExplicitFacts(text).headcount).toBe(headcount);
  });

  it.each(['我们一起去', '一个人负责签到', '预算一万人民币'])('不提取人数：%s', (text) => {
    expect(extractExplicitFacts(text).headcount).toBeNull();
  });
});

describe('extractExplicitFacts：地区与日期', () => {
  it('在北京，下周六下午 → 北京 / 下周六', () => {
    const f = extractExplicitFacts('在北京，下周六下午');
    expect(f.region).toBe('北京');
    expect(f.date).toBe('下周六');
  });

  it.each([
    ['这周日搞个聚会', '这周日'],
    ['本周末', '本周末'],
    ['周五晚上', '周五'],
    ['下周找个时间', '下周'],
    ['下周一起吃饭', '下周'],
    ['下个月中旬', '下个月'],
    ['10 月 20 日', '10 月 20 日'],
  ])('%s → %s', (text, date) => {
    expect(extractExplicitFacts(text).date).toBe(date);
  });
});

describe('normalizeCnNumerals', () => {
  it.each([
    ['预算一万以内', '预算10000以内'],
    ['一万五', '15000'],
    ['两千五', '2500'],
    ['一万零五百元', '10500元'],
    ['三十个人', '30个人'],
    ['两百人', '200人'],
    ['1万5', '15000'],
    ['1万5千', '15000'],
  ])('%s → %s', (input, out) => {
    expect(normalizeCnNumerals(input)).toBe(out);
  });

  it.each(['一起', '十分开心', '一下', '千万别', '三个人一组', '下周六'])('不改写：%s', (input) => {
    expect(normalizeCnNumerals(input)).toBe(input);
  });
});

describe('extractExplicitFacts：修改指令（changes）', () => {
  it.each([
    ['预算控制在8000以内吧', ['budget']],
    ['预算改成五千以内', ['budget']],
    ['人数调整到30人', ['headcount']],
    ['地点改到上海', ['region']],
    ['时间改到下周六', ['date']],
  ] as const)('%s → %j', (input, expected) => {
    expect(extractExplicitFacts(input).changes).toEqual(expected);
  });

  it.each(['预算一万以内', '预算一万的话能办什么', '我们20人，在北京'])('仅提及、无修改动词：%s → 空', (input) => {
    expect(extractExplicitFacts(input).changes).toEqual([]);
  });

  it('修改动词只作用于所在子句：「人数20人，预算压到8000」只有预算是修改', () => {
    expect(extractExplicitFacts('人数20人，预算压到8000').changes).toEqual(['budget']);
  });
});
