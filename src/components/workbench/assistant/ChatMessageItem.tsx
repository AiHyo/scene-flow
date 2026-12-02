import { Check, Handshake, Lightbulb, RotateCcw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AiAvatar, UserAvatar } from '@/components/auth/Avatars';
import type { AiAssistantProps } from '@/components/workbench/AiAssistant';
import MarkdownText from '@/components/workbench/MarkdownText';
import AdjustCardView from '@/components/workbench/assistant/AdjustCardView';
import DraftCardView from '@/components/workbench/assistant/DraftCardView';
import SceneCardView from '@/components/workbench/assistant/SceneCardView';
import { matchPartnerCatalog, PARTNER_NEGATION_RE } from '@/data/partnerCatalog';
import { cn } from '@/lib/utils';
import { FACT_LABEL, parseInspirationRefs, stripProtocolLines } from '@/services/chatIntent';
import { fromQuery } from '@/services/returnContext';
import { normalizeTags } from '@/services/sceneTags';
import type { AdjustCard, ChatMessage } from '@/types/types';

/** 单条消息渲染所需的上下文（列表组件透传） */
export interface ChatMessageContext {
  chatLog: ChatMessage[];
  data: AiAssistantProps['data'];
  activeTab: AiAssistantProps['activeTab'];
  streaming: boolean;
  taskLocked: boolean;
  syncedFields: { msgId: string; fields: string[] } | null;
  handleAdjust: (msgId: string, card: AdjustCard, action: 'apply' | 'skip' | 'edit') => Promise<void>;
  onDraftApply: AiAssistantProps['onDraftApply'];
  onChatLogUpdate: AiAssistantProps['onChatLogUpdate'];
  onThemeGen: AiAssistantProps['onThemeGen'];
  onCopiesGen: AiAssistantProps['onCopiesGen'];
  onSchemeGen: AiAssistantProps['onSchemeGen'];
  onViewModule: AiAssistantProps['onViewModule'];
  onOpenRequirements: AiAssistantProps['onOpenRequirements'];
  setBigPreview: (url: string | null) => void;
}

/** 对话中的单条消息：气泡正文、灵感引用、调整卡/草稿卡、重试入口、成果标签、效果图卡、同步反馈与合作推荐 */
export default function ChatMessageItem({
  m,
  chatLog,
  data,
  activeTab,
  streaming,
  taskLocked,
  syncedFields,
  handleAdjust,
  onDraftApply,
  onChatLogUpdate,
  onThemeGen,
  onCopiesGen,
  onSchemeGen,
  onViewModule,
  onOpenRequirements,
  setBigPreview,
}: ChatMessageContext & { m: ChatMessage }) {
  return (
    <div
      className={cn(
        'flex w-full items-end gap-2.5',
        m.role === 'user' ? 'flex-row-reverse justify-start' : 'justify-start'
      )}
    >
      {m.role === 'user' ? <UserAvatar className="h-7 w-7 shrink-0" /> : <AiAvatar className="h-8 w-8 shrink-0" />}
      <div
        className={cn(
          'max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed break-words shadow-2xs',
          m.role === 'user'
            ? 'whitespace-pre-line rounded-br-md bg-primary text-primary-foreground'
            : 'rounded-bl-md border border-primary/15 bg-[#F5F4FF] text-foreground dark:bg-muted'
        )}
      >
  {m.imageUrl && (
    <img
      src={m.imageUrl}
      alt="随消息发送的场地照片"
      loading="lazy"
      className="mb-2 aspect-[3/2] w-full rounded-lg object-cover"
/>
)}
{m.role === 'assistant' ? (
  <>
    <MarkdownText text={stripProtocolLines(m.content)} />
    {parseInspirationRefs(m.content).length > 0 && (
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-muted-foreground">参考灵感：</span>
        {parseInspirationRefs(m.content).map((ref) => (
          <Link
            key={ref.id}
            to={`/inspiration?focus=${ref.id}&${fromQuery(data.id ?? '', activeTab)}`}
            className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/5 px-2 py-0.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
          >
            <Lightbulb className="h-3 w-3" />
            {ref.title}
          </Link>
        ))}
      </div>
    )}
    {/* 建议调整确认卡：修改前影响说明，确认前不写入成果 */}
    {m.adjustCard && <AdjustCardView card={m.adjustCard} onAction={(a) => handleAdjust(m.id, m.adjustCard!, a)} />}
    {m.draftCard && (
      <DraftCardView
        card={m.draftCard}
        currentTheme={m.draftCard.origTheme ?? data?.theme}
        onApply={() => onDraftApply?.(m.id, m.draftCard!)}
        onSkip={() => onChatLogUpdate(m.id, { draftCard: { ...m.draftCard!, status: 'skipped' } })}
      />
    )}

    {/* 失败消息的手动重试入口（随消息持久化，刷新后仍可用）：点击继续原任务类型与禁止项，
     * 不追加第二条用户请求；忙碌期间禁用；重新发起后旧入口标记失效不重复执行 */}
    {m.retryAction && !m.retryAction.resolved && (
      <button
        type="button"
        disabled={taskLocked || streaming}
        onClick={() => {
          const k = m.retryAction!.kind;
          if (k === 'theme' && onThemeGen) { onThemeGen(m.content); return; }
          if (k === 'copies' && onCopiesGen) { onCopiesGen(m.content); return; }
          if (k === 'scheme' && onSchemeGen) { onSchemeGen(m.content); }
        }}
        className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-amber-500/50 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-700 transition-all hover:bg-amber-500/20 hover:shadow-sm active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 dark:text-amber-400"
      >
        <RotateCcw className="h-3 w-3" />
        重试{m.retryAction.kind === 'theme' ? '主题生成' : m.retryAction.kind === 'copies' ? '文案生成' : '完整方案生成'}
        {(taskLocked || streaming) && <span className="text-amber-600/70">（任务进行中，稍候）</span>}
      </button>
    )}

    {/* 成果更新标签：成功写入成果的会话消息附带「已更新到XX · 查看」入口 */}
    {m.actionTag && (
      <button
        type="button"
        onClick={() => onViewModule?.(m.actionTag!.module)}
        className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary transition-all hover:bg-primary/20 hover:shadow-sm active:scale-[0.97]"
      >
        <Check className="h-3 w-3" />
        {m.actionTag.label}
        <span className="text-primary/70">· 查看</span>
      </button>
    )}
  </>
) : (
  m.content
)}

{m.sceneCard && <SceneCardView m={m} setBigPreview={setBigPreview} />}
{/* 真实同步反馈标签：程序提取到用户明确条件且写入成功才显示（持久化由统一保存队列完成，此处为已生效提示）；可点开摘要抽屉核对 */}
{syncedFields && syncedFields.msgId === m.id && (
  <div className="mt-1.5 flex items-center gap-1.5 border-t border-border/60 pt-1.5 text-xs text-muted-foreground">
    <Check className="h-3 w-3 text-primary" />
    <span className="min-w-0 flex-1">已更新需求摘要：{syncedFields.fields.map((k) => FACT_LABEL[k] ?? k).join('、')}</span>
    {onOpenRequirements && (
      <button type="button" onClick={onOpenRequirements} className="shrink-0 text-primary hover:underline">
        查看
      </button>
    )}
  </div>
)}
{/* 合作推荐：与用户消息确定性匹配（否定/不采购不推；最多3个短标签；只查看渠道，不改预算采购） */}
{m.role === 'assistant' && !streaming && (() => {
  const prevUser = [...chatLog.slice(0, chatLog.indexOf(m)).reverse()].find((x) => x.role === 'user');
  const city = data.requirements?.region?.value as string | undefined;
  let recs = prevUser ? matchPartnerCatalog(prevUser.content, 3, city) : [];
  /* 易触发：用户消息未直接提到物料时，结合当前场景上下文（布置元素/物料/主题）再匹配；
     仅在用户没有明确否定采购时轻推，每次最多 2 个，不强制每条都带 */
  if (recs.length === 0 && prevUser && !PARTNER_NEGATION_RE.test(prevUser.content)) {
    const sc = data.scene ?? {};
    const ctxTags = normalizeTags(sc.lastReq?.tags).length > 0 ? normalizeTags(sc.lastReq?.tags) : normalizeTags(sc.tags);
    const ctxText = [...ctxTags, ...(data.materials ?? []).map((mm) => mm.name), data.theme?.name ?? ''].join(' ');
    recs = matchPartnerCatalog(ctxText, 2, city);
  }
  return recs.length > 0 ? (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-1.5">
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        <Handshake className="h-3 w-3" />
        合作推荐
        <span className="rounded bg-muted px-1 text-[10px]">推广</span>
      </span>
      {recs.map((r) => (
        <a
          key={r.id}
          href={r.url}
          target="_blank"
          rel="noreferrer"
          title={`${r.name}：${r.use}`}
          className="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-primary/40 bg-primary/5 px-2 py-0.5 text-xs text-primary hover:bg-primary/10"
        >
          {r.name}
          <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground">推广</span>
          <span className="text-[10px] opacity-70">{r.urlLabel}↗</span>
        </a>
      ))}
    </div>
  ) : null;
})()}
</div>
</div>
  );
}
