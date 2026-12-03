import { apiRequest } from '@/lib/apiClient';
import { DEFAULT_SCENE_STYLE, resolveSceneStyle, sceneReqChange, submitSceneGeneration } from '@/services/sceneGen';
import type { ProjectData } from '@/types/types';

vi.mock('@/lib/apiClient', () => ({ apiRequest: vi.fn() }));
const mockedRequest = vi.mocked(apiRequest);

async function submittedBody(data: ProjectData, opts?: Parameters<typeof submitSceneGeneration>[1]) {
  mockedRequest.mockReset();
  mockedRequest.mockResolvedValue({ task_id: 't1', task_status: 'submitted', prompt: '后端提示词' });
  const res = await submitSceneGeneration(data, opts);
  const [path, init] = mockedRequest.mock.calls[0];
  return { res, path, body: JSON.parse(String(init?.body)) };
}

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

  it('生成请求使用同一风格取值', async () => {
    const img = 'https://x/a.png';
    expect((await submittedBody({ scene: { beforeUrl: img, style: '森系' } })).body.options.style).toBe('森系');
    expect((await submittedBody({ scene: { beforeUrl: img } })).body.options.style).toBe(DEFAULT_SCENE_STYLE);
  });
});

/* 12-02 image-prompts-backend：生图提示词由后端组装，前端只发项目快照与布置选项 */
describe('submitSceneGeneration（只发数据）', () => {
  const data: ProjectData = {
    scene: { beforeUrl: 'https://x/a.png', density: 'rich', tags: ['花艺'], extra: '主桌加花' },
    requirements: { headcount: { value: '30 人', source: 'confirmed' } },
    chatLog: [{ id: 'm1', role: 'user', content: '很长的对话', ts: 1 }],
  };

  it('请求体不含提示词，选项按 显式指定 → 场景面板 → 默认 解析', async () => {
    const { path, body } = await submittedBody(data);
    expect(path).toBe('/api/v1/ai/scene/submit');
    expect(body).not.toHaveProperty('prompt');
    expect(body.options).toEqual({ style: DEFAULT_SCENE_STYLE, density: 'rich', tags: ['花艺'], extra: '主桌加花' });
    expect(body.image_list).toEqual([{ image: 'https://x/a.png' }]);
    expect(body.aspect_ratio).toBe('auto');
    expect(body.project.requirements).toEqual(data.requirements);
    expect(body.project).not.toHaveProperty('chatLog');

    const overridden = await submittedBody(data, { style: '奶油风', density: 'simple', tags: [], extra: '' });
    expect(overridden.body.options).toEqual({ style: '奶油风', density: 'simple', tags: [], extra: '' });
  });

  it('返回后端实际使用的提示词', async () => {
    const { res } = await submittedBody(data);
    expect(res).toEqual({ taskId: 't1', prompt: '后端提示词' });
  });

  it('缺少场地原图或选项超限时不发请求', async () => {
    mockedRequest.mockReset();
    await expect(submitSceneGeneration({ scene: {} })).rejects.toThrow('缺少有效的场地原图');
    await expect(submitSceneGeneration(data, { extra: '长'.repeat(301) })).rejects.toThrow('补充说明');
    await expect(submitSceneGeneration(data, { tags: Array.from({ length: 13 }, (_, i) => `t${i}`) })).rejects.toThrow(
      '布置元素'
    );
    expect(mockedRequest).not.toHaveBeenCalled();
  });
});

/* 从 SceneModule「这张效果图对应旧布置要求」标注拆出，记录拆分前的行为 */
describe('sceneReqChange（效果图对应旧布置要求）', () => {
  const generated = (scene: NonNullable<ProjectData['scene']>, extra: Partial<ProjectData> = {}): ProjectData => ({
    ...extra,
    scene: { beforeUrl: 'https://x/before.png', afterUrl: 'https://x/after.webp', ...scene },
  });

  it('没有效果图：不标注', () => {
    expect(sceneReqChange({ scene: { stale: true } })).toBeNull();
  });

  it('刚按默认风格生成（未手选风格）：不误报要求已变化', () => {
    const d = generated({ lastReq: { style: DEFAULT_SCENE_STYLE, tags: ['灯光'] }, tags: ['灯光'] });
    expect(sceneReqChange(d)).toBeNull();
  });

  it('旧快照风格为空（旧数据）：视为未知，不算变化', () => {
    expect(sceneReqChange(generated({ style: '森系', lastReq: { style: '' } }))).toBeNull();
  });

  it('风格 / 元素 / 说明变化：给出旧要求与当前要求简述，旧说明超过 40 字截断', () => {
    const longExtra = '入口签到'.repeat(12); /* 48 字 */
    const d = generated({
      style: '森系',
      tags: ['灯光', '绿植'],
      extra: '新说明',
      lastReq: { style: '奶油风', tags: ['灯光'], extra: longExtra },
    });
    const r = sceneReqChange(d);
    expect(r?.curBrief).toBe('风格「森系」，元素「灯光、绿植」');
    expect(r?.oldReqBrief).toBe(`风格「奶油风」，元素「灯光」，说明「${longExtra.slice(0, 40)}…」`);
  });

  it('只有补充说明变化也标注', () => {
    const r = sceneReqChange(generated({ style: '森系', extra: '新', lastReq: { style: '森系', extra: '旧' } }));
    expect(r).toEqual({ oldReqBrief: '风格「森系」，说明「旧」', curBrief: '风格「森系」' });
  });

  it('显式 stale 标志：要求未变也标注', () => {
    const r = sceneReqChange(generated({ stale: true, style: '森系', lastReq: { style: '森系' } }));
    expect(r).toEqual({ oldReqBrief: '风格「森系」', curBrief: '风格「森系」' });
  });

  it('当前元素以已保存的 scene.tags 为准（字符串旧数据也归一化）', () => {
    const d = generated({ tags: '灯光、舞台' as unknown as string[], lastReq: { tags: ['灯光', '舞台'] } });
    expect(sceneReqChange(d)).toBeNull();
  });
});
