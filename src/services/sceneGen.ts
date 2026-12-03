import { VENUE_SAMPLES } from '@/data/venueSamples';
import { apiRequest } from '@/lib/apiClient';
import { normalizeTags } from '@/services/sceneTags';
import type { ProjectData } from '@/types/types';

const SAMPLE_BEFORE_PATHS = new Set<string>(VENUE_SAMPLES.map((s) => s.before));

export interface SceneGenOptions {
  style?: string;
  tags?: string[];
  density?: 'simple' | 'medium' | 'rich';
  extra?: string;
}

/** 未指定任何风格时的默认生图风格 */
export const DEFAULT_SCENE_STYLE = '现代温馨';

/**
 * 生图风格唯一解析规则：生成请求、lastReq / genTask 快照与「要求已变化」比较共用。
 * 顺序：本次显式指定 → 场景面板手选（scene.style）→ 需求风格 → 视觉主题 → 默认。
 */
export function resolveSceneStyle(data: ProjectData, override?: string): string {
  const pick = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  return (
    pick(override) ||
    pick(data.scene?.style) ||
    pick(data.requirements?.style?.value) ||
    pick(data.requirements?.visualTheme?.value) ||
    DEFAULT_SCENE_STYLE
  );
}

/** 与后端 `SceneOptionsIn` 一致的上限（超出时后端 422，这里提前给出可读提示） */
const SCENE_LIMITS = { style: 100, tags: 12, tagLen: 20, extra: 300 } as const;

/**
 * 生图请求的布置选项：风格按 resolveSceneStyle 解析（同一规则用于「要求已变化」比较），
 * 其余依次取本次显式指定 → 场景面板已保存输入 → 默认。提示词由后端按项目快照与这些选项组装。
 */
export function resolveSceneOptions(data: ProjectData, opts?: SceneGenOptions) {
  const scene = data.scene ?? {};
  return {
    style: resolveSceneStyle(data, opts?.style),
    density: opts?.density || scene.density || 'medium',
    tags: normalizeTags(opts?.tags ?? scene.tags),
    extra: opts?.extra ?? scene.extra ?? '',
  };
}

/** 提交布置生图任务（同源接口：对话触发、工作区生成按钮、正常/丰富布置共用） */
export async function submitSceneGeneration(
  data: ProjectData,
  opts?: SceneGenOptions
): Promise<{ taskId: string; prompt: string }> {
  const scene = data.scene ?? {};

  /* 参考图强制校验：布置生图必须携带当前活动的场地原图。
   * 缺失时明确报错并停止本次生成，绝不静默退化为纯文字概念生图
   * （纯文字生图无底图约束，必然产出结构完全不同的另一个空间）。 */
  const beforeUrl = scene.beforeUrl?.trim();
  /* 允许：本站上传图片（http/https）或内置样例场地的相对路径（后端已预置到对象存储，并做最终白名单校验） */
  if (!beforeUrl || !(/^https?:\/\//.test(beforeUrl) || SAMPLE_BEFORE_PATHS.has(beforeUrl))) {
    throw new Error('缺少有效的场地原图，已停止本次生成。请先上传或选择场地照片作为底图后再试。');
  }

  const options = resolveSceneOptions(data, opts);
  if (options.style.length > SCENE_LIMITS.style) throw new Error(`主题风格请控制在 ${SCENE_LIMITS.style} 字以内`);
  if (options.tags.length > SCENE_LIMITS.tags || options.tags.some((t) => t.length > SCENE_LIMITS.tagLen)) {
    throw new Error(`布置元素最多 ${SCENE_LIMITS.tags} 个，每个不超过 ${SCENE_LIMITS.tagLen} 字`);
  }
  if (options.extra.length > SCENE_LIMITS.extra) throw new Error(`补充说明请控制在 ${SCENE_LIMITS.extra} 字以内`);

  /* 只发数据：提示词由后端组装（请求中带 prompt 字段会被拒绝）。
   * 对话记录与界面状态不参与生图提示词，不随请求发送（避免长对话触发项目快照大小上限） */
  const { chatLog: _chatLog, ui: _ui, pendingConfirm: _pending, ...project } = data;
  const body = {
    project,
    options,
    resolution: '1k',
    /* 关键修复：有参考图时比例必须自适应原图（auto），而不是强制 16:9。
     * 强制固定比例会迫使上游对原图重新构图/裁切，空间比例与透视随之改变，
     * 这是此前「生图后场地结构像换了个空间」的直接原因之一。 */
    aspect_ratio: 'auto',
    /* 原场地照片以接口规定的参考图参数传入（上游按 image_list 做图生图局部编辑） */
    image_list: [{ image: beforeUrl }],
  };

  const resp = await apiRequest<{
    task_id?: string;
    task_status?: string;
    prompt?: string;
  }>('/api/v1/ai/scene/submit', {
    method: 'POST',
    body: JSON.stringify(body),
  });

  if (!resp?.task_id) {
    throw new Error(resp?.task_status || '生图任务提交失败');
  }

  /* 后端实际使用的提示词，写入 genTask 快照便于排查 */
  return { taskId: resp.task_id, prompt: resp.prompt ?? '' };
}
