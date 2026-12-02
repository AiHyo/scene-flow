import type { Dispatch, SetStateAction } from 'react';
import { useCallback } from 'react';
import { toast } from 'sonner';
import type { ProjectPersistence } from '@/hooks/useProjectPersistence';
import type { useChatLog } from '@/hooks/useChatLog';
import { computeAdjust } from '@/services/adjustApply';
import type { AdjustCard, ChatMessage, Direction, ReqSource } from '@/types/types';

type ModuleKey = 'plan' | 'scene' | 'budget';

/** 对话结果写回成果：明确条件同步、场地照片、调整建议卡、主题/文案草稿确认、AI 建议主题与方向 */
export function useChatWriteback({
  data,
  setData,
  title,
  persist,
  saveTimer,
  scheduleSave,
  patch,
  patchNow,
  updateChat,
  setFreshTabs,
}: Pick<
  ProjectPersistence,
  'data' | 'setData' | 'title' | 'persist' | 'saveTimer' | 'scheduleSave' | 'patch' | 'patchNow'
> &
  Pick<ReturnType<typeof useChatLog>, 'updateChat'> & {
    setFreshTabs: Dispatch<SetStateAction<ModuleKey[]>>;
  }) {
  /* 用户明确条件 → 写入需求摘要（程序确定性提取；区分硬上限与参考估价；已确认的既有决定不静默覆盖，改走调整确认） */
  const syncConditions = useCallback(
    (facts: {
      fields: string[];
      headcount: string | null;
      budgetLimit: number | null;
      budgetKind?: 'hard' | 'reference' | null;
      otherNeeds: string | null;
      region?: string | null;
      date?: string | null;
      duration?: string | null;
    }): string[] => {
      if (!data) return [];
      const r = data.requirements ?? {};
      const nextReq = { ...r };
      const written: string[] = [];
      const put = (key: 'headcount' | 'region' | 'date' | 'budget', value: string, source: ReqSource) => {
        const cur = nextReq[key];
        /* 已确认的不同值不静默覆盖（防聊天复述盖掉手填成果）；相同值不重复写 */
        if (cur && cur.value === value && cur.source !== 'undecided') return;
        if (cur && cur.source === 'confirmed' && cur.value !== value) return;
        nextReq[key] = { value, source };
        written.push(key);
      };
      if (facts.headcount) put('headcount', facts.headcount, 'confirmed');
      /* 城市/时间：用户原文保留（「下周」等相对时间保持原意，不静默确定具体日期） */
      if (facts.region) put('region', facts.region, 'confirmed');
      if (facts.date) put('date', facts.date, 'confirmed');
      let hardLimit: number | null = null;
      /* 0 是有效硬上限（免费）：用 != null 判定，不用真假（0 会被吞） */
      if (facts.budgetLimit != null) {
        if (facts.budgetKind === 'reference') {
          /* 参考估价：只记入摘要建议，不设硬上限、不动费用上限 */
          put('budget', `参考约 ${facts.budgetLimit.toLocaleString('zh-CN')} 元`, 'ai');
        } else {
          put('budget', `${facts.budgetLimit.toLocaleString('zh-CN')} 元以内`, 'confirmed');
          hardLimit = facts.budgetLimit; /* 明确上限才同步费用上限 */
        }
      }
      /* 明确时长并入其他需求携带（后续方案生成与时长校验的同一数据源）；已含同值不重复 */
      const durToMerge = facts.duration && !(nextReq.otherNeeds ?? '').includes(facts.duration) ? facts.duration : null;
      const needsInput = [facts.otherNeeds, durToMerge].filter((x): x is string => !!x && x.trim() !== '').join('；') || null;
      /* 其他需求：与用户已手填内容合并去重，不覆盖用户自己的表述 */
      if (needsInput) {
        const factsOther = { otherNeeds: needsInput };
        const existing = (nextReq.otherNeeds ?? '').trim();
        if (!existing) {
          nextReq.otherNeeds = needsInput;
          if (!written.includes('otherNeeds')) written.push('otherNeeds');
        } else if (!existing.includes(needsInput)) {
          nextReq.otherNeeds = `${existing}；${needsInput}`;
          if (!written.includes('otherNeeds')) written.push('otherNeeds');
        }
      }
      if (written.length === 0) return []; /* 无实际变更不写库、不伪造同步反馈 */
      /* 关键修复：函数式合并写入，绝不整表回写——此前此处用闭包旧快照 setData(next) 整表覆盖，
       * 会把 send() 刚追加的用户消息从状态与已保存库中一并抹掉（AI 回复在后续增量追加所以幸存，
       * 表现为「AI 正常回复、摘要已写入、用户消息消失且刷新不恢复」）；requirements/budget 合并进最新 prev，
       * chatLog 等其余字段原样保留 */
      patchNow({
        requirements: nextReq,
        /* 硬上限=0（免费）也同步；null=无上限不同步。防「0元以内」残留旧上限 */
      ...(hardLimit != null ? { budget: { ...(data.budget ?? { items: [] }), limit: hardLimit } } : {}),
      });
      return written;
    },
    [data, patchNow]
  );

  /** 场景布置上传弹窗确认后：将照片与诉求发送给 AI 伙伴并跳转开启对话 */
  const uploadSceneOnly = useCallback(
    (imageUrl: string, note?: string) => {
      if (!data) return;
      /* 仅更新当前活动场地原图/布置说明：不发送 AI 消息、不展开面板、不创建活动；
       * 旧效果图保留（对应旧原图，由 lastReq.beforeUrl 标记关联，展示层提示），不冒充新原图的对比结果 */
      patchNow({
        scene: {
          ...data.scene,
          beforeUrl: imageUrl,
          isExample: false,
          notes: note?.trim() || data.scene?.notes,
        },
      });
      toast.success('场地照片已更新；旧效果图已保留（对应原场地），需要时可重新生成布置效果图');
    },
    [data, patchNow]
  );

  /** 调整建议卡确认：写入前逐字段校验（格式异常保留原数据并记失败，绝不写入致崩数据）；
   * undoneFields 重试时只处理未完成字段，已应用项不重复执行；
   * 取消布置元素时级联清理相关流程/费用/物料；配色变更同步清理旧配色冲突文案 */
  const applyAdjust = useCallback(
    async (
      card: AdjustCard
    ): Promise<{ ok: boolean; modules: Array<'plan' | 'scene' | 'budget'>; failed?: string[]; undoneFields?: string[] }> => {
      if (!data) return { ok: false, modules: [], failed: ['数据未加载'] };
      const outcome = computeAdjust(data, card);
      if ('result' in outcome) return outcome.result;
      const { nextData, modules, failed, undoneFields } = outcome;
      /* 确认类写入必须等持久化真正完成才算成功：失败/被中断时成果保持原样，卡片可重试（幂等不重复写入） */
      setData(nextData);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      const persisted = await persist(title, nextData);
      if (!persisted) {
        return { ok: false, modules: [], failed: ['保存失败：网络或服务异常，本次变更未写入，成果保持原样，可重试（已写入部分会自动识别不重复执行）'] };
      }
      setFreshTabs((prev) => {
        const add = modules.filter((m) => !prev.includes(m));
        return add.length > 0 ? [...prev, ...add] : prev;
      });
      return {
        ok: failed.length === 0,
        modules,
        failed: failed.length > 0 ? failed : undefined,
        undoneFields,
      };
    },
    [data, persist, title]
  );

  /** 主题/文案草稿确认：此刻才真正写入成果（此前只存在于会话草稿卡），成功状态对应实际保存 */
  const applyDraft = useCallback(
    (msgId: string, draft: NonNullable<ChatMessage['draftCard']>) => {
      if (!data) return;
      if (draft.kind === 'theme' && draft.theme) {
        patch({ theme: draft.theme });
        toast.success('已按草稿更新活动主题');
      } else if (draft.kind === 'copies' && draft.copies) {
        patch({ copies: draft.copies });
        toast.success('已按草稿更新活动文案');
      } else {
        return;
      }
      updateChat(msgId, {
        draftCard: { ...draft, status: 'applied' },
        actionTag: { label: draft.kind === 'theme' ? '已更新到活动主题' : '已更新到活动文案', module: 'plan' },
      });
      setFreshTabs((prev) => (prev.includes('plan') ? prev : [...prev, 'plan']));
    },
    [data, patch, updateChat]
  );
  /** AI 建议的活动主题 → 写回需求摘要（source: 'ai'，待用户采纳确认） */
  const applySuggestedTheme = useCallback(
    (theme: string) => {
      setData((prev) => {
        if (!prev) return prev;
        const next = {
          ...prev,
          requirements: { ...(prev.requirements ?? {}), visualTheme: { value: theme, source: 'ai' as const } },
        };
        scheduleSave(title, next);
        return next;
      });
    },
    [title, scheduleSave]
  );

  /** AI 输出的「建议方向：」行 → 合并进候选方向（按名称去重，不覆盖已选方向） */
  const applySuggestedDirections = useCallback(
    (ds: Direction[]) => {
      setData((prev) => {
        if (!prev) return prev;
        const existing = prev.directions ?? [];
        const existingNames = new Set(existing.map((d) => d.name));
        const merged = [...existing, ...ds.filter((d) => !existingNames.has(d.name))];
        if (merged.length === existing.length) return prev;
        const next = { ...prev, directions: merged };
        scheduleSave(title, next);
        return next;
      });
    },
    [title, scheduleSave]
  );

  /** 用户在对话中发送新场地照片 → 更新 scene.beforeUrl 并作废旧效果图 */
  const applySceneImage = useCallback(
    (url: string) => {
      setData((prev) => {
        if (!prev) return prev;
        const next = {
          ...prev,
          scene: { ...prev.scene, beforeUrl: url, isExample: false },
        };
        scheduleSave(title, next);
        return next;
      });
    },
    [title, scheduleSave]
  );

  return {
    syncConditions,
    uploadSceneOnly,
    applyAdjust,
    applyDraft,
    applySuggestedTheme,
    applySuggestedDirections,
    applySceneImage,
  };
}
