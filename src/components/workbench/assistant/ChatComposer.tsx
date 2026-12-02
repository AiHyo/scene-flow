import { Loader2, Paperclip, Send } from 'lucide-react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useRef, useState } from 'react';
import { PendingImageBar } from '@/components/shared/PendingImageBar';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import type { usePendingImage } from '@/hooks/usePendingImage';
import type { ReplyDetail } from '@/services/ai';
import { DETAIL_INDEX, DETAIL_OPTIONS, QUICK_REPLIES } from '@/services/chatIntent';

/** 底部快捷控制栏（快捷回复 / 任务状态 / 详略滑块）+ 待发送照片 + 输入区 */
export default function ChatComposer({
  streaming,
  taskLocked,
  taskLabel,
  send,
  detail,
  setDetail,
  venue,
  fileRef,
  textAreaFocusRef,
  input,
  setInput,
}: {
  streaming: boolean;
  taskLocked: boolean;
  taskLabel?: string;
  send: (text: string) => Promise<void>;
  detail: ReplyDetail;
  setDetail: Dispatch<SetStateAction<ReplyDetail>>;
  venue: ReturnType<typeof usePendingImage>;
  fileRef: RefObject<HTMLInputElement | null>;
  textAreaFocusRef: RefObject<HTMLTextAreaElement | null>;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
}) {
  /** 详略滑块是否正在滑动（用于动态浮层显示档位，不常驻显示） */
  const [sliding, setSliding] = useState(false);
  const slideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  return (
      <div className="border-t border-border/70 bg-background/60 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_REPLIES.map((q) => (
              <button
                key={q}
                type="button"
                disabled={streaming || taskLocked}
                onClick={() => send(q)}
                className="inline-flex h-7 items-center rounded-full border border-border/75 bg-card px-3 text-xs font-medium text-muted-foreground shadow-2xs transition-all hover:border-primary/50 hover:bg-primary/5 hover:text-primary disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
          {taskLocked && !streaming && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-primary">
              <Loader2 className="h-3 w-3 animate-spin" />
              {taskLabel}
            </span>
          )}
          <div
            className="relative ml-auto inline-flex h-7 items-center gap-2 rounded-full border border-border/75 bg-card px-2.5 shadow-2xs"
            role="group"
            aria-label="回复详略"
          >
            <span className="text-[11px] text-muted-foreground select-none">详略</span>
            <div className="relative flex items-center">
              {sliding && (
                <div className="absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-foreground px-2 py-0.5 text-[10px] font-medium text-background shadow-md animate-in fade-in zoom-in-95">
                  {DETAIL_OPTIONS.find((o) => o.key === detail)?.label}
                </div>
              )}
              <Slider
                value={[DETAIL_INDEX[detail]]}
                min={0}
                max={2}
                step={1}
                onValueChange={(v) => {
                  const idx = v[0];
                  const key = DETAIL_OPTIONS[idx]?.key;
                  if (key) setDetail(key);
                  setSliding(true);
                  if (slideTimerRef.current) clearTimeout(slideTimerRef.current);
                  slideTimerRef.current = setTimeout(() => setSliding(false), 1200);
                }}
                className="w-16"
                aria-label="回复详略滑块"
              />
            </div>
          </div>
        </div>
        {/* 待发送照片：四态预览 */}
        {venue.img && (
          <div className="mb-2">
            <PendingImageBar img={venue.img} onRetry={venue.retry} onRemove={venue.clear} />
          </div>
        )}
        <div className="flex items-end gap-2 rounded-2xl border border-primary/30 bg-card p-2 shadow-xs transition-all focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void venue.pick(f);
            }}
          />
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 shrink-0 rounded-xl text-muted-foreground hover:bg-primary/10 hover:text-primary"
            disabled={streaming || venue.busy}
            onClick={() => fileRef.current?.click()}
            aria-label="附加场地照片"
            title="附加场地照片"
          >
            {venue.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
          </Button>
          <Textarea
            ref={textAreaFocusRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
            placeholder={taskLocked && !streaming ? `${taskLabel ?? 'AI 任务进行中'}，输入会保留为草稿…` : venue.img ? '可搭配一句话说明（也可直接发送照片）' : '说说你的想法、顾虑或调整方向…'}
            className="max-h-28 min-h-9 flex-1 resize-none border-0 bg-transparent px-1 py-1.5 text-sm shadow-none focus-visible:ring-0"
            rows={2}
          />
          <Button
            size="icon"
            className="sf-pill-cobalt h-9 w-9 shrink-0 rounded-full border-0"
            disabled={(!input.trim() && !venue.readyUrl) || streaming || !!venue.img || taskLocked}
            onClick={() => void send(input)}
            title={taskLocked && !streaming ? taskLabel : undefined}
          >
            {streaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      </div>
  );
}
