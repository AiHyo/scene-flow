import { ClipboardCopy, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import CollapsibleSection from '@/components/workbench/CollapsibleSection';
import Field from '@/components/workbench/plan/Field';
import type { PlanSectionProps } from '@/components/workbench/plan/sectionProps';
import type { PlanGeneration } from '@/hooks/usePlanGeneration';

export type CopiesSectionProps = PlanSectionProps &
  Pick<PlanGeneration, 'genLoading' | 'tryGenCopies' | 'hasCopies' | 'setConfirmState'> & {
    taskLocked?: boolean;
  };

/** 活动文案：邀请函 / 主持词 / 现场指引的编辑、复制与（重新）生成 */
export default function CopiesSection({ data, patch, secOpen, toggleSec, fresh, taskLocked, genLoading, tryGenCopies, hasCopies, setConfirmState }: CopiesSectionProps) {
  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label}已复制到剪贴板`);
    } catch {
      toast.error('复制失败，请手动选择复制');
    }
  };

  return (
    <CollapsibleSection
      sectionKey="copies"
      title="活动文案"
      summary={data.copies?.invite ? '已生成文案' : '未生成文案'}
      open={secOpen('copies')}
      onToggle={(v) => toggleSec('copies', v)}
      fresh={fresh}
      className=""
      bodyClassName="p-4 pt-0 md:p-5 md:pt-0"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">

        <Button variant="outline" size="sm" disabled={genLoading !== null || taskLocked} onClick={tryGenCopies}>
          {genLoading === 'copies' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {hasCopies ? '重新生成文案' : '生成文案'}
        </Button>
      </div>
      {(data.copies?.invite?.trim() || data.copies?.hosting?.trim() || (data.copies?.onsite ?? []).some((l) => l.trim())) ? (
        <div className="flex flex-col gap-4">
        <Field label="邀请函">
          <div className="flex gap-2">
            <Textarea value={data.copies?.invite ?? ''} onChange={(e) => patch({ copies: { ...data.copies, invite: e.target.value } })} rows={5} placeholder="邀请函全文" className="flex-1" />
            <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => copyText(data.copies?.invite ?? '', '邀请函')} aria-label="复制邀请函">
              <ClipboardCopy className="h-4 w-4" />
            </Button>
          </div>
        </Field>
        <Field label="主持词">
          <div className="flex gap-2">
            <Textarea value={data.copies?.hosting ?? ''} onChange={(e) => patch({ copies: { ...data.copies, hosting: e.target.value } })} rows={4} placeholder="主持开场词" className="flex-1" />
            <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => copyText(data.copies?.hosting ?? '', '主持词')} aria-label="复制主持词">
              <ClipboardCopy className="h-4 w-4" />
            </Button>
          </div>
        </Field>
        <Field label="现场指引">
          <div className="flex flex-col gap-2">
            {(data.copies?.onsite ?? []).map((line, i) => (
              <div key={i} className="flex gap-2">
                <Input
                  value={line}
                  onChange={(e) => {
                    const next = [...(data.copies?.onsite ?? [])];
                    next[i] = e.target.value;
                    patch({ copies: { ...data.copies, onsite: next } });
                  }}
                  placeholder={`现场指引 ${i + 1}`}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 shrink-0 text-destructive hover:text-destructive"
                  onClick={() => {
                    setConfirmState({
                      open: true,
                      title: '确认删除现场指引？',
                      description: '确定要删除此条现场指引文案吗？',
                      confirmText: '确认删除',
                      destructive: true,
                      onConfirm: () =>
                        patch({
                          copies: {
                            ...data.copies,
                            onsite: (data.copies?.onsite ?? []).filter((_, j) => j !== i),
                          },
                        }),
                    });
                  }}
                  aria-label="删除指引"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button variant="outline" size="sm" className="self-start" onClick={() => patch({ copies: { ...data.copies, onsite: [...(data.copies?.onsite ?? []), ''] } })}>
              <Plus className="h-4 w-4" />
              添加指引
            </Button>
          </div>
        </Field>
        </div>
      ) : (
        <p className="rounded-xl border border-dashed p-4 text-sm leading-relaxed text-muted-foreground">
          还没有生成文案。先和右侧 AI 聊定方向与要点，再点「生成文案」按需产出——未生成前不铺开空框。
        </p>
      )}
    </CollapsibleSection>
  );
}
