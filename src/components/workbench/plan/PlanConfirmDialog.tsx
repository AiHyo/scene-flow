import ConfirmDialog from '@/components/shared/ConfirmDialog';
import type { PlanGeneration } from '@/hooks/usePlanGeneration';

export type PlanConfirmDialogProps = Pick<PlanGeneration, 'confirmState' | 'setConfirmState' | 'confirmRef'>;

/** 真实 UI 警示确认弹窗（替代原生 window.confirm） */
export default function PlanConfirmDialog({ confirmState, setConfirmState, confirmRef }: PlanConfirmDialogProps) {
  return (
    <ConfirmDialog
      open={confirmState.open}
      onOpenChange={(open) => {
        /* 假取消根因：确认路径也会走 onOpenChange(false)。用确认标志区分——
         * 只有「非确认关闭」（点取消/遮罩/ESC）才算真实取消，触发取消回调 */
        if (!open && !confirmRef.current) confirmState.onCancel?.();
        confirmRef.current = false;
        setConfirmState((s) => ({ ...s, open }));
      }}
      title={confirmState.title}
      description={confirmState.description}
      confirmText={confirmState.confirmText}
      destructive={confirmState.destructive}
      onConfirm={() => {
        confirmRef.current = true;
        confirmState.onConfirm();
      }}
    />
  );
}
