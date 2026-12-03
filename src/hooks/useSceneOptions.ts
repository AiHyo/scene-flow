import type { MutableRefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { normalizeTags } from '@/services/sceneTags';
import type { ProjectData, SceneState } from '@/types/types';

export interface SceneOptionsParams {
  scene: SceneState;
  /** 最新 scene（每次渲染同步）：防抖到期后基于最新值落库 */
  sceneRef: MutableRefObject<SceneState>;
  /** 最新 patchNow：关键场景变更立即落库 */
  patchNowRef: MutableRefObject<(partial: Partial<ProjectData>) => void>;
}

/** 布置要求输入（布置程度 / 主题风格 / 元素标签 / 补充说明）与对比分割位置：本地草稿 + 防抖立即落库，切页签卸载时补写未落盘输入 */
export function useSceneOptions({ scene, sceneRef, patchNowRef }: SceneOptionsParams) {
  const [style, setStyle] = useState('');
  const [extra, setExtra] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [density, setDensity] = useState<'simple' | 'medium' | 'rich'>('medium');
  const [customTag, setCustomTag] = useState('');
  const inputDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSceneRef = useRef<Partial<SceneState>>({});
  const posDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* 挂载时从项目恢复布置输入与分割位置（旧项目缺字段按空/默认，不覆盖已有数据） */
  useEffect(() => {
    setStyle(scene.style ?? scene.notes ?? '');
    setExtra(scene.extra ?? '');
    setTags(normalizeTags(scene.tags));
    setDensity(scene.density ?? 'medium');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 布置输入 → 合并防抖 600ms 后立即落库（不走 800ms 二级防抖，防刷新丢失） */
  const persistSceneInput = useCallback((p: Partial<SceneState>) => {
    pendingSceneRef.current = { ...pendingSceneRef.current, ...p };
    if (inputDebounceRef.current) clearTimeout(inputDebounceRef.current);
    inputDebounceRef.current = setTimeout(() => {
      const pending = pendingSceneRef.current;
      pendingSceneRef.current = {};
      patchNowRef.current({ scene: { ...sceneRef.current, ...pending } });
    }, 600);
  }, []);

  useEffect(
    () => () => {
      /* 切页签卸载时把未落盘输入立即写回；整页刷新由 Workbench 的 beforeunload 保存兜底 */
      if (inputDebounceRef.current) clearTimeout(inputDebounceRef.current);
      if (posDebounceRef.current) clearTimeout(posDebounceRef.current);
      if (Object.keys(pendingSceneRef.current).length > 0) {
        const pending = pendingSceneRef.current;
        pendingSceneRef.current = {};
        patchNowRef.current({ scene: { ...sceneRef.current, ...pending } });
      }
    },
    []
  );

  const toggleTag = (t: string) => {
    const next = tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t];
    setTags(next);
    persistSceneInput({ tags: next });
  };

  /** 添加用户自定义元素标签 */
  const addCustomTag = () => {
    const val = customTag.trim();
    if (!val) return;
    if (tags.includes(val)) {
      toast.info('该布置元素已在列表中');
      setCustomTag('');
      return;
    }
    const next = [...tags, val];
    setTags(next);
    persistSceneInput({ tags: next });
    setCustomTag('');
    toast.success(`已添加布置元素：${val}`);
  };

  /** 对比分割位置变化：防抖 500ms 合并连续拖动后立即落库，刷新重开后停留在原位置 */
  const onComparePos = useCallback(
    (p: number) => {
      if (posDebounceRef.current) clearTimeout(posDebounceRef.current);
      posDebounceRef.current = setTimeout(() => {
        patchNowRef.current({ scene: { ...sceneRef.current, comparePos: Math.round(p) } });
      }, 500);
    },
    []
  );

  return {
    style,
    setStyle,
    extra,
    setExtra,
    tags,
    density,
    setDensity,
    customTag,
    setCustomTag,
    persistSceneInput,
    toggleTag,
    addCustomTag,
    onComparePos,
  };
}

export type SceneOptions = ReturnType<typeof useSceneOptions>;
