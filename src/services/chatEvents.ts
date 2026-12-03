import { adjustScheduleNotes } from '@/services/adjustApply';
import { snapshotOrig } from '@/services/adjustPatch';
import type { ChatEvents } from '@/services/ai';
import { stripAdjustBlock } from '@/services/ai';
import { sanitizeReply } from '@/services/chatIntent';
import type { AdjustCard, Direction, ProjectData } from '@/types/types';

/**
 * 一条完整 AI 回复 → 要落库的正文、调整确认卡与候选方向（纯计算，useAssistantChat 负责写入与提示）。
 * 卡片只来自后端流末事件（同一份 sanitizeReply + 解析规则在服务端执行），不再解析正文；
 * 事件缺失（流中断等）就不出卡。
 * - orig：目标原值快照（应用前比对，防止覆盖等待期间的手工编辑）；
 * - scheduleNotes：流程校验提示（缺时长 / 重叠 / 超总时长），与应用时同一计算。
 */
export function replyFromEvents(
  text: string,
  events: ChatEvents | null,
  data: ProjectData
): { sanitized: string; content: string; adjustCard?: AdjustCard; directions: Direction[] } {
  /* 兜底：剥离模型照抄的提示词残句，只压行内空白、保留换行结构 */
  const sanitized = sanitizeReply(text);
  const adjust = events?.adjust ?? null;
  return {
    sanitized,
    content: adjust ? stripAdjustBlock(sanitized) : sanitized,
    ...(adjust
      ? {
          adjustCard: {
            ...adjust,
            status: 'pending' as const,
            orig: snapshotOrig(adjust.plan, data),
            scheduleNotes: adjustScheduleNotes(data, adjust.plan),
          },
        }
      : {}),
    directions: events?.directions ?? [],
  };
}
