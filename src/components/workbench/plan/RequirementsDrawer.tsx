import type { RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import Field from '@/components/workbench/plan/Field';
import type { RequirementsEditor } from '@/hooks/useRequirementsEditor';
import type { ProjectRequirements } from '@/types/types';

export type RequirementsDrawerProps = Pick<RequirementsEditor, 'setDraftValue' | 'setDraftRV' | 'cancelReqDrawer' | 'saveReqDrawer'> & {
  /** 打开时的草稿（非空：抽屉只在 reqOpen && draft 时渲染） */
  draft: ProjectRequirements;
  reqBodyRef: RefObject<HTMLDivElement | null>;
};

/** 全部字段：完整需求编辑弹窗（居中 Dialog）；未知条件留空可保存，取消/关闭不提交；长内容滚动、按钮常驻 */
export default function RequirementsDrawer({ draft, reqBodyRef, setDraftValue, setDraftRV, cancelReqDrawer, saveReqDrawer }: RequirementsDrawerProps) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o) cancelReqDrawer(); }}>
      <DialogContent className="flex max-h-[90dvh] max-w-[calc(100%-2rem)] flex-col md:max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle>全部条件字段</DialogTitle>
        </DialogHeader>
        <div ref={reqBodyRef} className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        <div className="grid gap-4 p-4">
        <Field label="活动目标">
          <Textarea value={draft.goal ?? ''} onChange={(e) => setDraftValue('goal', e.target.value)} rows={2} placeholder="这场活动最想实现什么？" />
        </Field>
        <Field label="活动类型">
          <Input value={draft.type ?? ''} onChange={(e) => setDraftValue('type', e.target.value)} placeholder="如：企业年会 / 生日派对" />
        </Field>
        <Field label="活动主题（视觉风格词）">
          <Input
            value={(draft.visualTheme?.value as string) ?? ''}
            onChange={(e) => setDraftRV('visualTheme', e.target.value)}
            placeholder="如：多巴胺 / 森系 / 还没想好可留空"
          />
        </Field>
        <Field label="人数">
          <Input value={(draft.headcount?.value as string) ?? ''} onChange={(e) => setDraftRV('headcount', e.target.value)} placeholder="如：80 人 / 不确定" />
        </Field>
        <Field label="预算">
          <Input value={(draft.budget?.value as string) ?? ''} onChange={(e) => setDraftRV('budget', e.target.value)} placeholder="如：80,000 元 / 待定" />
        </Field>
        <Field label="地区">
          <Input value={(draft.region?.value as string) ?? ''} onChange={(e) => setDraftRV('region', e.target.value)} placeholder="如：杭州" />
        </Field>
        <Field label="日期">
          <Input value={(draft.date?.value as string) ?? ''} onChange={(e) => setDraftRV('date', e.target.value)} placeholder="如：12 月下旬周五晚" />
        </Field>
        <Field label="场地类型">
          <Input value={(draft.venueType?.value as string) ?? ''} onChange={(e) => setDraftRV('venueType', e.target.value)} placeholder="如：酒店宴会厅" />
        </Field>
        <Field label="风格偏好">
          <Input value={(draft.style?.value as string) ?? ''} onChange={(e) => setDraftRV('style', e.target.value)} placeholder="如：温暖现代 / 轻松活泼" />
        </Field>
        <Field label="其他需求／补充说明">
          <Textarea
            value={draft.otherNeeds ?? ''}
            onChange={(e) => setDraftValue('otherNeeds', e.target.value)}
            rows={2}
            placeholder="如：不要让个人上台、只增加可移动装饰、提前一天进场…（进入后续 AI 当前条件）"
          />
        </Field>
        <Field label="背景故事（可选）">
          <Textarea value={draft.story ?? ''} onChange={(e) => setDraftValue('story', e.target.value)} rows={2} placeholder="寿星喜好、团队氛围、共同回忆…" />
        </Field>
        <Field label="组织介绍（可选）">
          <Textarea value={draft.orgIntro ?? ''} onChange={(e) => setDraftValue('orgIntro', e.target.value)} rows={2} placeholder="组织规模、性质…" />
        </Field>
        <Field label="近期成果（可选）">
          <Textarea value={draft.achievements ?? ''} onChange={(e) => setDraftValue('achievements', e.target.value)} rows={2} placeholder="年会回顾素材、表彰线索…" />
        </Field>
        <Field label="重点人物（可选）">
          <Input value={draft.keyPeople ?? ''} onChange={(e) => setDraftValue('keyPeople', e.target.value)} placeholder="如：陈工（年度技术之星）" />
        </Field>
        <Field label="文案语气（可选）">
          <Input value={draft.tone ?? ''} onChange={(e) => setDraftValue('tone', e.target.value)} placeholder="如：真诚、轻松、带点幽默" />
        </Field>
        <Field label="避免提及（可选）">
          <Input value={draft.avoid ?? ''} onChange={(e) => setDraftValue('avoid', e.target.value)} placeholder="敏感话题、不宜出现的内容" />
        </Field>
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-end gap-2 border-t pt-4">
        <Button variant="outline" onClick={() => cancelReqDrawer()}>
          取消
        </Button>
        <Button onClick={() => saveReqDrawer()}>
          保存
        </Button>
      </div>
    </DialogContent>
  </Dialog>
  );
}
