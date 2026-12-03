import { Check, ChevronDown, Loader2, Sparkles, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import CollapsibleSection from '@/components/workbench/CollapsibleSection';
import type { PlanSectionProps } from '@/components/workbench/plan/sectionProps';
import type { PlanGeneration } from '@/hooks/usePlanGeneration';
import { cn } from '@/lib/utils';

export type DirectionsSectionProps = PlanSectionProps &
  Pick<PlanGeneration, 'genLoading' | 'genDirections' | 'genScheme'> & {
    taskLocked?: boolean;
  };

/** 候选方向：生成 / 更新方向、选中方向、生成完整方案入口 */
export default function DirectionsSection({ data, patch, secOpen, toggleSec, fresh, taskLocked, genLoading, genDirections, genScheme }: DirectionsSectionProps) {
  /* 候选方向详情展开（按需，默认紧凑：名称+一句话特点+选中态） */
  const [dirDetailIds, setDirDetailIds] = useState<string[]>([]);
  const directions = data.directions ?? [];
  return (
    <CollapsibleSection
      sectionKey="directions"
      title="候选方向"
      summary={`${directions.length} 个候选方向`}
      open={secOpen('directions')}
      onToggle={(v) => toggleSec('directions', v)}
      fresh={fresh}
      className=""
      bodyClassName="p-4 pt-0 md:p-5 md:pt-0"
    >
      <div className="mb-4 flex flex-col gap-2.5">
        <p className="text-xs leading-relaxed text-muted-foreground">
          方向是活动的策划路线（如桌游派对 / 户外野餐），会决定流程、物料与预算的走向。
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="rounded-full" disabled={genLoading !== null || taskLocked} onClick={genDirections}>
            {genLoading === 'directions' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 text-primary" />}
            {directions.length > 0 ? '更新方向' : '生成方向'}
          </Button>
          {directions.length > 0 && (
            <Button
              size="sm"
              className="sf-pill-cobalt rounded-full border-0 px-4"
              disabled={!data.selectedDirectionId || genLoading !== null || taskLocked}
              onClick={() => genScheme()}
              title={data.selectedDirectionId ? undefined : '先在下方选择一个方向'}
            >
              {genLoading === 'scheme' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              生成完整方案
            </Button>
          )}
          {directions.length > 0 && !data.selectedDirectionId && (
            <span className="text-[11px] text-muted-foreground">请先点选一个候选方向</span>
          )}
        </div>
      </div>
      {directions.length === 0 ? (
        <EmptyHint text="还没有候选方向。条件不全也可以开始——直接在左侧和 AI 聊出想法，或让它生成 2-3 个建议供你挑选；已有完整方案时无需重选方向。" />
      ) : (
        <>
          {/* 窄成果栏单列、宽视图三列：@container 按面板自身宽度切换（不缩字号不挤碎） */}
          <div className="grid gap-3 @2xl:grid-cols-3 @md:grid-cols-2">
            {directions.map((d, idx) => {
              const selected = data.selectedDirectionId === d.id;
              const open = dirDetailIds.includes(d.id);
              const vibeTone =
                idx % 3 === 0
                  ? 'bg-amber-50 text-amber-800 border-amber-200/70'
                  : idx % 3 === 1
                  ? 'bg-rose-50 text-rose-700 border-rose-200/70'
                  : 'bg-violet-50 text-violet-700 border-violet-200/70';
              return (
                <div
                  key={d.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => patch({ selectedDirectionId: d.id })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      patch({ selectedDirectionId: d.id });
                    }
                  }}
                  className={cn(
                    'flex cursor-pointer flex-col gap-2 rounded-2xl border p-4 text-left transition-all duration-200',
                    selected
                      ? 'border-2 border-primary bg-[#F4F5FF] shadow-md dark:bg-primary/10'
                      : 'border-border/80 bg-card hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm'
                  )}
                >
                  <span className="flex w-full items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-[15px] font-bold tracking-tight text-foreground">{d.name}</span>
                    {selected && (
                      <span className="sf-pill-cobalt inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                        <Check className="h-3 w-3" />
                        已选定
                      </span>
                    )}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={cn('inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium', vibeTone)}>
                      {d.style}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDirDetailIds((prev) => (prev.includes(d.id) ? prev.filter((x) => x !== d.id) : [...prev, d.id]));
                    }}
                    className="mt-0.5 inline-flex w-fit items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-primary"
                  >
                    <ChevronDown className={cn('h-3 w-3 transition-transform', open && 'rotate-180')} />
                    详情{d.difficulty || d.budgetLevel ? `（${[d.difficulty ? `准备 ${d.difficulty}` : '', d.budgetLevel ? `预算 ${d.budgetLevel}` : ''].filter(Boolean).join(' · ')}）` : ''}
                  </button>
                  {open && (
                    <div className="mt-1 flex flex-col gap-2 border-t pt-2">
                      {d.highlights.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {d.highlights.map((h) => (
                            <span key={h} className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">{h}</span>
                          ))}
                        </div>
                      )}
                      <span className="text-xs leading-relaxed text-muted-foreground">{d.note}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {genLoading === 'scheme' && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs leading-relaxed text-primary">
              <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" />
              <span>
                正在生成完整方案，约需 1–2 分钟，请勿关闭页面。完成后主题、流程、预算、物料、任务与文案会更新到对应模块，并可在右侧对话中继续讨论调整。
              </span>
            </div>
          )}
        </>
      )}
    </CollapsibleSection>
  );
}

function EmptyHint({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
      <Sparkles className="h-4 w-4 shrink-0 text-primary" />
      {text}
    </div>
  );
}
