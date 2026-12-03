import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  clearDraft,
  getDraft,
  getProject,
  moveDraftToConflictBackup,
  saveDraft,
  updateProject,
  VersionConflictError,
} from '@/services/api';
import { normalizeListIds } from '@/services/normalize';
import { repairSceneData } from '@/services/sceneTags';
import type { ProjectData } from '@/types/types';

/** conflict：其他窗口已保存更新的版本，写入已暂停，等待用户在冲突弹窗中选择 */
export type SaveState = 'saved' | 'saving' | 'error' | 'idle' | 'pending' | 'conflict';

/** 工作台项目文档的加载与持久化：直通/草稿/服务端三路加载、800ms 防抖 + 关键变更立即落库、
 *  串行写入队列、versionRef 乐观锁与冲突两种处理、离开前冲刷 */
export function useProjectPersistence({
  id,
  authReady,
  userId,
}: {
  id: string | undefined;
  authReady: boolean;
  userId: string | null;
}) {
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [title, setTitle] = useState('');
  const [data, setData] = useState<ProjectData | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [savedAt, setSavedAt] = useState<string>('');

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);
  /* 乐观锁：当前编辑基于的服务端版本号（undefined = 未知，保存时不做版本校验，兼容旧草稿/直通路径） */
  const versionRef = useRef<number | undefined>(undefined);
  /* 版本冲突：弹窗等待用户选择期间暂停向服务端写入（仍写本地草稿），避免防抖保存反复触发冲突 */
  const [versionConflict, setVersionConflict] = useState<{ currentVersion: number } | null>(null);
  const conflictRef = useRef(false);

  /* ---------- 加载 ---------- */
  useEffect(() => {
    if (!authReady || !userId || !id) return;
    let cancelled = false;
    (async () => {
      /* 新建直通：创建页刚写入的项目数据经 sessionStorage 一次性带回（读取即删），
       * 免二次网络往返，进入工作区立即渲染；读取失败/不匹配时走正常加载 */
      try {
        const raw = sessionStorage.getItem('sf-fresh-data');
        if (raw) {
          sessionStorage.removeItem('sf-fresh-data');
          const fd = JSON.parse(raw) as { id: string; title: string; data: ProjectData };
          if (fd.id === id && fd.data) {
            setTitle(fd.title);
            setData(repairSceneData({ ...normalizeListIds(fd.data), id }));
            setSaveState('saved');
            setSavedAt('刚创建');
            setLoading(false);
            /* 幂等保险：后台静默对账一次（不阻塞渲染，仅校数据一致） */
            void getProject(id)
              .then((row) => {
                if (!row) return;
                /* 仅在尚未得知版本时补齐：若对账返回前已保存过，保存响应里的版本更新，不能被旧值覆盖 */
                if (versionRef.current === undefined) versionRef.current = row.version;
                const serverTs = new Date(row.updateTime).getTime();
                /* 本地无草稿且服务端版本新于直通写入（期间他端编辑）才覆盖 */
                const draft = userId ? getDraft(userId, id) : null;
                if (!draft && Date.now() > serverTs + 2000) {
                  setTitle(row.title);
                  setData(repairSceneData({ ...normalizeListIds(row.data), id }));
                }
              })
              .catch(() => undefined);
            return;
          }
        }
      } catch {
        /* 直通数据异常 → 正常网络加载 */
      }
      try {
        const row = await getProject(id);
        if (cancelled) return;
        if (!row) {
          setNotFound(true);
        } else {
          /* 本地草稿恢复：仅当草稿比服务端版本新时使用（不无条件覆盖），恢复后标记待同步并自动重发保存 */
          const draft = userId ? getDraft(userId, id) : null;
          const serverTs = new Date(row.updateTime).getTime();
          if (draft && draft.ts > serverTs) {
            /* 草稿重发保存以草稿当时基于的版本校验：若期间其他窗口已保存，会走冲突弹窗而不是静默覆盖 */
            versionRef.current = draft.baseVersion;
            setTitle(draft.title);
            /* 加载边界补列表稳定唯一 id（旧数据缺失/重复 id 的编辑串改修复；保留有效旧 id 与字段顺序） */
            setData(repairSceneData({ ...normalizeListIds(draft.data), id }));
            setSaveState('pending');
            setSavedAt('待同步');
            void persist(draft.title, normalizeListIds(draft.data));
          } else {
            if (draft && userId) clearDraft(userId, id);
            versionRef.current = row.version;
            setTitle(row.title);
            setData(repairSceneData({ ...normalizeListIds(row.data), id }));
            setSaveState('saved');
            setSavedAt('刚载入');
          }
        }
      } catch (e) {
        console.error(e);
        if (!cancelled) setNotFound(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, userId, id]);

  /* ---------- 编辑 + debounce 自动保存（串行队列：并发 PATCH 可能旧响应覆盖新数据，必须顺序落库） ---------- */
  const persistQueueRef = useRef<{ t: string; d: ProjectData } | null>(null);
  const persistingRef = useRef(false);
  /* 最新快照 ref：冲刷/离开必须取最新 data，禁止用渲染闭包旧快照（曾因此越线直写覆盖刚保存的 AI 回复） */
  const dataRef = useRef<ProjectData | null>(null);
  const titleRef = useRef('');
  useEffect(() => {
    dataRef.current = data;
    titleRef.current = title;
  }, [data, title]);
  const persist = useCallback(
    async (t: string, d: ProjectData): Promise<boolean> => {
      if (!id || !userId) return false;
      /* 请求未确认成功前先落本地草稿（按用户/项目隔离）：刷新后可恢复，防网络中断丢最后编辑 */
      saveDraft(userId, id, t, d, versionRef.current);
      /* 版本冲突待用户选择：只保留本地草稿，不向服务端写入 */
      if (conflictRef.current) return false;
      persistQueueRef.current = { t, d };
      if (persistingRef.current) {
        /* 有请求在飞：等待队列处理到本份并完成再返回（确认类写入需要真实结果；失败队列会保留待写项 → false） */
        const deadline = Date.now() + 15000;
        await new Promise<void>((resolve) => {
          const check = () => {
            if (!persistingRef.current || Date.now() > deadline) resolve();
            else setTimeout(check, 80);
          };
          setTimeout(check, 80);
        });
        return !persistQueueRef.current;
      }
      persistingRef.current = true;
      let ok = true;
      try {
        while (persistQueueRef.current) {
          const job = persistQueueRef.current;
          persistQueueRef.current = null;
          setSaveState('saving');
          try {
            const res = await updateProject(id, { title: job.t, data: job.d }, versionRef.current);
            versionRef.current = res.version;
            setSaveState('saved');
            setSavedAt(new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
            dirtyRef.current = false;
            clearDraft(userId, id);
          } catch (e) {
            /* 失败即停队列：保留草稿与待写状态，用户可重试（persist 再入队即可） */
            setSaveState(e instanceof VersionConflictError ? 'conflict' : 'error');
            ok = false;
            if (e instanceof VersionConflictError) {
              /* 其他窗口已保存过更新的版本：暂停写入，交给用户选择（加载最新 / 覆盖），绝不静默覆盖 */
              conflictRef.current = true;
              persistQueueRef.current = null;
              setVersionConflict({ currentVersion: e.currentVersion });
            } else {
              console.error(e);
            }
            break;
          }
        }
      } finally {
        persistingRef.current = false;
      }
      return ok;
    },
    [id, userId]
  );

  const scheduleSave = useCallback(
    (t: string, d: ProjectData) => {
      dirtyRef.current = true;
      /* 每次编辑立即写本地草稿：防抖窗口内刷新/关闭时草稿仍在，刷新后可恢复 */
      if (userId && id) saveDraft(userId, id, t, d, versionRef.current);
      /* 任何编辑立即显示「保存中」：不等待防抖到期才反馈，避免长时间打字时顶栏停留在旧状态 */
      setSaveState((s) => (s === 'error' || s === 'conflict' ? s : 'saving'));
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => persist(t, d), 800);
    },
    [persist, userId, id]
  );

  /* ---------- 版本冲突的两种处理（交互方案 A：由用户显式选择） ---------- */
  const handleLoadLatest = useCallback(async () => {
    if (!id || !userId) return;
    try {
      const row = await getProject(id);
      if (!row) {
        toast.error('这个活动已不存在或已被删除');
        return;
      }
      if (saveTimer.current) clearTimeout(saveTimer.current);
      /* 本窗口改动另存为冲突备份（不参与自动恢复），再以服务端最新版本为准 */
      moveDraftToConflictBackup(userId, id);
      versionRef.current = row.version;
      conflictRef.current = false;
      dirtyRef.current = false;
      setVersionConflict(null);
      setTitle(row.title);
      setData(repairSceneData({ ...normalizeListIds(row.data), id }));
      setSaveState('saved');
      setSavedAt('已加载最新');
      toast.info('已加载最新版本，你在本窗口的改动已备份在这台设备上');
    } catch (e) {
      /* 网络失败时保持弹窗，让用户重试或改选覆盖 */
      console.error(e);
      toast.error('加载最新版本失败，请检查网络后重试');
    }
  }, [id, userId]);

  const handleOverwrite = useCallback(async () => {
    if (!versionConflict || !dataRef.current) return;
    versionRef.current = versionConflict.currentVersion;
    conflictRef.current = false;
    setVersionConflict(null);
    /* 若期间又有第三个窗口保存，persist 会再次进入冲突并重新弹窗 */
    if (await persist(titleRef.current, dataRef.current)) toast.success('已用本窗口的内容覆盖');
  }, [versionConflict, persist]);

  const patch = useCallback(
    (partial: Partial<ProjectData>) => {
      setData((prev) => {
        if (!prev) return prev;
        const next = { ...prev, ...partial };
        scheduleSave(title, next);
        return next;
      });
    },
    [title, scheduleSave]
  );

  /** 关键变更（消息追加/更新、场景滑块位置）立即落库，不走 800ms 防抖：
   *  防抖窗口内刷新时 beforeunload 的异步保存会被浏览器取消，导致消息与滑块位置丢失 */
  const patchNow = useCallback(
    (partial: Partial<ProjectData>) => {
      setData((prev) => {
        if (!prev) return prev;
        const next = { ...prev, ...partial };
        if (saveTimer.current) clearTimeout(saveTimer.current);
        void persist(title, next);
        return next;
      });
    },
    [title, persist]
  );

  const onTitleChange = (v: string) => {
    setTitle(v);
    if (data) scheduleSave(v, data);
  };

  /* ---------- 离开前保存 ----------
   *  冲刷必须走唯一串行队列 persist（先写草稿再顺序落库），严禁绕过队列直写 updateProject：
   *  旧实现 deps 含 data，每次消息追加/建议回写触发重订阅时 cleanup 都会跑 flush——
   *  它一边 clearTimeout 杀掉待发的全量保存，一边用上一渲染的旧闭包 data（不含刚完成的 AI 回复）
   *  越线直写，与队列全量 PATCH 竞速，后落地者覆盖（9d3cb00e / 13586b91 首轮回复丢失根因）。
   *  现 deps 固定（仅 id/userId/persist），cleanup 只在真正离开页面时执行，且一律取 ref 最新快照入队。 */
  useEffect(() => {
    const flush = () => {
      if (!dirtyRef.current || !id || !userId || !dataRef.current) return;
      void persist(titleRef.current, dataRef.current);
    };
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      flush();
    };
  }, [id, userId, persist]);

  /** 最新已提交的项目快照：异步 AI 任务返回后读它（发起组件可能已随页签切换卸载，自身闭包 / ref 都是旧的） */
  const getLatestData = useCallback(() => dataRef.current, []);

  return {
    loading,
    notFound,
    title,
    data,
    setData,
    saveState,
    savedAt,
    versionConflict,
    saveTimer,
    dirtyRef,
    persist,
    scheduleSave,
    handleLoadLatest,
    handleOverwrite,
    patch,
    patchNow,
    getLatestData,
    onTitleChange,
  };
}

export type ProjectPersistence = ReturnType<typeof useProjectPersistence>;
