import { Check, ChevronDown, ChevronUp, PenLine, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cleanEmphasisText } from '@/services/textFormat';
import type { ChatMessage, ProjectData } from '@/types/types';

/** 主题/文案替换生成的待确认草稿卡：展示拟替换的实际内容与范围，「已整理，等待确认」态不动成果；
 * 确认才写入（成功态=真实保存），取消保留旧稿；随消息持久化，刷新保持待确认 */
/** 主题/文案替换生成的待确认草稿卡：默认紧凑展示，可一键展开完整邀请函/主持词/每条指引
 * （完整内容来自将要应用的同一份草稿，确认前可完整阅读）；确认才写入，取消保留旧稿；随消息持久化 */
export default function DraftCardView({
  card,
  onApply,
  onSkip,
  currentTheme,
}: {
  card: NonNullable<ChatMessage['draftCard']>;
  onApply: () => void;
  onSkip: () => void;
  /** 当前活动主题（原值）：确认卡展示同一补丁的原值→新值对照，取消则完全不改 */
  currentTheme?: ProjectData['theme'];
}) {
  const [expanded, setExpanded] = useState(false);
  const st = card.status;
  const isTheme = card.kind === 'theme';
  const t = card.theme;
  const c = card.copies;
  const onsiteLines = (c?.onsite ?? []).filter((l) => l?.trim()).map((l) => cleanEmphasisText(l));
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-primary/35 bg-card shadow-md">
      <div className="flex items-center gap-2 border-b bg-primary/5 px-3.5 py-2.5">
        <PenLine className="h-4 w-4 shrink-0 text-primary" />
        <span className="text-xs font-semibold text-foreground">{isTheme ? '新主题草稿' : '新文案草稿'}</span>
        {st === 'pending' && (
          <span className="ml-auto rounded-full bg-chart-5/15 px-2 py-0.5 text-[10px] font-medium text-chart-5">已整理，等待确认</span>
        )}
        {st === 'applied' && (
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground">
            <Check className="h-3 w-3" /> 已更新
          </span>
        )}
        {st === 'skipped' && (
          <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">已取消，旧稿保留</span>
        )}
      </div>
      <div className="space-y-2.5 px-3.5 py-3">
        {isTheme && t && (
          <>
            {/* 原值→新值对照（同一份结构化补丁）：仅列出将替换的三个字段，取消完全不改 */}
            {currentTheme?.name && (
              <div className="space-y-0.5 rounded-lg bg-muted/50 px-3 py-2 text-xs leading-relaxed">
                <p className="text-muted-foreground">
                  当前主题名：<span className="text-foreground/80">{currentTheme.name}</span>
                  <span className="mx-1 text-primary">→</span>
                  <span className="font-medium text-foreground">{cleanEmphasisText(t.name ?? '')}</span>
                </p>
                {t.slogan && currentTheme.slogan && currentTheme.slogan !== t.slogan && (
                  <p className="text-muted-foreground">
                    当前口号：<span className="text-foreground/80">{currentTheme.slogan}</span>
                    <span className="mx-1 text-primary">→</span>
                    <span className="font-medium text-foreground">{cleanEmphasisText(t.slogan)}</span>
                  </p>
                )}
                {(currentTheme.highlights ?? []).length > 0 && (
                  <p className="text-muted-foreground">
                    当前亮点：<span className="text-foreground/80">{(currentTheme.highlights ?? []).slice(0, 3).join('；')}</span>
                    <span className="mx-1 text-primary">→</span>
                    <span className="font-medium text-foreground">{(t.highlights ?? []).slice(0, 4).map((h) => cleanEmphasisText(h)).join('；')}</span>
                  </p>
                )}
              </div>
            )}
            <p className="text-sm font-semibold text-foreground">「{cleanEmphasisText(t.name ?? '')}」{t.slogan ? <span className="font-normal text-foreground/75">· {cleanEmphasisText(t.slogan)}</span> : null}</p>
            {t.highlights && t.highlights.length > 0 && (
              <ul className="space-y-0.5">
                {t.highlights.slice(0, 4).map((h) => (
                  <li key={h} className="flex items-start gap-1.5 text-xs leading-relaxed text-foreground/90">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-primary" /> {cleanEmphasisText(h)}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-[11px] leading-relaxed text-muted-foreground">拟替换范围：仅主题名、口号与亮点；流程、预算、物料、任务与文案（含手动修改）保持不变。</p>
          </>
        )}
        {!isTheme && c && (
          <>
            {/* 紧凑预览：首句提示内容方向；完整内容在同一卡片内展开（同份草稿，非另一来源） */}
            {!expanded && (
              <div className="space-y-1.5">
                {c.invite && (
                  <p className="text-xs leading-relaxed text-foreground/90">
                    邀请函（开头）：{c.invite.split(/\n/)[0].slice(0, 60)}{c.invite.split(/\n/)[0].length > 60 ? '…' : ''}
                  </p>
                )}
                {c.hosting && (
                  <p className="text-xs leading-relaxed text-foreground/90">
                    主持词（开场）：{c.hosting.split(/\n/)[0].slice(0, 60)}{c.hosting.split(/\n/)[0].length > 60 ? '…' : ''}
                  </p>
                )}
                {onsiteLines.length > 0 && <p className="text-xs leading-relaxed text-foreground/90">现场指引 {onsiteLines.length} 条</p>}
              </div>
            )}
            {/* 完整内容：确认前可逐字阅读将要应用的全部草稿文本 */}
            {expanded && (
              <div className="space-y-3">
                {c.invite && (
                  <div>
                    <p className="mb-1 text-[11px] font-medium text-muted-foreground">邀请函（完整）</p>
                    <p className="whitespace-pre-wrap rounded-lg bg-muted/40 px-3 py-2 text-xs leading-relaxed text-foreground">{cleanEmphasisText(c.invite)}</p>
                  </div>
                )}
                {c.hosting && (
                  <div>
                    <p className="mb-1 text-[11px] font-medium text-muted-foreground">主持词（完整）</p>
                    <p className="whitespace-pre-wrap rounded-lg bg-muted/40 px-3 py-2 text-xs leading-relaxed text-foreground">{cleanEmphasisText(c.hosting)}</p>
                  </div>
                )}
                {onsiteLines.length > 0 && (
                  <div>
                    <p className="mb-1 text-[11px] font-medium text-muted-foreground">现场指引（全部 {onsiteLines.length} 条）</p>
                    <ol className="space-y-1">
                      {onsiteLines.map((l, i) => (
                        <li key={i} className="flex items-start gap-1.5 text-xs leading-relaxed text-foreground">
                          <span className="mt-px shrink-0 text-[10px] text-muted-foreground">{i + 1}.</span>
                          <span className="min-w-0 flex-1">{l}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
              aria-expanded={expanded}
            >
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              {expanded ? '收起完整内容' : '展开完整内容（确认前可完整阅读）'}
            </button>
            <p className="text-[11px] leading-relaxed text-muted-foreground">拟替换范围：邀请函、主持词与现场指引；主题、流程、预算、物料与任务保持不变。</p>
          </>
        )}
        {st === 'pending' && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5">
            <Button size="sm" className="h-8" onClick={onApply}>
              <Check className="h-3.5 w-3.5" /> 采纳并更新到成果
            </Button>
            <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" onClick={onSkip}>
              <X className="h-3.5 w-3.5" /> 暂不替换，保留现有
            </Button>
          </div>
        )}
        {st === 'skipped' && (
          <p className="border-t border-border/60 pt-2 text-[11px] text-muted-foreground">现有内容保持原样；想再试可点模块里的重新生成。</p>
        )}
      </div>
    </div>
  );
}
