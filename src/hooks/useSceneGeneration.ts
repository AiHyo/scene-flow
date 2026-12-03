import type { MutableRefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { apiRequest } from '@/lib/apiClient';
import { imageExt } from '@/lib/utils';
import type { ProjectData, SceneState } from '@/types/types';

interface QueryResp {
  task_status: string;
  task_status_msg?: string;
  images?: Array<{ url?: string; file?: string }>;
}

export interface SceneGenerationParams {
  data: ProjectData;
  scene: SceneState;
  setScene: (p: Partial<SceneState>) => void;
  /** 最新 scene（每次渲染同步）：轮询结果写回时基于最新值，不覆盖期间的新输入 */
  sceneRef: MutableRefObject<SceneState>;
  patchNowRef: MutableRefObject<(partial: Partial<ProjectData>) => void>;
  /** 外部请求打开生成要求预览（对话区「生成布置效果」入口；用户确认才真正生图） */
  genSignal?: number;
  /** 共用生图流程（与对话内触发同源；按钮/对话/轮询统一走这里，含全局任务锁检查） */
  onGenerate?: (opts?: { density?: 'simple' | 'medium' | 'rich'; tags?: string[]; extra?: string }) => Promise<{ ok: boolean; message?: string; needsBefore?: boolean; busy?: boolean }>;
  /** 按钮触发生图前，先在会话流插入自然用户请求（与对话触发同一流程） */
  onUserRequest?: (msg: string) => void;
  /** 生图任务状态消息进会话（失败反馈等，携带成果标签） */
  onTaskLog?: (msg: string, actionTag?: { label: string; module: 'plan' | 'scene' | 'budget' }) => void;
  /** 全局任务锁：任一 AI 任务进行中禁用生图入口 */
  taskLocked?: boolean;
  /** 当前布置输入（本次生图请求的选项） */
  density: 'simple' | 'medium' | 'rich';
  tags: string[];
  extra: string;
}

/** 布置效果图生成：提交（共用 onGenerate）、轮询与结果写回、切页 / 刷新后恢复查询、下载原图、对话入口定位 */
export function useSceneGeneration({
  data,
  scene,
  setScene,
  sceneRef,
  patchNowRef,
  genSignal,
  onGenerate,
  onUserRequest,
  onTaskLog,
  taskLocked,
  density,
  tags,
  extra,
}: SceneGenerationParams) {
  const [generating, setGenerating] = useState(false);
  /** 生成占用中：本地进行中或持久化任务查询中（防止重复提交/双轮询） */
  const busy = generating || scene.genTask?.status === 'querying';
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (pollRef.current) clearInterval(pollRef.current);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    []
  );

  /* ---------- 生成布置效果图（可灵） ---------- */
  /** 轮询生成任务（查询已提交任务，不重发请求）；结果/失败随项目写入 genTask，切页回来由恢复 effect 继续查询 */
  const startPolling = useCallback(
    (taskId: string, snap: NonNullable<SceneState['genTask']>) => {
      if (pollRef.current) clearInterval(pollRef.current);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      const startedAt = Date.now();
      let pollFails = 0; /* 连续失败计数：偶发网络错误容忍，连续失败才明确报错（不再永久静默） */
      pollRef.current = setInterval(async () => {
        try {
          const q = await apiRequest<QueryResp>('/api/v1/ai/scene/query', {
            method: 'POST',
            body: JSON.stringify({ task_id: taskId }),
          });
          pollFails = 0;
          if (!q) return;

          if (q.task_status === 'succeed' && q.images?.[0]?.url) {
            if (pollRef.current) clearInterval(pollRef.current);
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            /* 空白/占位图兜底：上游 succeed 但返回不可渲染图（如 1px 透明占位或损坏文件）时，
             * 视为生图失败明确报错，绝不把空白图写入 afterUrl 冒充有效效果图 */
            try {
              const checkRes = await fetch(q.images[0].url as string);
              if (!checkRes.ok) throw new Error(`HTTP ${checkRes.status}`);
              const originBlob = await checkRes.blob();
              const sizeOk = originBlob.size > 2048;
              let dimOk = true;
              try {
                const bitmap = await createImageBitmap(originBlob);
                dimOk = bitmap.width >= 64 && bitmap.height >= 64;
                bitmap.close();
              } catch {
                dimOk = true; /* 解码失败不据此判空，交由后续渲染错误提示 */
              }
              if (!sizeOk || !dimOk) throw new Error('blank or placeholder image');
            } catch (blankErr) {
              console.warn('生图结果为空或占位图，按失败处理', blankErr);
              patchNowRef.current({
                scene: { ...sceneRef.current, genTask: { ...snap, status: 'failed', error: '生成结果为空或不可用，请重试' } },
              });
              toast.error('生图结果为空，请重试');
              setGenerating(false);
              return;
            }
            /* 晚到结果保护：用户在生成期间更换了场地原图 → 本结果属旧任务，不再写入 afterUrl
             * 冒充新场地效果；仅清任务状态并明确提示（历史卡片由 chatLog 持久化保留） */
            const beforeChanged = !!snap.beforeUrl && sceneRef.current.beforeUrl !== snap.beforeUrl;
            if (beforeChanged) {
              patchNowRef.current({
                scene: { ...sceneRef.current, genTask: undefined },
              });
              toast.info('本次结果基于生成时的旧场地原图（期间已更换原图），已不作数；请用新原图重新生成');
              setGenerating(false);
              return;
            }
            /* 后端（_store_generated）已把生成结果转存为本站对象存储 WebP，直接使用返回的存储 URL；
             * 不再前端下载 → 压缩 → 再上传（多一份存储与一次有损压缩） */
            const finalUrl = q.images[0].url as string;
            /* 结果与本次任务的要求快照绑定写入（用 ref 取当前 scene，不覆盖期间的新输入） */
            patchNowRef.current({
              scene: {
                ...sceneRef.current,
                afterUrl: finalUrl,
                isExample: false,
                stale: false,
                lastReq: {
                  beforeUrl: snap.beforeUrl,
                  style: snap.style,
                  tags: snap.tags,
                  extra: snap.extra,
                  prompt: snap.prompt,
                  at: Date.now(),
                },
                genTask: undefined,
              },
            });
            toast.success('布置效果图已生成');
            setGenerating(false);
          } else if (q.task_status === 'failed') {
            if (pollRef.current) clearInterval(pollRef.current);
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            const msg = q.task_status_msg ?? '请稍后重试';
            patchNowRef.current({
              scene: { ...sceneRef.current, genTask: { ...snap, status: 'failed', error: msg } },
            });
            toast.error(`生成失败：${msg}`);
            setGenerating(false);
          }
        } catch (e) {
          /* 连续 3 次查询失败：明确报错（含真实错误信息），单次失败静默重试 */
          pollFails += 1;
          console.error(e);
          if (pollFails >= 3) {
            pollFails = 0;
            const msg = e instanceof Error && e.message ? e.message : '查询生成进度失败';
            toast.error(`查询布置效果图进度连续失败：${msg.slice(0, 80)}；任务可能仍在后台进行，稍后回到本页会自动恢复查询`);
          }
        }
        if (Date.now() - startedAt > 10 * 60 * 1000) {
          if (pollRef.current) clearInterval(pollRef.current);
          patchNowRef.current({
            scene: {
              ...sceneRef.current,
              genTask: { ...snap, status: 'failed', error: '生成超时，请重试' },
            },
          });
          toast.error('生成超时，请稍后重试');
          setGenerating(false);
        }
      }, 7000);

      timeoutRef.current = setTimeout(() => {
        if (pollRef.current) clearInterval(pollRef.current);
        patchNowRef.current({
          scene: {
            ...sceneRef.current,
            genTask: { ...snap, status: 'failed', error: '生成超时，请重试' },
          },
        });
        setGenerating(false);
        toast.error('生成超时，请稍后重试');
      }, 10 * 60 * 1000);
    },
    []
  );

  /* 恢复进行中的生成任务：切页/刷新回来继续查询（仅查询不重发）；超龄任务如实标失败待重试 */
  useEffect(() => {
    const t = scene.genTask;
    if (!t || t.status !== 'querying') return;
    if (Date.now() - t.submittedAt > 11 * 60 * 1000) {
      patchNowRef.current({
        scene: {
          ...sceneRef.current,
          genTask: { ...t, status: 'failed', error: '任务时间过长，状态待确认；可重试生成' },
        },
      });
      return;
    }
    setGenerating(true);
    startPolling(t.taskId, t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.genTask?.taskId]);

  const generate = useCallback(async () => {
    if (generating || scene.genTask?.status === 'querying') return;
    /* 全局任务锁：任一 AI 任务（对话/方向/方案/文案）进行中不允许同时生图 */
    if (taskLocked) {
      toast.info('当前有 AI 任务进行中，请稍候再生成布置效果图');
      return;
    }
    if (!scene.beforeUrl) {
      toast.info('请先上传或选择一张场地照片作为底图');
      return;
    }
    /* 共用生图流程：与对话内触发同源（triggerSceneFromAi），提交+任务快照+恢复查询统一 */
    if (!onGenerate) return;
    setGenerating(true);
    /* 按钮即对话：生图请求也进入会话流（成功后 sceneCard 消息由通用 effect 沉淀，失败由 Workbench 反馈） */
    onUserRequest?.(
      `请基于当前场地照片生成布置效果图（${density === 'simple' ? '简约' : density === 'rich' ? '丰富' : '适中'}布置${tags.length > 0 ? `，加入${tags.join('、')}` : ''}${extra.trim() ? `；${extra.trim()}` : ''}）。`
    );
    try {
      const res = await onGenerate({ density, tags: tags.length > 0 ? [...tags] : undefined, extra: extra.trim() || undefined });
      if (!res.ok) {
        onTaskLog?.(res.message || '提交生成失败，请重试');
        toast.error(res.message || '提交生成失败，请重试');
        setGenerating(false);
        return;
      }
      /* 成功提交：genTask 已写入项目，恢复 effect 会接手轮询；本地 generating 保持到轮询结束 */
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : '生成失败，请重试');
      setGenerating(false);
    }
  }, [generating, scene.beforeUrl, scene.genTask, setScene, taskLocked, onGenerate, density, tags, extra]);

  /* 下载已生成的布置效果图：下载原始图片文件（非画布截图），失败可见提示 */
  const downloadAfter = async (url: string) => {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      const theme = (data.requirements?.visualTheme?.value as string) || data.theme?.name || '布置效果图';
      a.download = `布置效果图-${theme.slice(0, 12).replace(/[\\/:*?"<>|]/g, '-')}-${new Date().toISOString().slice(0, 10)}${imageExt(blob.type)}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(a.href);
      toast.success('已开始下载布置图');
    } catch (e) {
      console.error(e);
      toast.error('下载失败，可长按或右键图片另存');
    }
  };

  /* 对话区「生成布置效果」入口：切换到本页签并滚动到布置要求区（用户确认才生图，入口不自动调用） */
  useEffect(() => {
    if (!genSignal) return;
    document.getElementById('scene-req-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [genSignal]);

  return { generating, busy, generate, downloadAfter };
}

export type SceneGeneration = ReturnType<typeof useSceneGeneration>;
