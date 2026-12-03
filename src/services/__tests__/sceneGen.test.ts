import { buildScenePrompt, DEFAULT_SCENE_STYLE, resolveSceneStyle } from '@/services/sceneGen';
import type { ProjectData } from '@/types/types';

/* 12-02 真实模型走查 F4：生图时风格回退为默认写入快照，比较时用原始 scene.style（空串），刚生成就误报「要求已变化」 */
describe('resolveSceneStyle（生图风格唯一解析规则）', () => {
  it('回退顺序：显式指定 → scene.style → requirements.style → visualTheme → 默认', () => {
    const full: ProjectData = {
      scene: { style: '森系' },
      requirements: { style: { value: '复古', source: 'confirmed' }, visualTheme: { value: '多巴胺', source: 'confirmed' } },
    };
    expect(resolveSceneStyle(full, '奶油风')).toBe('奶油风');
    expect(resolveSceneStyle(full)).toBe('森系');
    expect(resolveSceneStyle({ ...full, scene: { style: '  ' } })).toBe('复古');
    expect(resolveSceneStyle({ requirements: { visualTheme: { value: '多巴胺', source: 'ai' } } })).toBe('多巴胺');
    expect(resolveSceneStyle({})).toBe(DEFAULT_SCENE_STYLE);
  });

  it('用户手选风格优先于方案视觉主题', () => {
    expect(
      resolveSceneStyle({ scene: { style: '森系' }, requirements: { visualTheme: { value: '多巴胺', source: 'confirmed' } } })
    ).toBe('森系');
  });

  it('未手选风格：生成快照与生成后的当前风格一致（不判定为已变化）', () => {
    const data: ProjectData = { scene: { beforeUrl: 'https://x/a.png' } };
    const snapshot = resolveSceneStyle(data, undefined);
    expect(snapshot).toBe(DEFAULT_SCENE_STYLE);
    expect(resolveSceneStyle(data)).toBe(snapshot);
    const withTheme: ProjectData = { ...data, requirements: { visualTheme: { value: '多巴胺', source: 'confirmed' } } };
    expect(resolveSceneStyle(withTheme)).toBe(resolveSceneStyle(withTheme, undefined));
  });

  it('生成后手动改风格：当前风格与快照不同（判定为已变化）', () => {
    const data: ProjectData = { scene: { beforeUrl: 'https://x/a.png' } };
    const snapshot = resolveSceneStyle(data);
    expect(resolveSceneStyle({ ...data, scene: { ...data.scene, style: '森系' } })).not.toBe(snapshot);
  });

  it('生成请求使用同一风格取值', () => {
    expect(buildScenePrompt({ scene: { style: '森系' } })).toContain('主题风格：森系');
    expect(buildScenePrompt({})).toContain(`主题风格：${DEFAULT_SCENE_STYLE}`);
  });
});
