import { buildSceneMaterials, DECOR_TAGS } from '@/services/sceneMaterials';

/* 从 SceneModule「本次布置采用材料清单」拆出，记录拆分前的行为 */
describe('buildSceneMaterials（布置材料清单与合作推荐）', () => {
  it('没有快照也没有输入：取前 3 个预设元素，短名补「饰品/组合」', () => {
    const items = buildSceneMaterials(undefined, [], []);
    expect(items.map((i) => i.name)).toEqual(DECOR_TAGS.slice(0, 3).map((t) => `${t}饰品/组合`));
  });

  it('生成快照的元素优先于当前输入（空快照数组也算快照）', () => {
    expect(buildSceneMaterials(['照片墙'], ['灯光'], []).map((i) => i.name)).toEqual(['照片墙饰品/组合']);
    expect(buildSceneMaterials([], ['灯光'], [])).toEqual([]);
  });

  it('只挂线上合作目录里命中关键词的推广标签，未命中不挂', () => {
    const [arch, none] = buildSceneMaterials(['气球拱门', '复古黑胶留声机'], [], []);
    expect(arch.name).toBe('气球拱门');
    expect(arch.partner?.name).toBe('奶油风气球拱门套装');
    expect(none.partner).toBeUndefined();
  });

  it('补充项目已有物料（前 4 项，名称已包含的不重复）', () => {
    const items = buildSceneMaterials(['签到背景板'], [], [
      { id: 'm1', name: '签到', category: '布置' },
      { id: 'm2', name: '桌旗', category: '布置' },
      { id: 'm3', name: 'a' },
      { id: 'm4', name: 'b' },
      { id: 'm5', name: 'c' },
    ]);
    expect(items.map((i) => i.name)).toEqual(['签到背景板', '桌旗', 'a', 'b']);
    expect(items[1]).toMatchObject({ category: '布置', partner: { name: '香槟金桌旗椅套套装' } });
  });
});
