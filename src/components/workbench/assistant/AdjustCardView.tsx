import { AlertCircle, Check, Clock3, Pencil, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { planChangeLines, normName } from '@/services/adjustPatch';
import { UNDONE_LABEL } from '@/services/chatIntent';
import { extractScope } from '@/services/facts';
import type { AdjustCard } from '@/types/types';

/** 建议调整确认卡：变更清单直接由待应用补丁派生（与真实写入同源，不另写承诺文本），五态操作（待确认/应用中/已应用/已取消/失败） */
export default function AdjustCardView({
  card,
  onAction,
}: {
  card: AdjustCard;
  onAction: (a: 'apply' | 'skip' | 'edit') => void;
}) {
  const st = card.status ?? 'pending';
  /* 变更清单来自同一份待应用补丁数据；无结构化补丁时退回 affects 描述 */
  /* 差异展示与实际写入同源：配色行带原值→新值，并明示同步替换范围（活动亮点/场景主题/文案），
   * 消除「标题说三处、实际将写入只列一处」的不一致 */
  const patchLines = planChangeLines(card.plan).map((line) => {
    if (line.startsWith('视觉主题改为')) {
      return `视觉主题配色：${card.orig?.visualTheme ? `「${card.orig.visualTheme}」→` : '原配色→'}「${card.plan?.visualTheme}」`;
    }
    /* 环节补丁行：附「原值→新值」明细（来自创建卡时的 orig 快照，不随成果变化，取消不改） */
    if (line.startsWith('环节「') && card.orig?.schedule?.length) {
      const nameMatch = line.match(/^环节「(.+?)」/);
      const dispName = nameMatch?.[1] ?? '';
      const snap = card.orig.schedule.find(
        (o) => (o.name ?? '').trim() === dispName || normName(o.name ?? '') === normName(dispName)
      );
      if (snap) {
        const patch = (card.plan?.schedulePatch ?? []).find(
          (x) => normName(x.name ?? '') === normName(dispName) || (x.id && snap.id === x.id)
        );
        const pairs: string[] = [];
        if (patch?.time !== undefined) pairs.push(`时间 ${snap.time || '（空）'} → ${patch.time || '（空）'}`);
        if (patch?.duration !== undefined) pairs.push(`时长 ${snap.duration || '（空）'} → ${patch.duration || '（空）'}`);
        if (patch?.note !== undefined) pairs.push(`备注 ${snap.note || '（空）'} → ${patch.note || '（空）'}`);
        if (patch?.rename !== undefined) pairs.push(`名称 ${snap.name || '（空）'} → ${patch.rename || '（空）'}`);
        if (pairs.length > 0) {
          const tail = line.replace(/^环节「.+?」/, '');
          return `环节「${dispName}」${pairs.join('；')}${tail}`;
        }
      }
    }
    return line;
  });
  /* 同步范围与 applyAdjust 实际写入同一套判定（extractScope）：点名了哪些模块就同步哪些，
   * 未点名文案/场景补充说明时不显示也不写入（卡片展示=实际补丁） */
  const syncScope = card.plan?.visualTheme !== undefined ? extractScope(card.sourceText ?? '') : null;
  const syncNames: string[] = [];
  if (syncScope) {
    if (!syncScope.restricted || syncScope.allowed.includes('theme')) syncNames.push('活动亮点');
    if (!syncScope.restricted || syncScope.allowed.includes('scene')) syncNames.push('场景主题');
    if (!syncScope.restricted || syncScope.allowed.includes('copies')) syncNames.push('文案');
  }
  const hasColorSync = syncNames.length > 0;
  /* 模型给的待确认项 + 程序对流程的校验提示（缺时长 / 重叠 / 超总时长），同一位置展示 */
  const pendingLines = [...new Set([...card.pending, ...(card.scheduleNotes ?? [])])];
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-primary/35 bg-card shadow-md">
      <div className="flex items-center gap-2 border-b bg-primary/5 px-3.5 py-2.5">
        <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
        <span className="text-xs font-semibold text-foreground">建议调整 · 确认后才会更新成果</span>
        {st === 'applying' && (
          <span className="ml-auto rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary">应用中…</span>
        )}
        {st === 'applied' && !(card.undoneFields && card.undoneFields.length > 0) && (
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground">
            <Check className="h-3 w-3" /> 已应用
          </span>
        )}
        {st === 'applied' && card.undoneFields && card.undoneFields.length > 0 && (
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-chart-5/20 px-2 py-0.5 text-[10px] font-medium text-chart-5">
            <AlertCircle className="h-3 w-3" /> 部分完成
          </span>
        )}
        {st === 'failed' && (
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-chart-4/15 px-2 py-0.5 text-[10px] font-medium text-chart-4">
            <AlertCircle className="h-3 w-3" /> 应用失败
          </span>
        )}
        {st === 'skipped' && (
          <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">已取消</span>
        )}
        {st === 'editing' && (
          <span className="ml-auto rounded-full bg-chart-5/15 px-2 py-0.5 text-[10px] font-medium text-chart-5">待你补充</span>
        )}
      </div>
      <div className="space-y-2.5 px-3.5 py-3">
        <p className="text-sm font-medium leading-relaxed text-foreground">{card.change}</p>
        {patchLines.length > 0 ? (
          <div>
            <p className="mb-1 text-[11px] font-medium text-muted-foreground">实际将写入（未列出的内容保持原样）</p>
            <ul className="space-y-0.5">
              {patchLines.map((x) => (
                <li key={x} className="flex items-start gap-1.5 text-xs leading-relaxed text-foreground/90">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-primary" /> {x}
                </li>
              ))}
              {hasColorSync && (
                <li className="flex items-start gap-1.5 text-xs leading-relaxed text-foreground/90">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-primary" />
                  同步替换{syncNames.join('、')}中的同款旧色词（只动颜色词，未点名的模块与文字不动）
                </li>
              )}
            </ul>
          </div>
        ) : (
          card.affects.length > 0 && (
            <div>
              <p className="mb-1 text-[11px] font-medium text-muted-foreground">将会调整</p>
              <ul className="space-y-0.5">
                {card.affects.map((x) => (
                  <li key={x} className="flex items-start gap-1.5 text-xs leading-relaxed text-foreground/90">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-primary" /> {x}
                  </li>
                ))}
              </ul>
            </div>
          )
        )}
        {st === 'failed' && card.failReason && (
          <div className="rounded-lg border border-chart-4/40 bg-chart-4/5 px-2.5 py-2">
            <p className="mb-1 flex items-center gap-1 text-[11px] font-medium text-chart-4">
              <AlertCircle className="h-3 w-3" /> 未写入（成果保持原样）
            </p>
            {card.failReason.split('、').map((x) => (
              <p key={x} className="text-xs leading-relaxed text-foreground/80">{x}</p>
            ))}
            <p className="mt-1 text-[11px] text-muted-foreground">可重试，或在对话中补充说明后我重新给出建议。</p>
          </div>
        )}
        {card.keep.length > 0 && (
          <div>
            <p className="mb-1 text-[11px] font-medium text-muted-foreground">保持不变</p>
            <ul className="space-y-0.5">
              {card.keep.map((x) => (
                <li key={x} className="flex items-start gap-1.5 text-xs leading-relaxed text-foreground/70">
                  <ShieldCheck className="mt-0.5 h-3 w-3 shrink-0 text-muted-foreground/60" /> {x}
                </li>
              ))}
            </ul>
          </div>
        )}
        {card.manualWarn.length > 0 && (
          <div className="rounded-lg border border-chart-5/40 bg-chart-5/5 px-2.5 py-2">
            <p className="mb-1 flex items-center gap-1 text-[11px] font-medium text-chart-5">
              <AlertCircle className="h-3 w-3" /> 将覆盖你的手动修改
            </p>
            {card.manualWarn.map((x) => (
              <p key={x} className="text-xs leading-relaxed text-foreground/80">{x}</p>
            ))}
          </div>
        )}
        {pendingLines.length > 0 && (
          <div>
            <p className="mb-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              <Clock3 className="h-3 w-3" /> 尚需确认
            </p>
            {pendingLines.map((x) => (
              <p key={x} className="text-xs leading-relaxed text-muted-foreground">{x}</p>
            ))}
          </div>
        )}
      </div>
      {(st === 'pending' || st === 'failed') && (
        <div className="flex flex-wrap items-center gap-2 border-t bg-muted/30 px-3.5 py-2.5">
          <Button
            size="sm"
            className="h-8"
            disabled={Object.keys(card.plan ?? {}).length === 0}
            onClick={() => onAction('apply')}
          >
            <Check className="h-3.5 w-3.5" /> {st === 'failed' ? '重试应用' : '确认调整'}
          </Button>
          <Button size="sm" variant="outline" className="h-8" onClick={() => onAction('edit')}>
            <Pencil className="h-3.5 w-3.5" /> 再改一下
          </Button>
          <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" onClick={() => onAction('skip')}>
            <X className="h-3.5 w-3.5" /> 暂不调整
          </Button>
        </div>
      )}
      {st === 'applying' && (
        <div className="border-t bg-muted/30 px-3.5 py-2.5">
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            上次应用未完成（可能保存时页面被刷新中断）。成果未被覆盖；点下方继续应用——已写入的部分会自动识别，不会重复执行。
          </p>
          <Button size="sm" variant="outline" className="mt-1.5 h-7" onClick={() => onAction('apply')}>
            <RotateCcw className="h-3 w-3" /> 继续应用
          </Button>
        </div>
      )}
      {st === 'applied' && (
        <div className="border-t bg-muted/30 px-3.5 py-2">
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {card.undoneFields && card.undoneFields.length > 0
              ? `部分完成：${card.undoneFields.map((k) => UNDONE_LABEL[k] ?? k).join('、')}未写入${card.failReason ? `（${card.failReason}）` : ''}；已成功写入的内容保持不变。`
              : '已写入对应成果，点击上方「查看」可跳转；不受影响的已确认内容保持原样。'}
          </p>
          {card.undoneFields && card.undoneFields.length > 0 && (
            <Button size="sm" variant="outline" className="mt-1.5 h-7" onClick={() => onAction('apply')}>
              <RotateCcw className="h-3 w-3" /> 重试未完成项
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
