import { useCallback, useEffect, useRef } from 'react';
import type { UserProfile } from '@/contexts/AuthContext';
import type { ProjectPersistence } from '@/hooks/useProjectPersistence';
import type { ChatMessage } from '@/types/types';

/** 策划对话记录写入：追加 / 原地补丁 / 定点更新（均基于 prev 函数式更新并立即落库），以及首次进入的欢迎消息 */
export function useChatLog({
  data,
  setData,
  title,
  persist,
  saveTimer,
  profile,
}: Pick<ProjectPersistence, 'data' | 'setData' | 'title' | 'persist' | 'saveTimer'> & {
  profile: UserProfile | null;
}) {
  /* 函数式更新：连续追加消息时基于最新 state，避免闭包快照相互覆盖；消息属关键数据立即落库 */
  const appendChat = useCallback(
    /* patchFor：给既有消息原地打补丁（如响应完成后给写入成果的消息挂标签），不新增消息 */
    (msg: ChatMessage, patchFor?: { id: string; patch: Partial<ChatMessage> }) => {
      setData((prev) => {
        if (!prev) return prev;
        const list = prev.chatLog ?? [];
        if (patchFor) {
          const idx = list.findIndex((m) => m.id === patchFor.id);
          if (idx < 0) return prev;
          const nextList = [...list];
          nextList[idx] = { ...nextList[idx], ...patchFor.patch };
          const next = { ...prev, chatLog: nextList };
          if (saveTimer.current) clearTimeout(saveTimer.current);
          void persist(title, next);
          return next;
        }
        const next = { ...prev, chatLog: [...list, msg] };
        if (saveTimer.current) clearTimeout(saveTimer.current);
        void persist(title, next);
        return next;
      });
    },
    [title, persist]
  );

  /** 基于 prev 的 chatLog 定点更新（会话生成入口专用）：并发链路里闭包 data.chatLog 是旧快照，
   * 直接 patch 会抹掉刚 append 的用户原文；函数式读取 prev 保证一条真实用户请求不丢失、不重复 */
  const patchChat = useCallback(
    (fn: (log: ChatMessage[]) => ChatMessage[]): void => {
      setData((prev) => {
        if (!prev) return prev;
        const nextLog = fn(prev.chatLog ?? []);
        if (nextLog === (prev.chatLog ?? [])) return prev;
        const next = { ...prev, chatLog: nextLog };
        if (saveTimer.current) clearTimeout(saveTimer.current);
        void persist(title, next);
        return next;
      });
    },
    [title, persist]
  );

  /* 首次进入空会话：插入固定欢迎消息（不调模型；插入后 chatLog 非空，刷新/重开不重复） */
  const welcomedRef = useRef(false);
  useEffect(() => {
    if (!data || welcomedRef.current) return;
    welcomedRef.current = true;
    if ((data.chatLog ?? []).length === 0) {
      /* AI 角色「小灵」：固定欢迎消息嵌入角色自报家门与核心能力自我介绍 */
      const nick = profile?.nickname?.trim();
      const hi = nick ? `${nick}，你好呀` : '你好呀';
      appendChat({
        id: `a-welcome-${Date.now()}`,
        role: 'assistant',
        content: `${hi}！我是小灵，可以陪你一起想活动方向、把想法整理成完整方案、排流程管预算、写邀请函文案，也能根据场地照片生成布置效果图～想办什么活动，或者哪里还拿不定主意？细节没想好也没关系，先说说你的想法，我给你一点灵感看看。`,
        ts: Date.now(),
      });
    }
  }, [data, appendChat, profile?.nickname]);

  /* 就地更新一条消息（图像识别结果回写 chatLog 并持久化），同样立即落库 */
  const updateChat = useCallback(
    (id: string, patch: Partial<ChatMessage>) => {
      setData((prev) => {
        if (!prev) return prev;
        const next = {
          ...prev,
          chatLog: (prev.chatLog ?? []).map((m) => (m.id === id ? { ...m, ...patch } : m)),
        };
        if (saveTimer.current) clearTimeout(saveTimer.current);
        void persist(title, next);
        return next;
      });
    },
    [title, persist]
  );

  return { appendChat, patchChat, updateChat };
}
