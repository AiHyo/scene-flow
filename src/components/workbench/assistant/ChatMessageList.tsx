import { AlertCircle, ArrowDown, ImagePlus, Loader2, RotateCcw, ShoppingBag, Sparkles } from 'lucide-react';
import type { RefObject } from 'react';
import { useState } from 'react';
import { AiAvatar } from '@/components/auth/Avatars';
import MarkdownText from '@/components/workbench/MarkdownText';
import { MaterialCard } from '@/components/workbench/ResourceCards';
import ChatMessageItem, { type ChatMessageContext } from '@/components/workbench/assistant/ChatMessageItem';
import { ASSETS } from '@/data/assets';
import type { MaterialResource } from '@/data/resources';
import { stripProtocolLines } from '@/services/chatIntent';

/** 消息列表滚动区：欢迎态、消息、流式气泡、生图进度、中断恢复、失败重试、资源参考与开场卡片 */
export default function ChatMessageList({
  scrollRef,
  onScroll,
  showJumpDown,
  jumpToLatest,
  visionWorking,
  streamText,
  error,
  retryLast,
  dismissedInterruptRef,
  resourceHint,
  send,
  fileRef,
  ...itemProps
}: ChatMessageContext & {
  scrollRef: RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  showJumpDown: boolean;
  jumpToLatest: () => void;
  visionWorking: boolean;
  streamText: string;
  error: { short: string; detail?: string } | null;
  retryLast: () => void;
  dismissedInterruptRef: RefObject<string | null>;
  resourceHint: MaterialResource[] | null;
  send: (text: string) => Promise<void>;
  fileRef: RefObject<HTMLInputElement | null>;
}) {
  const { chatLog, streaming, data, taskLocked } = itemProps;
  /** 欢迎形象加载失败时回退圆形头像 */
  const [welcomeFailed, setWelcomeFailed] = useState(false);
  return (
      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {/* 用户上滚后：新内容不抢滚动，出现「回到底部」入口 */}
        {showJumpDown && (
          <button
            type="button"
            onClick={jumpToLatest}
            className="sticky top-0 z-10 mx-auto mb-2 flex items-center gap-1.5 rounded-full border bg-background px-3 py-1 text-xs font-medium text-primary shadow-sm"
          >
            <ArrowDown className="h-3 w-3" />
            有新回复，回到最新
          </button>
        )}
        {chatLog.length === 0 && !streaming && (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            {welcomeFailed ? (
              <AiAvatar className="h-20 w-20" />
        ) : (
          <img
            src={ASSETS.aiCat.full}
            alt="AI 策划伙伴"
            className="h-24 w-auto"
            onError={() => setWelcomeFailed(true)}
      />
)}
<p className="text-sm font-medium">你好，我是你的策划伙伴</p>
<p className="max-w-56 text-xs leading-relaxed text-muted-foreground">
  随时聊你的想法或顾虑——「还没想好」也没关系，我们一步步来。
</p>
</div>
)}
<div className="flex flex-col gap-3">
  {chatLog.map((m) => (
    <ChatMessageItem key={m.id} m={m} {...itemProps} />
))}
{streaming && (
  <div className="flex items-end gap-2.5 self-start">
    <AiAvatar className="h-8 w-8 shrink-0" />
    <div className="max-w-[82%] rounded-2xl rounded-bl-md border border-primary/15 bg-[#F5F4FF] px-4 py-3 text-sm leading-relaxed shadow-2xs dark:bg-muted">
      {visionWorking ? (
        <span className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          正在查看你的照片…
        </span>
      ) : streamText ? (
        <MarkdownText text={stripProtocolLines(streamText)} />
      ) : (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      )}
      {!visionWorking && (
        <span className="ml-0.5 inline-block h-4 w-0.5 animate-pulse bg-primary align-middle" />
      )}
    </div>
  </div>
)}

{/* 同步展示当前进行中的场地布置生图任务卡片（与面板完全同源，切页不丢失） */}
{data.scene?.genTask?.status === 'querying' && (
  <div className="flex max-w-[90%] items-start gap-3 self-start rounded-2xl border border-primary/40 bg-primary/5 p-3.5 shadow-2xs">
    <AiAvatar className="h-7 w-7 shrink-0" />
    <div className="flex-1 min-w-0">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-primary">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          场地布置效果图生成中…
        </span>
        <span className="text-[11px] text-muted-foreground">约需 1–2 分钟</span>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        正在严格锁定场地建筑结构与透视机位，将当前主题与可移动装饰进行真实渲染，请稍候…
      </p>
    </div>
  </div>
)}

{/* 中断恢复：末条用户消息从未获得回复（页面关闭/网络中断），明确提示未完成并提供手动继续；不自动重发 */}
{(() => {
  const lastMsg = chatLog[chatLog.length - 1];
  const interrupted =
    !streaming &&
    !error &&
    !visionWorking &&
    !taskLocked && /* 生图/方案等任务进行中属正常等待，不误报「回复未完成」 */
    chatLog.length >= 1 &&
    lastMsg?.role === 'user' &&
    dismissedInterruptRef.current !== lastMsg.id;
if (!interrupted) return null;
return (
  <div className="flex max-w-[92%] flex-col gap-2 self-start rounded-2xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-400">
    <div className="flex items-center gap-2">
      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 flex-1 leading-relaxed">
        这条消息的回复未完成（页面可能中途关闭）。消息已保留，不算已完成的历史。
  </span>
</div>
<div className="flex gap-2 pl-6">
  <button
    type="button"
    onClick={retryLast}
    className="inline-flex items-center gap-1 rounded-full border border-amber-600/50 px-2.5 py-1 font-medium transition-colors hover:bg-amber-500/20"
>
  <RotateCcw className="h-3 w-3" />
  继续生成回复
</button>
<button
  type="button"
  onClick={() => {
    if (lastMsg) dismissedInterruptRef.current = lastMsg.id;
}}
className="rounded-full px-2.5 py-1 text-muted-foreground transition-colors hover:text-foreground"
>
  知道了
</button>
</div>
</div>
);
})()}
{/* 失败提示 + 重试：简短信息在前，技术细节折叠；发送内容已保留在消息流中 */}
{error && !streaming && (
  <div className="flex max-w-[92%] flex-col gap-2 self-start rounded-2xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
    <div className="flex items-center gap-2">
      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 flex-1 leading-relaxed">{error.short}</span>
      <button
        type="button"
        onClick={retryLast}
        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-destructive/40 px-2.5 py-1 font-medium transition-colors hover:bg-destructive/15"
  >
    <RotateCcw className="h-3 w-3" />
    重试
</button>
</div>
{error.detail && (
  <details className="text-[11px] text-destructive/80">
    <summary className="cursor-pointer select-none">技术详情</summary>
    <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-background/60 p-2 font-mono">{error.detail}</pre>
</details>
)}
</div>
)}
{/* 资源参考（仅用户主动询问购买/场地时出现） */}
{resourceHint && resourceHint.length > 0 && !streaming && (
  <div className="flex max-w-[92%] flex-col gap-2 self-start rounded-2xl border bg-card p-3">
    <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
      <ShoppingBag className="h-3.5 w-3.5 text-primary" />
      相关物料与购买渠道
</p>
{resourceHint.map((r) => (
  <MaterialCard key={r.id} r={r} compact />
))}
<p className="text-[11px] text-muted-foreground">完整清单与更多渠道见「预算与准备」页签</p>
</div>
)}
{/* 新建/未发首条用户消息时：展示 3 张结构化开场灵感卡片，彻底消除大块空白并降低首轮提问门槛 */}
{!streaming && !taskLocked && !chatLog.some((m) => m.role === 'user') && (
  <div className="mt-2 flex flex-col gap-2 pl-10">
    <p className="text-[11px] font-medium text-muted-foreground">点一下直接开聊，或直接输入你的想法：</p>
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => void send('帮我挑几个不尴尬、大家愿意参与的破冰和互动环节')}
        className="group flex items-center gap-3 rounded-xl border border-border/75 bg-card px-3.5 py-2.5 text-left text-sm font-medium text-foreground shadow-2xs transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:bg-[#F8F8FF] hover:shadow-sm"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
          <Sparkles className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 flex-1 truncate">挑选不尴尬的活动破冰与互动环节</span>
      </button>
      <button
        type="button"
        onClick={() => void send('结合目前的人数和预算，帮我建议最出彩的预算分配思路')}
        className="group flex items-center gap-3 rounded-xl border border-border/75 bg-card px-3.5 py-2.5 text-left text-sm font-medium text-foreground shadow-2xs transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:bg-[#F8F8FF] hover:shadow-sm"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
          <ShoppingBag className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 flex-1 truncate">按当前人数和预算，怎么分配最出彩</span>
      </button>
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        className="group flex items-center gap-3 rounded-xl border border-border/75 bg-card px-3.5 py-2.5 text-left text-sm font-medium text-foreground shadow-2xs transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:bg-[#F8F8FF] hover:shadow-sm"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-primary">
          <ImagePlus className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 flex-1 truncate">上传场地照片，先看看布置效果图</span>
      </button>
    </div>
  </div>
)}
</div>
</div>
  );
}
