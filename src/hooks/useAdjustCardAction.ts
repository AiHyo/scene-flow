import type { RefObject } from 'react';
import { useRef } from 'react';
import { toast } from 'sonner';
import type { AiAssistantProps } from '@/components/workbench/AiAssistant';
import { nextScheduleNotes } from '@/services/adjustApply';
import type { AdjustCard } from '@/types/types';

/** AI 伙伴调整建议卡的确认 / 暂不 / 再改一下动作（写入由 Workbench 的 onAdjust 完成） */
export function useAdjustCardAction({
  onChatLogUpdate,
  onAdjust,
  textAreaFocusRef,
}: Pick<AiAssistantProps, 'onChatLogUpdate' | 'onAdjust'> & {
  textAreaFocusRef: RefObject<HTMLTextAreaElement | null>;
}) {
  /** 调整卡操作：确认→回调写入并更新消息状态；失败保留卡片并指出未完成项 */
  /* 确认应用会话内锁（不再把「应用中」持久化到消息：刷新截断保存队列曾导致卡在应用中无恢复入口） */
  const adjustInFlightRef = useRef<Set<string>>(new Set());
  const handleAdjust = async (msgId: string, card: AdjustCard, action: 'apply' | 'skip' | 'edit') => {
    if (action === 'edit') {
      onChatLogUpdate(msgId, { adjustCard: { ...card, status: 'editing' } });
      textAreaFocusRef.current?.focus();
      return;
    }
    if (action === 'skip') {
      onChatLogUpdate(msgId, { adjustCard: { ...card, status: 'skipped' } });
      toast.info('好的，本次不调整，已有成果保持不变');
      return;
    }
    /* 幂等保护：已应用且无未完成项、或应用中，均不可再次执行（重复点击不重复应用） */
    if (card.status === 'applied' && !(card.undoneFields && card.undoneFields.length > 0)) {
      toast.info('这条建议已应用过，无需重复确认～');
      return;
    }
    if (adjustInFlightRef.current.has(msgId)) return; /* 双击防重（内存锁，刷新后由幂等识别兜底） */
    /* 建议未包含任何可写字段（如只描述时长未给流程数据）：明确说明并保持待确认，不再无声点击 */
    if (Object.keys(card.plan ?? {}).length === 0) {
      toast.info('这条建议没有可写入的具体变更（缺流程/费用等数据），请继续对话说明要改的具体内容，我重新给出可确认的调整');
      return;
    }
    /* 应用中不再落库（消息保持待确认态）：真正持久化成功才写「已应用」；等待期间由内存锁+toast 防重 */
    adjustInFlightRef.current.add(msgId);
    toast.loading('正在应用调整…', { id: 'adj-apply' });
    let r: Awaited<ReturnType<NonNullable<typeof onAdjust>>> | undefined;
    try {
      r = await onAdjust?.(card, 'apply');
    } catch (e) {
      console.error(e);
      onChatLogUpdate(msgId, { adjustCard: { ...card, status: 'failed', failReason: '应用出现异常' } });
      toast.error('调整应用出现异常，成果保持原样，可在卡片中重试', { id: 'adj-apply' });
      return;
    } finally {
      adjustInFlightRef.current.delete(msgId);
    }
    if (!r) {
      onChatLogUpdate(msgId, { adjustCard: { ...card, status: 'failed', failReason: '调整处理未就绪' } });
      toast.error('调整处理未就绪，请稍后重试', { id: 'adj-apply' });
      return;
    }
    const remain = (r.undoneFields ?? []).length > 0;
    if (r.ok || r.modules.length > 0) {
      /* 全部或部分写入成功：状态固化；未完成项记入 undoneFields（配 failReason 明细），重试只处理这些；
       * 重试基线只校验未完成项（已成功写入的内容跳过校验，不再误判为「等待期间被修改」） */
      onChatLogUpdate(msgId, {
        adjustCard: {
          ...card,
          status: 'applied',
          /* 流程提示换成实际写入时的校验结果（与预览同一计算；重试时与前次合并，本次未处理流程时保留原提示） */
          scheduleNotes: nextScheduleNotes(card, r.notes),
          undoneFields: remain ? r.undoneFields : undefined,
          failReason: remain ? (r.failed ?? []).join('、') : undefined,
        },
        actionTag: { label: remain ? `部分完成：${card.change.slice(0, 12)}` : `已调整：${card.change.slice(0, 14)}`, module: r.modules[0] ?? 'plan' },
      });
      if (!r.ok)
        toast.warning(
          `部分内容未完成：${(r.failed ?? []).join('、') || '写入失败'}。已成功的部分保持不变，可在卡片中重试未完成项（不会重复执行）`,
          { id: 'adj-apply', duration: 6000 }
        );
      else toast.success('调整已写入对应成果', { id: 'adj-apply' });
    } else {
      /* 全部失败（含范围越界/等待期间内容已变）：成果原样未动，卡片标记失败原因，可重试或重新发起 */
      const reason = (r.failed ?? []).join('、') || '写入失败';
      onChatLogUpdate(msgId, { adjustCard: { ...card, status: 'failed', failReason: reason } });
      toast.error(`未能更新：${reason}，成果保持原样`, { id: 'adj-apply' });
    }
  };
  return handleAdjust;
}
