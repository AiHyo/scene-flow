import { Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import CollapsibleSection from '@/components/workbench/CollapsibleSection';
import type { PlanSectionProps } from '@/components/workbench/plan/sectionProps';
import type { PlanGeneration } from '@/hooks/usePlanGeneration';

export type ThemeSectionProps = PlanSectionProps &
  Pick<PlanGeneration, 'genLoading' | 'tryGenTheme' | 'setConfirmState'> & {
    taskLocked?: boolean;
  };

/** 活动主题：名称 / 口号 / 亮点编辑与重新生成（还没有主题时不渲染） */
export default function ThemeSection({ data, patch, secOpen, toggleSec, fresh, taskLocked, genLoading, tryGenTheme, setConfirmState }: ThemeSectionProps) {
  if (!data.theme) return null;
  return (
    <CollapsibleSection
      sectionKey="theme"
      title="活动主题"
      summary={data.theme?.name ?? '已定主题'}
      open={secOpen('theme')}
      onToggle={(v) => toggleSec('theme', v)}
      fresh={fresh}
      className="overflow-hidden"
      bodyClassName="p-4 pt-0 md:p-5 md:pt-0"
    >
      <div className="mb-3 flex items-center justify-between">

        <Button variant="ghost" size="sm" disabled={genLoading !== null || taskLocked} onClick={tryGenTheme}>
          {genLoading === 'theme' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          重新生成
        </Button>
      </div>
      <Input
        value={data.theme.name ?? ''}
        onChange={(e) => patch({ theme: { ...data.theme, name: e.target.value } })}
        className="mb-2 border-0 gradient-text px-0 text-xl font-bold shadow-none focus-visible:ring-0"
        placeholder="主题名"
      />
      <Input
        value={data.theme.slogan ?? ''}
        onChange={(e) => patch({ theme: { ...data.theme, slogan: e.target.value } })}
        className="mb-3 border-0 px-0 text-sm text-muted-foreground shadow-none focus-visible:ring-0"
        placeholder="主题口号"
      />
      <div className="flex flex-wrap items-center gap-1.5">
        {(data.theme.highlights ?? []).map((h, i) => (
          <span key={i} className="group inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs text-primary">
            <input
              value={h}
              onChange={(e) => {
                const next = [...(data.theme?.highlights ?? [])];
                next[i] = e.target.value;
                patch({ theme: { ...data.theme, highlights: next } });
              }}
              className="w-20 bg-transparent text-primary outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setConfirmState({
                  open: true,
                  title: '确认删除亮点？',
                  description: `确定要删除亮点「${h}」吗？`,
                  confirmText: '确认删除',
                  destructive: true,
                  onConfirm: () =>
                    patch({
                      theme: {
                        ...data.theme,
                        highlights: (data.theme?.highlights ?? []).filter((_, j) => j !== i),
                      },
                    }),
                });
              }}
              className="opacity-50 hover:opacity-100"
              aria-label="删除亮点"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </span>
        ))}
        <button
          type="button"
          onClick={() => patch({ theme: { ...data.theme, highlights: [...(data.theme?.highlights ?? []), '新亮点'] } })}
          className="inline-flex items-center gap-1 rounded-full border border-dashed px-2.5 py-1 text-xs text-muted-foreground hover:text-primary"
        >
          <Plus className="h-3 w-3" />
          添加亮点
        </button>
      </div>
    </CollapsibleSection>
  );
}
