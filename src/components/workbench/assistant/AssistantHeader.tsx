import { toast } from 'sonner';
import { AiAvatar } from '@/components/auth/Avatars';
import type { AiAssistantProps } from '@/components/workbench/AiAssistant';
import { Button } from '@/components/ui/button';

/** 对话面板标题栏：伙伴身份 + 「去生成布置效果」跳转入口 */
export default function AssistantHeader({
  data,
  taskLocked,
  streaming,
  taskLabel,
  onOpenSceneGenerate,
}: {
  data: AiAssistantProps['data'];
  taskLocked: boolean;
  streaming: boolean;
  taskLabel?: string;
  onOpenSceneGenerate?: () => void;
}) {
  return (
      <div className="flex items-center gap-2.5 border-b border-border/70 bg-card/90 px-4 py-3.5">
        <div className="relative shrink-0">
          <AiAvatar className="h-9 w-9" />
          <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-emerald-400" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-bold tracking-tight text-foreground">小灵 · AI 策划伙伴</h2>
          <p className="text-[11px] text-muted-foreground">随时聊想法、调预算、看实景效果</p>
        </div>
        {/* 去右侧场景布置页签生成（本按钮只做跳转，不直接出图，文案明确「去」避免误会）；
            与所有生成入口共用同一活动忙碌状态：任一 AI 任务进行中外观置灰、aria 禁用、事件不触发 */}
        <Button
          variant="outline"
          size="sm"
          className="ml-auto h-8 gap-1.5 rounded-full border-border/80 bg-background/80 px-3.5 text-xs font-medium shadow-2xs hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
          disabled={taskLocked || streaming}
          aria-disabled={taskLocked || streaming}
          title={taskLocked || streaming ? `${taskLabel ?? 'AI 任务'}进行中，完成后可去生成布置效果` : '跳转到右侧「场景布置」页签生成效果图'}
          onClick={() => {
            if (taskLocked || streaming) {
              toast.info(`${taskLabel ?? 'AI 任务'}进行中，请稍后再去生成布置效果`);
              return;
            }
            /* 无底图时明确提示上传场地照片，而不是静默无响应（服务层已强制要求参考图） */
            if (!data.scene?.beforeUrl) {
              toast.info('请先在右侧「场景布置」上传或选择一张场地照片作为底图，再生成布置效果');
              return;
            }
            onOpenSceneGenerate?.();
          }}
        >去生成布置效果</Button>
  </div>
  );
}
