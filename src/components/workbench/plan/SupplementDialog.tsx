import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import Field from '@/components/workbench/plan/Field';
import type { PlanGeneration } from '@/hooks/usePlanGeneration';

export type SupplementDialogProps = Pick<
  PlanGeneration,
  'suppOpen' | 'setSuppOpen' | 'suppSelected' | 'setSuppSelected' | 'suppDraft' | 'setSuppDraft' | 'suppMissing' | 'applySuppAndGen' | 'doGenScheme'
>;

/** 生成完整方案前的补充卡：只列缺失项，可跳过直接要初稿（与对话内请求同一套引导） */
export default function SupplementDialog({
  suppOpen,
  setSuppOpen,
  suppSelected,
  setSuppSelected,
  suppDraft,
  setSuppDraft,
  suppMissing,
  applySuppAndGen,
  doGenScheme,
}: SupplementDialogProps) {
  return (
    <Dialog open={suppOpen} onOpenChange={(o) => !o && setSuppOpen(false)}>
      <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-left">生成前，补几项关键条件？</DialogTitle>
          <DialogDescription className="text-left">
只问最影响安排的 1–2 项（人数影响物料与预算估算，城市影响场地建议），可留空；预算和日期可先待定；也可以先要一份可调整的初稿。
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {suppMissing.includes('headcount') && (
            <Field label="大概人数">
              <Input
                value={suppDraft.headcount}
                onChange={(e) => setSuppDraft((d) => ({ ...d, headcount: e.target.value }))}
                placeholder="如 25 人 / 60 人左右"
              />
            </Field>
          )}
          {suppMissing.includes('region') && (
            <Field label="所在城市">
              <Input
                value={suppDraft.region}
                onChange={(e) => setSuppDraft((d) => ({ ...d, region: e.target.value }))}
                placeholder="如 杭州 / 上海"
              />
            </Field>
          )}
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            variant="outline"
            onClick={() => {
              setSuppOpen(false);
              if (suppSelected) void doGenScheme(suppSelected);
              setSuppSelected(null);
            }}
          >
            还没想好，先给初稿
          </Button>
          <Button onClick={applySuppAndGen}>带着这些条件生成</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
