import { collectUndone, computeAdjust, SCOPE_LABEL, syncColorWords, type AdjustOutcome } from '@/services/adjustApply';
import type { AdjustCard, AdjustPlan, ProjectData } from '@/types/types';

/* 这些用例记录的是当前行为（从 Workbench.applyAdjust 拆出前后必须一致），不是理想行为 */

const baseData = (): ProjectData => ({
  id: 'p1',
  requirements: {
    headcount: { value: '30 人', source: 'confirmed' },
    visualTheme: { value: '浅蓝', source: 'confirmed' },
  },
  theme: { name: '夏日海风派对', slogan: '一起吹吹风', highlights: ['浅蓝气球拱门', '手作冰饮'] },
  schedule: [
    { id: 's1', name: '签到', time: '13:30', duration: '30 分钟', note: '' },
    { id: 's2', name: '舞台表演', time: '14:00', duration: '40 分钟', note: '需要舞台灯光' },
    { id: 's3', name: '自由交流', time: '14:40', duration: '60 分钟', note: '' },
  ],
  budget: {
    limit: 5000,
    items: [
      { id: 'b1', name: '场地租赁', qty: 1, unitPrice: 2000 },
      { id: 'b2', name: '舞台搭建', qty: 1, unitPrice: 1200 },
      { id: 'b3', name: '饮品', qty: 30, unitPrice: 15 },
    ],
  },
  materials: [
    { id: 'm1', category: '装饰', name: '浅蓝气球', qty: '100 个', ready: false },
    { id: 'm2', category: '设备', name: '舞台音响', qty: '1 套', ready: false },
  ],
  copies: {
    invite: '诚邀你来参加浅蓝色调的夏日派对',
    hosting: '欢迎大家来到今天的派对',
    onsite: ['签到处在浅蓝气球墙旁边'],
  },
  scene: {
    beforeUrl: '/images/layout-reference/a.png',
    afterUrl: '/images/after.png',
    style: '浅蓝清新',
    tags: ['舞台', '气球'],
    extra: '',
  },
  chatLog: [],
});

const card = (plan: AdjustPlan, extra: Partial<AdjustCard> = {}): AdjustCard => ({
  change: '调整',
  affects: [],
  keep: [],
  pending: [],
  manualWarn: [],
  plan,
  status: 'pending',
  ...extra,
});

/** 断言是「写入」分支并取出结果 */
const written = (o: AdjustOutcome) => {
  if ('result' in o) throw new Error(`预期写入，实际直接返回：${JSON.stringify(o.result)}`);
  return o;
};
/** 断言是「不写入、直接返回」分支并取出结果 */
const returned = (o: AdjustOutcome) => {
  if (!('result' in o)) throw new Error('预期直接返回，实际产生了写入');
  return o.result;
};

describe('computeAdjust：前置拦截（不写入）', () => {
  it('已应用且没有未完成项：拒绝重复确认', () => {
    const r = returned(computeAdjust(baseData(), card({ theme: { name: '新主题' } }, { status: 'applied' })));
    expect(r).toEqual({ ok: false, modules: [], failed: ['该建议已应用，无需重复确认'] });
  });

  it('已应用但有未完成项：允许重试，只处理未完成字段', () => {
    const o = written(
      computeAdjust(
        baseData(),
        card({ theme: { name: '新主题' }, budgetAdd: [{ name: '摄影', qty: 1, unitPrice: 800 }] }, { status: 'applied', undoneFields: ['budget'] })
      )
    );
    expect(o.modules).toEqual(['budget']);
    expect(o.nextData.theme?.name).toBe('夏日海风派对');
    expect(o.nextData.budget?.items.map((x) => x.name)).toContain('摄影');
  });

  it('配色已落地且同步域无旧色词：幂等收敛为完成，不重复写入', () => {
    const d = baseData();
    d.requirements = { ...d.requirements, visualTheme: { value: '珊瑚粉', source: 'confirmed' } };
    d.theme = { ...d.theme, highlights: ['珊瑚粉气球拱门'] };
    d.scene = { ...d.scene, style: '珊瑚粉清新' };
    d.copies = { invite: '珊瑚粉派对', hosting: '欢迎', onsite: [] };
    const r = returned(computeAdjust(d, card({ visualTheme: '珊瑚粉' })));
    expect(r).toEqual({ ok: true, modules: ['plan'] });
  });

  it('幂等识别里文案三项是「或」关系：邀请函仍含旧色词但主持词干净时也判定已落地', () => {
    const d = baseData();
    d.requirements = { ...d.requirements, visualTheme: { value: '珊瑚粉', source: 'confirmed' } };
    d.theme = { ...d.theme, highlights: ['珊瑚粉气球拱门'] };
    d.scene = { ...d.scene, style: '珊瑚粉清新' };
    d.copies = { invite: '浅蓝色调的派对', hosting: '欢迎', onsite: ['浅蓝气球墙'] };
    const r = returned(computeAdjust(d, card({ visualTheme: '珊瑚粉' })));
    expect(r).toEqual({ ok: true, modules: ['plan'] });
  });

  it('用户要改主题名/口号，建议却只写了配色：阻止应用', () => {
    const r = returned(computeAdjust(baseData(), card({ visualTheme: '星空主题' }, { sourceText: '把选中的主题名和口号应用到活动主题' })));
    expect(r.ok).toBe(false);
    expect(r.failed?.[0]).toContain('写进了配色字段');
  });

  it('「只改流程，其余不变」但建议含费用改动：越界整体拒绝', () => {
    const r = returned(
      computeAdjust(
        baseData(),
        card(
          { schedulePatch: [{ name: '签到', time: '13:45' }], budgetAdd: [{ name: '摄影', qty: 1, unitPrice: 800 }] },
          { sourceText: '只改流程时间，其余不变' }
        )
      )
    );
    expect(r.ok).toBe(false);
    expect(r.failed?.[0]).toContain('本次请求只涉及流程');
    expect(r.failed?.[0]).toContain('费用');
  });

  it('等待确认期间目标被手工改过：拒绝覆盖', () => {
    const d = baseData();
    d.requirements = { ...d.requirements, visualTheme: { value: '墨绿', source: 'confirmed' } };
    const r = returned(computeAdjust(d, card({ visualTheme: '珊瑚粉' }, { orig: { visualTheme: '浅蓝' } })));
    expect(r).toEqual({ ok: false, modules: [], failed: ['视觉主题在等待期间已被修改，请重新发起配色调整'] });
  });

  it('补丁为空：没有可写入的变更', () => {
    const r = returned(computeAdjust(baseData(), card({})));
    expect(r).toEqual({ ok: false, modules: [], failed: ['本次建议未包含可写入的变更'] });
  });

  it('只删除不存在的环节：无变更，返回失败原因', () => {
    const r = returned(computeAdjust(baseData(), card({ scheduleRemoveNames: ['抽奖'] })));
    expect(r).toEqual({ ok: false, modules: [], failed: ['未找到「抽奖」环节，未删除'] });
  });
});

describe('computeAdjust：配色与主题', () => {
  it('配色变更：写入视觉主题并同步替换亮点、场景主题、文案中的旧色词', () => {
    const d = baseData();
    const o = written(computeAdjust(d, card({ visualTheme: ' 珊瑚粉 ' })));
    expect(o.modules).toEqual(['plan']);
    expect(o.failed).toEqual([]);
    expect(o.undoneFields).toEqual([]);
    expect(o.nextData.requirements?.visualTheme).toEqual({ value: '珊瑚粉', source: 'confirmed' });
    expect(o.nextData.theme?.highlights).toEqual(['珊瑚粉气球拱门', '手作冰饮']);
    expect(o.nextData.scene?.style).toBe('珊瑚粉清新');
    expect(o.nextData.copies?.invite).toBe('诚邀你来参加珊瑚粉色调的夏日派对');
    expect(o.nextData.copies?.onsite).toEqual(['签到处在珊瑚粉气球墙旁边']);
    /* 不在配色同步范围的字段原样保留（引用不变） */
    expect(o.nextData.schedule).toBe(d.schedule);
    expect(o.nextData.budget).toBe(d.budget);
    expect(o.nextData.materials).toBe(d.materials);
  });

  /* 已知问题（拆分时发现，按要求只记录不修）：范围受限时 syncColorWords 只收到部分字段，
   * 未传入的 theme / scene / copies 返回 undefined，随后被整体赋值给局部变量并写入 nextData，
   * 于是「只改配色」反而清空了活动主题、场景布置（含原图 / 效果图）和文案。修复后应改为断言三者引用不变。 */
  it('「只改配色，其余不变」：写入视觉主题；当前实现会把未同步的主题 / 场景 / 文案置为 undefined（已知问题）', () => {
    const d = baseData();
    const o = written(computeAdjust(d, card({ visualTheme: '珊瑚粉' }, { sourceText: '只改配色，其余不变' })));
    expect(o.nextData.requirements?.visualTheme?.value).toBe('珊瑚粉');
    expect(o.modules).toEqual(['plan']);
    expect('theme' in o.nextData && o.nextData.theme).toBeUndefined();
    expect('scene' in o.nextData && o.nextData.scene).toBeUndefined();
    expect('copies' in o.nextData && o.nextData.copies).toBeUndefined();
  });

  it('主题字段级合并：只写提供的字段，slogan 为 null 表示清空', () => {
    const o = written(computeAdjust(baseData(), card({ theme: { name: '星光夜话', slogan: null } })));
    expect(o.modules).toEqual(['plan']);
    expect(o.nextData.theme).toEqual({ name: '星光夜话', slogan: '', highlights: ['浅蓝气球拱门', '手作冰饮'] });
  });
});

describe('computeAdjust：流程 / 预算 / 物料', () => {
  it('流程：删除、字段补丁、新增（时间补零、同名不重复新增）', () => {
    const o = written(
      computeAdjust(
        baseData(),
        card({
          scheduleRemoveNames: ['自由交流'],
          schedulePatch: [{ name: '签到', time: '13:45' }],
          scheduleAdd: [
            { name: '抽奖', time: '9:5', duration: '10 分钟' },
            { name: '签到', time: '08:00' },
          ],
        })
      )
    );
    expect(o.modules).toEqual(['plan']);
    expect(o.failed).toEqual([]);
    const s = o.nextData.schedule ?? [];
    expect(s.map((x) => x.name)).toEqual(['签到', '舞台表演', '抽奖']);
    expect(s[0]).toEqual({ id: 's1', name: '签到', time: '13:45', duration: '30 分钟', note: '' });
    expect(s[2]).toMatchObject({ name: '抽奖', time: '09:05', duration: '10 分钟', note: '' });
    expect(s[2].id).toMatch(/^adj-/);
  });

  it('流程：部分失败时成功部分照常写入，失败环节记入未完成', () => {
    const o = written(computeAdjust(baseData(), card({ scheduleRemoveNames: ['抽奖', '自由交流'] })));
    expect(o.modules).toEqual(['plan']);
    expect(o.failed).toEqual(['未找到「抽奖」环节，未删除']);
    expect(o.undoneFields).toEqual(['schedule']);
    expect(o.nextData.schedule?.map((x) => x.name)).toEqual(['签到', '舞台表演']);
  });

  it('流程：重试模式下找不到要删除的环节视为上次已删成功，静默跳过', () => {
    const r = returned(computeAdjust(baseData(), card({ scheduleRemoveNames: ['抽奖'] }, { undoneFields: ['schedule'] })));
    expect(r).toEqual({ ok: false, modules: [], failed: ['本次建议未包含可写入的变更'] });
  });

  it('预算：按名称删除、未知单价记待询价、同名不重复新增，上限不动', () => {
    const o = written(
      computeAdjust(
        baseData(),
        card({
          budgetRemoveNames: ['舞台搭建', '烟花'],
          budgetAdd: [
            { name: '摄影', qty: 0, unitPrice: null },
            { name: '饮品', qty: 50, unitPrice: 10 },
            { name: '  ', qty: 1, unitPrice: 1 },
          ],
        })
      )
    );
    expect(o.modules).toEqual(['budget']);
    expect(o.failed).toEqual(['未找到「烟花」费用项']);
    expect(o.undoneFields).toEqual(['budget']);
    expect(o.nextData.budget?.limit).toBe(5000);
    const items = o.nextData.budget?.items ?? [];
    expect(items.map((x) => x.name)).toEqual(['场地租赁', '饮品', '摄影']);
    expect(items[1]).toEqual({ id: 'b3', name: '饮品', qty: 30, unitPrice: 15 });
    expect(items[2]).toMatchObject({ name: '摄影', qty: 1, unitPrice: 0, priceUnknown: true });
  });

  it('物料：按「#id」后缀定位删除，新增缺分类时归入「其他」', () => {
    const o = written(
      computeAdjust(
        baseData(),
        card({
          materialsRemoveNames: ['音响#m2'],
          materialsAdd: [{ category: '', name: '桌旗', qty: '4 条' }],
        })
      )
    );
    expect(o.modules).toEqual(['budget']);
    expect(o.failed).toEqual([]);
    const mats = o.nextData.materials ?? [];
    expect(mats.map((x) => x.name)).toEqual(['浅蓝气球', '桌旗']);
    expect(mats[1]).toMatchObject({ category: '其他', name: '桌旗', qty: '4 条', ready: false });
  });

  it('预算与物料同时变更：modules 里 budget 出现两次（各自计入）', () => {
    const o = written(
      computeAdjust(
        baseData(),
        card({ budgetAdd: [{ name: '摄影', qty: 1, unitPrice: 800 }], materialsAdd: [{ category: '装饰', name: '桌旗', qty: '4 条' }] })
      )
    );
    expect(o.modules).toEqual(['budget', 'budget']);
  });

  it('「只改流程和物料，其余不变」但建议缺物料数据：照常写入流程，并记一条缺失说明', () => {
    const o = written(
      computeAdjust(baseData(), card({ schedulePatch: [{ name: '签到', time: '13:45' }] }, { sourceText: '只改流程和物料，其余不变' }))
    );
    expect(o.modules).toEqual(['plan']);
    expect(o.failed).toEqual(['本次请求还涉及物料，但建议里没有这些字段的变更数据，已记为未完成']);
    /* 缺失说明不进入 undoneFields（collectUndone 只认带具体失败关键字的已有补丁） */
    expect(o.undoneFields).toEqual([]);
  });
});

describe('computeAdjust：布置要求', () => {
  it('取消布置元素：已有效果图标记 stale，并级联清理相关流程、费用、物料', () => {
    const o = written(computeAdjust(baseData(), card({ sceneTags: ['气球'], sceneExtra: '入口加花艺' })));
    expect(o.modules).toEqual(['scene']);
    expect(o.nextData.scene).toMatchObject({ tags: ['气球'], extra: '入口加花艺', stale: true, afterUrl: '/images/after.png' });
    expect(o.nextData.schedule?.map((x) => x.name)).toEqual(['签到', '自由交流']);
    expect(o.nextData.budget?.items.map((x) => x.name)).toEqual(['场地租赁', '饮品']);
    expect(o.nextData.budget?.limit).toBe(5000);
    expect(o.nextData.materials?.map((x) => x.name)).toEqual(['浅蓝气球']);
  });

  it('字符串形式的 tags 也能安全拆分；没有效果图时不标 stale', () => {
    const d = baseData();
    d.scene = { beforeUrl: '/x.png', tags: ['舞台'] };
    const o = written(computeAdjust(d, card({ sceneTags: '气球、灯串' as unknown as string[] })));
    expect(o.nextData.scene?.tags).toEqual(['气球', '灯串']);
    expect(o.nextData.scene?.stale).toBeUndefined();
  });
});

describe('syncColorWords', () => {
  it('旧色词按词表顺序与新色词一一映射', () => {
    const r = syncColorWords({ copies: { invite: '浅蓝与米白的搭配' } }, '珊瑚粉与奶油白');
    expect(r.copies?.invite).toBe('珊瑚粉与奶油白的搭配');
  });

  it('替换后折叠相邻重复', () => {
    const r = syncColorWords({ scene: { style: '天蓝与浅蓝' } }, '珊瑚粉');
    expect(r.scene?.style).toBe('珊瑚粉');
  });

  it('没有命中旧色词时保持原引用', () => {
    const theme = { name: 'x', highlights: ['手作冰饮'] };
    const r = syncColorWords({ theme }, '珊瑚粉');
    expect(r.theme).toBe(theme);
  });
});

describe('collectUndone', () => {
  it('没有任何模块落地：补丁涉及的字段全部未完成', () => {
    expect(
      collectUndone({ visualTheme: '粉', theme: { name: 'x' }, scheduleAdd: [{ name: 'a' }], materialsRemoveNames: ['b'], sceneStyle: '' }, [], [])
    ).toEqual(['visualTheme', 'theme', 'schedule', 'materials', 'scene']);
  });

  it('部分落地：只按失败关键字记未完成', () => {
    expect(collectUndone({ budgetRemoveNames: ['x'], scheduleRemoveNames: ['y'] }, ['未找到「x」费用项'], ['plan'])).toEqual(['budget']);
  });
});

it('SCOPE_LABEL 覆盖全部范围模块', () => {
  expect(Object.keys(SCOPE_LABEL).sort()).toEqual(
    ['budget', 'conditions', 'copies', 'materials', 'scene', 'schedule', 'tasks', 'theme', 'visualTheme'].sort()
  );
});
