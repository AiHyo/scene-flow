import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import CollapsibleSection from '@/components/workbench/CollapsibleSection';
import type { PlanSectionProps } from '@/components/workbench/plan/sectionProps';
import type { PlanGeneration } from '@/hooks/usePlanGeneration';
import { genId } from '@/services/api';
import type { ScheduleItem } from '@/types/types';

export type ScheduleSectionProps = PlanSectionProps & Pick<PlanGeneration, 'setConfirmState'>;

/** 活动流程时间轴：环节增删改与上下移动（还没有流程时不渲染） */
export default function ScheduleSection({ data, patch, secOpen, toggleSec, fresh, setConfirmState }: ScheduleSectionProps) {
  const schedule = data.schedule ?? [];

  /* ---------- 流程编辑 ---------- */
  const updateSchedule = (id: string, p: Partial<ScheduleItem>) => {
    patch({ schedule: schedule.map((s) => (s.id === id ? { ...s, ...p } : s)) });
  };
  const removeSchedule = (id: string) => {
    const target = schedule.find((s) => s.id === id);
    setConfirmState({
      open: true,
      title: '确认删除流程环节？',
      description: `确定要删除流程环节「${target?.name || '未命名'}」吗？删除后该环节不可恢复。`,
      confirmText: '确认删除',
      destructive: true,
      onConfirm: () => patch({ schedule: schedule.filter((s) => s.id !== id) }),
    });
  };
  const moveSchedule = (idx: number, dir: -1 | 1) => {
    const next = [...schedule];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    patch({ schedule: next });
  };
  const addSchedule = () => {
    patch({
      schedule: [
        ...schedule,
        { id: genId(), name: '新环节', time: '', duration: '', note: '' },
      ],
    });
  };

  if (schedule.length === 0) return null;
  return (
    <CollapsibleSection
      sectionKey="schedule"
      title="活动流程"
      summary={`${schedule.length} 个环节`}
      open={secOpen('schedule')}
      onToggle={(v) => toggleSec('schedule', v)}
      fresh={fresh}
      className="overflow-hidden"
      bodyClassName="p-4 pt-0 md:p-5 md:pt-0"
    >
      <div className="mb-4 flex items-center justify-between">

        <Button variant="outline" size="sm" onClick={addSchedule}>
          <Plus className="h-4 w-4" />
          添加环节
        </Button>
      </div>
      <ol className="flex flex-col gap-2">
        {schedule.map((s, i) => (
          <li key={s.id} className="flex flex-col gap-2 rounded-xl border bg-background p-3">
            {/* 按容器实际宽度弹性换行（窄成果栏下自动折行，不再按视口断点横排撑破） */}
            <div className="flex flex-wrap items-center gap-2">
              <Input value={s.time} onChange={(e) => updateSchedule(s.id, { time: e.target.value })} className="w-20 shrink-0 text-center text-xs" placeholder="时间" />
              <Input value={s.name} onChange={(e) => updateSchedule(s.id, { name: e.target.value })} className="min-w-[7.5rem] flex-1 text-sm font-medium" placeholder="环节名" />
              <Input value={s.duration} onChange={(e) => updateSchedule(s.id, { duration: e.target.value })} className="w-24 shrink-0 text-center text-xs" placeholder="时长" />
            </div>
            <div className="flex items-center justify-between gap-1">
              <Input value={s.note} onChange={(e) => updateSchedule(s.id, { note: e.target.value })} className="min-w-0 flex-1 text-sm text-muted-foreground" placeholder="组织要点" />
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => moveSchedule(i, -1)} disabled={i === 0} aria-label="上移">
                <ArrowUp className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => moveSchedule(i, 1)} disabled={i === schedule.length - 1} aria-label="下移">
                <ArrowDown className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => removeSchedule(s.id)} aria-label="删除环节">
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </li>
        ))}
      </ol>
    </CollapsibleSection>
  );
}
