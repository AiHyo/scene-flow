import { PencilLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import RequirementsDrawer from '@/components/workbench/plan/RequirementsDrawer';
import type { RequirementsEditor } from '@/hooks/useRequirementsEditor';
import { cn } from '@/lib/utils';
import type { ProjectData } from '@/types/types';

export type RequirementsCardProps = Pick<
  RequirementsEditor,
  'req' | 'reqOpen' | 'draft' | 'reqBodyRef' | 'setDraftValue' | 'setDraftRV' | 'openReqDrawer' | 'cancelReqDrawer' | 'saveReqDrawer' | 'resolveTypePending'
> & {
  data: ProjectData;
};

/** 需求摘要常驻条：已确定条件胶囊、类型冲突待确认、「全部字段」入口与编辑抽屉 */
export default function RequirementsCard({
  data,
  req,
  reqOpen,
  draft,
  reqBodyRef,
  setDraftValue,
  setDraftRV,
  openReqDrawer,
  cancelReqDrawer,
  saveReqDrawer,
  resolveTypePending,
}: RequirementsCardProps) {
  return (
    <section id="req-summary-anchor" className="sf-card relative scroll-mt-20 rounded-2xl">
      <div className="flex flex-wrap items-center gap-2 p-4 md:p-5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[15px] font-bold tracking-tight text-foreground">当前条件</span>
          {(() => {
            const items: { label: string; value: string; hint?: string; tone: string }[] = [];
            if (req.type) items.push({ label: '类型', value: req.type, hint: '已确认', tone: 'bg-rose-50 text-rose-700 border-rose-200/70' });
            if (req.headcount?.value) items.push({ label: '人数', value: req.headcount.value as string, tone: 'bg-sky-50 text-sky-700 border-sky-200/70' });
            if (data.budget?.limit != null) {
              items.push({ label: '预算上限', value: `${data.budget.limit.toLocaleString('zh-CN')} 元`, tone: 'bg-amber-50 text-amber-800 border-amber-200/80' });
            } else if (req.budget?.value) {
              items.push({ label: '预算', value: req.budget.value as string, tone: 'bg-amber-50 text-amber-800 border-amber-200/80' });
            }
            if (req.region?.value) items.push({ label: '地区', value: req.region.value as string, tone: 'bg-emerald-50 text-emerald-700 border-emerald-200/70' });
            if (req.date?.value) items.push({ label: '日期', value: req.date.value as string, tone: 'bg-violet-50 text-violet-700 border-violet-200/70' });
            if (req.visualTheme?.value) items.push({ label: '主题', value: req.visualTheme.value as string, tone: 'bg-indigo-50 text-primary border-indigo-200/70' });
            if (items.length === 0)
              return <span className="text-xs text-muted-foreground">暂无确定条件——未知也可以继续，随时补充</span>;
            return items.map((it) => (
              <span
                key={it.label}
                className={cn('rounded-full border px-2.5 py-0.5 text-xs font-medium', it.tone)}
                title={it.hint}
              >
                {it.label}：{it.value}
              </span>
            ));
          })()}
          {/* 冲突待确认：常驻可见、非阻断（无需展开折叠即可选择） */}
          {req.typePending && (
            <span className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-amber-500/50 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-700 dark:text-amber-400">
              类型待确认
              {req.typePending.options.map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => resolveTypePending(o)}
                  className="rounded-full border border-amber-600/50 px-2 py-0.5 font-medium transition-colors hover:bg-amber-500/20"
                >
                  {o}
                </button>
              ))}
            </span>
          )}
        </div>
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => openReqDrawer()}>
          <PencilLine className="h-4 w-4" />
          全部字段
        </Button>
      </div>
      {/* 全部字段：完整需求编辑弹窗（居中 Dialog）；未知条件留空可保存，取消/关闭不提交；长内容滚动、按钮常驻 */}
      {reqOpen && draft && (
        <RequirementsDrawer
          draft={draft}
          reqBodyRef={reqBodyRef}
          setDraftValue={setDraftValue}
          setDraftRV={setDraftRV}
          cancelReqDrawer={cancelReqDrawer}
          saveReqDrawer={saveReqDrawer}
        />
      )}
    </section>
  );
}
