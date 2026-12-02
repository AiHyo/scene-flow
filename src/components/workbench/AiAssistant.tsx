import { useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import AssistantHeader from '@/components/workbench/assistant/AssistantHeader';
import ChatComposer from '@/components/workbench/assistant/ChatComposer';
import ChatMessageList from '@/components/workbench/assistant/ChatMessageList';
import { useAdjustCardAction } from '@/hooks/useAdjustCardAction';
import { useAssistantChat } from '@/hooks/useAssistantChat';
import type { AdjustCard, ChatMessage, Direction, ProjectData } from '@/types/types';

export interface AiAssistantProps {
  data: ProjectData;
  /** 当前成果页签：站内引用跳转携带来源模块，返回时回原模块（不写死 plan） */
  activeTab: 'plan' | 'scene' | 'budget';
  /** 发送后回调（更新 chatLog 等） */
  onChatLogAppend: (msg: ChatMessage, patchFor?: { id: string; patch: Partial<ChatMessage> }) => void;
  /** 主题/文案待确认草稿的确认动作（此刻才真正写入成果；取消在组件回调内标记状态） */
  onDraftApply?: (msgId: string, draft: NonNullable<ChatMessage['draftCard']>) => void;
  /** 就地更新一条消息（图像识别结果回写并持久化） */
  onChatLogUpdate: (id: string, patch: Partial<ChatMessage>) => void;
  /** AI 建议了活动主题词时回调，写回需求摘要（source: 'ai'，待确认） */
  onSuggestedTheme?: (theme: string) => void;
  /** 成果更新标签「查看」入口：切到对应成果页签（Workbench 受控 modTab） */
  onViewModule?: (module: 'plan' | 'scene' | 'budget') => void;
  /** 调整建议卡回调：apply 写入成果 / skip 保持不变 / edit 待补充；返回成功与更新位置 */
  onAdjust?: (
    card: AdjustCard,
    action: 'apply' | 'skip' | 'edit'
  ) => Promise<{ ok: boolean; modules: Array<'plan' | 'scene' | 'budget'>; failed?: string[]; undoneFields?: string[] }>;
  /** 对话中明确请求生成完整方案：返回 true 表示已由方案模块接手（同一生成流程与忙碌锁） */
  onSchemeGen?: (text: string) => boolean;
  /** 对话中明确请求单独生成文案（不重写方案其余部分）：复用文案按钮同一流程 */
  onCopiesGen?: (text: string) => boolean;
  /** 对话明确「只改主题」→ 主题草稿确认链路（与主题按钮同一流程） */
  onThemeGen?: (text: string) => boolean;
  /** AI 输出「建议方向：」结构化行时回调，合并进候选方向区 */
  onSuggestedDirections?: (ds: Direction[]) => void;
  /** 用户随消息发送场地照片时回调（更新 scene.beforeUrl 并清空旧效果图） */
  onSceneImage?: (url: string) => void;
  /** 条件同步：用户消息中明确给出的条件（人数/预算/其他需求约束）写回需求摘要；返回实际写入的字段（无变更返回空） */
  onConditionSync?: (facts: {
    fields: string[];
    headcount: string | null;
    budgetLimit: number | null;
    budgetKind?: 'hard' | 'reference' | null;
    otherNeeds: string | null;
    region?: string | null;
    date?: string | null;
    duration?: string | null;
  }) => string[] | void;
  /** 打开需求摘要抽屉（同步标签「查看」入口） */
  onOpenRequirements?: () => void;
  /** 在对话中发起「生成布置效果」（可编辑要求预览，用户确认才真正生图） */
  onOpenSceneGenerate?: () => void;
  /** AI 伙伴直接调用同源布置生图服务 */
  onTriggerSceneGen?: (opts?: {
    density?: 'simple' | 'medium' | 'rich';
    tags?: string[];
    extra?: string;
  }) => Promise<{ ok: boolean; message?: string; needsBefore?: boolean; busy?: boolean }>;
  /** 全局任务锁：任一 AI 任务（含生图）进行中为 true，禁用发送与全部生成入口 */
  taskLocked?: boolean;
  /** 当前任务说明（锁激活时展示，如「AI 正在思考…」/「布置效果图生成中…」） */
  taskLabel?: string;
  /** 文本任务开始/结束回调（Workbench 全局登记，驱动所有入口互斥） */
  onTaskBegin?: (label: string) => void;
  onTaskEnd?: () => void;
  /** 仅项目新建进入时允许首条消息自动回应；刷新/重开不自动生成（防回复丢失后重复扣调用），走未完成横幅手动继续 */
  autoRespondEnabled?: boolean;
  /** 用户昵称（来自当前登录/访客资料；空则不称呼） */
  nickname?: string | null;
}

export default function AiAssistant({
  data,
  activeTab,
  onChatLogAppend,
  onDraftApply,
  onChatLogUpdate,
  onAdjust,
  onSuggestedTheme,
  onSuggestedDirections,
  onSceneImage,
  onConditionSync,
  onOpenRequirements,
  onOpenSceneGenerate,
  onViewModule,
  onTriggerSceneGen,
  onSchemeGen,
  onCopiesGen,
  onThemeGen,
  taskLocked = false,
  taskLabel,
  onTaskBegin,
  onTaskEnd,
  autoRespondEnabled = true,
  nickname,
}: AiAssistantProps) {
  const textAreaFocusRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /** 对话内效果图大图弹窗 */
  const [bigPreview, setBigPreview] = useState<string | null>(null);
  const {
    input,
    setInput,
    streaming,
    streamText,
    error,
    visionWorking,
    resourceHint,
    detail,
    setDetail,
    syncedFields,
    dismissedInterruptRef,
    venue,
    chatLog,
    scrollRef,
    showJumpDown,
    onScroll,
    jumpToLatest,
    retryLast,
    send,
  } = useAssistantChat({
    data,
    onChatLogAppend,
    onChatLogUpdate,
    onSuggestedTheme,
    onSuggestedDirections,
    onSceneImage,
    onConditionSync,
    onTriggerSceneGen,
    onSchemeGen,
    onCopiesGen,
    onThemeGen,
    taskLocked,
    taskLabel,
    onTaskBegin,
    onTaskEnd,
    autoRespondEnabled,
    nickname,
  });
  const handleAdjust = useAdjustCardAction({ onChatLogUpdate, onAdjust, textAreaFocusRef });

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* 标题 */}
      <AssistantHeader
        data={data}
        taskLocked={taskLocked}
        streaming={streaming}
        taskLabel={taskLabel}
        onOpenSceneGenerate={onOpenSceneGenerate}
      />
      {/* 消息列表 */}
      <ChatMessageList
        scrollRef={scrollRef}
        onScroll={onScroll}
        showJumpDown={showJumpDown}
        jumpToLatest={jumpToLatest}
        visionWorking={visionWorking}
        streamText={streamText}
        error={error}
        retryLast={retryLast}
        dismissedInterruptRef={dismissedInterruptRef}
        resourceHint={resourceHint}
        send={send}
        fileRef={fileRef}
        chatLog={chatLog}
        data={data}
        activeTab={activeTab}
        streaming={streaming}
        taskLocked={taskLocked}
        syncedFields={syncedFields}
        handleAdjust={handleAdjust}
        onDraftApply={onDraftApply}
        onChatLogUpdate={onChatLogUpdate}
        onThemeGen={onThemeGen}
        onCopiesGen={onCopiesGen}
        onSchemeGen={onSchemeGen}
        onViewModule={onViewModule}
        onOpenRequirements={onOpenRequirements}
        setBigPreview={setBigPreview}
      />
      {/* 底部快捷控制栏 + 现代聚焦输入区 */}
      <ChatComposer
        streaming={streaming}
        taskLocked={taskLocked}
        taskLabel={taskLabel}
        send={send}
        detail={detail}
        setDetail={setDetail}
        venue={venue}
        fileRef={fileRef}
        textAreaFocusRef={textAreaFocusRef}
        input={input}
        setInput={setInput}
      />
      {/* 大图查看弹窗 */}
      <Dialog open={bigPreview !== null} onOpenChange={(open) => !open && setBigPreview(null)}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-4xl p-2 md:p-4">
          <DialogHeader>
            <DialogTitle className="text-left">场地布置效果图</DialogTitle>
            <DialogDescription className="text-left">
              严格保留原场地门窗透视与空间结构，渲染可移动软装物料
            </DialogDescription>
          </DialogHeader>
          {bigPreview && (
            <div className="overflow-hidden rounded-xl border">
              <img src={bigPreview} alt="效果图大图" className="w-full object-contain max-h-[75vh]" />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
