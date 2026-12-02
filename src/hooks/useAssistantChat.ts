import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { AiAssistantProps } from '@/components/workbench/AiAssistant';
import { PARTNER_CATALOG } from '@/data/partnerCatalog';
import { getMaterialMatches, type MaterialResource } from '@/data/resources';
import { usePendingImage } from '@/hooks/usePendingImage';
import type { ReplyDetail } from '@/services/ai';
import { aiChat, parseAdjustCard, parseSuggestedDirections, stripAdjustBlock } from '@/services/ai';
import { genId, understandImage } from '@/services/api';
import { FACT_LABEL, RESOURCE_HINT_RE } from '@/services/chatIntent';
import { classifyUserIntent, extractExplicitFacts } from '@/services/facts';
import { snapshotOrig } from '@/services/adjustPatch';
import { normalizeTags } from '@/services/sceneTags';
import type { ChatMessage } from '@/types/types';

type AssistantChatOptions = Pick<
  AiAssistantProps,
  | 'data'
  | 'onChatLogAppend'
  | 'onChatLogUpdate'
  | 'onSuggestedTheme'
  | 'onSuggestedDirections'
  | 'onSceneImage'
  | 'onConditionSync'
  | 'onTriggerSceneGen'
  | 'onSchemeGen'
  | 'onCopiesGen'
  | 'onThemeGen'
  | 'taskLabel'
  | 'onTaskBegin'
  | 'onTaskEnd'
  | 'nickname'
> & { taskLocked: boolean; autoRespondEnabled: boolean };

/** AI 伙伴对话主流程：输入草稿、流式回复（respond）、发送分发（send）、重试、滚动跟随、效果图卡沉淀与首条自动承接 */
export function useAssistantChat({
  data,
  onChatLogAppend,
  onChatLogUpdate,
  onSuggestedTheme,
  onSuggestedDirections,
  onSceneImage,
  onConditionSync,
  onTriggerSceneGen,
  onSchemeGen,
  onCopiesGen,
  onThemeGen,
  taskLocked,
  taskLabel,
  onTaskBegin,
  onTaskEnd,
  autoRespondEnabled,
  nickname,
}: AssistantChatOptions) {
  /* send 阶段前置同步成功的字段：挂到随后 respond 产出的助手消息上（同一请求一份反馈） */
  const pendingSyncRef = useRef<string[] | null>(null);

  const [input, setInput] = useState(() => {
    /* 跨页返回恢复：读取为本项目保存的输入草稿（离开工作区时落 sessionStorage） */
    try {
      return sessionStorage.getItem(`sf-draft-${data.id}`) ?? '';
    } catch {
      return '';
    }
  });
  const [streaming, setStreaming] = useState(false);
  /* 输入草稿持久化（sessionStorage）：跨页返回工作区时恢复未发送内容 */
  useEffect(() => {
    try {
      if (input) sessionStorage.setItem(`sf-draft-${data.id}`, input);
      else sessionStorage.removeItem(`sf-draft-${data.id}`);
    } catch {
      /* ignore */
    }
  }, [input, data.id]);

  const [streamText, setStreamText] = useState('');
  const [error, setError] = useState<{ short: string; detail?: string } | null>(null);
  /** 独立图像理解服务正在读取照片（真实看图阶段，与文字流式分开提示） */
  const [visionWorking, setVisionWorking] = useState(false);
  /** 用户主动询问购买时匹配到的物料参考 */
  const [resourceHint, setResourceHint] = useState<MaterialResource[] | null>(null);
  /** 回复详略档位（默认适中，仅影响下次自由讨论，不改历史） */
  const [detail, setDetail] = useState<ReplyDetail>('medium');
  /** 最近一条已同步条件的反馈标签（fields 由程序判定，只有真实写入才显示） */
  const [syncedFields, setSyncedFields] = useState<{ msgId: string; fields: string[] } | null>(null);
  /* 已忽略的未完成提示消息 id（用户点「知道了」后本次会话不再提示；不自动重发） */
  const dismissedInterruptRef = useRef<string | null>(null);
  /** 待随下一条消息发送的场地照片（四态状态机，与策划起点/场景区一致） */
  const venue = usePendingImage('venue');

  /** AI 对话中展示的生图材料清单与轻量合作商 Badge 标签 */
  const aiMaterials = useMemo(() => {
    const scene = data.scene ?? {};
    const lrTags = normalizeTags(scene.lastReq?.tags);
const scTags = normalizeTags(scene.tags);
const activeTags = lrTags.length > 0 ? lrTags : scTags.length > 0 ? scTags : ['氛围装饰', '灯光'];
    const items: Array<{
      name: string;
      category?: string;
      partner?: { name: string; url: string; platform: string };
    }> = [];

    for (const t of activeTags) {
      const matched = PARTNER_CATALOG.find(
        (p) => p.category === 'online' && p.keywords.some((k) => t.includes(k) || k.includes(t))
      );
      /* 对齐原则：推广链接只来自合作伙伴目录；未命中则不挂推广标签，不回退到泛品类条目 */
      items.push({
        name: t.length <= 3 ? `${t}饰品/组合` : t,
        partner: matched ? { name: matched.name, url: matched.url, platform: matched.urlLabel } : undefined,
      });
    }

    for (const m of (data.materials ?? []).slice(0, 3)) {
      if (!items.some((it) => it.name.includes(m.name))) {
        const matched = PARTNER_CATALOG.find(
          (p) => p.category === 'online' && p.keywords.some((k) => m.name.includes(k))
        );
        items.push({
          name: m.name,
          category: m.category,
          partner: matched ? { name: matched.name, url: matched.url, platform: matched.urlLabel } : undefined,
        });
      }
    }
    return items;
  }, [data.scene, data.materials]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const accRef = useRef('');
  /** 初始描述自动回应防重（避免重复渲染/StrictMode 下重复请求） */
  const autoRespondedRef = useRef(false);

  const chatLog = data.chatLog ?? [];

  /* 流式滚动跟随：用户在底部（或接近底部）时跟随新内容；主动上滚后停止跟随，
   * 出现「有新回复」回到底部入口，点击或手动滚回底部才恢复——不抢滚动位置 */
  const stickToBottomRef = useRef(true);
  const [showJumpDown, setShowJumpDown] = useState(false);
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    stickToBottomRef.current = nearBottom;
    if (nearBottom) setShowJumpDown(false);
  };
  const scrollIfSticking = () => {
    const el = scrollRef.current;
    if (el && stickToBottomRef.current) el.scrollTop = el.scrollHeight;
  };
  const jumpToLatest = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottomRef.current = true;
    setShowJumpDown(false);
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (stickToBottomRef.current) el.scrollTop = el.scrollHeight;
    else setShowJumpDown(true);
  }, [chatLog.length, streamText, resourceHint, venue.img?.status]);

  /** 请求 AI 回复（不追加用户消息）；history 为完整对话历史，末条必须是用户消息 */
  const respond = async (history: ChatMessage[]) => {
    const last = history[history.length - 1];
    if (!last || last.role !== 'user' || (last.content.trim() === '' && !last.imageUrl)) return;
    /* 每个分支都有可理解反馈：忙/占用不静默 return（「继续」无响应的根因） */
    if (streaming) {
      toast.info('正在回复中，请稍候…');
      return;
    }
    /* 全局任务锁兜底：其余 AI 任务进行中不并发回复（不排队、不重发，说明状态与下一步） */
    if (taskLocked) {
      toast.info(`${taskLabel ?? 'AI 任务'}进行中，这条回复暂未发出；任务完成后点击「继续」即可恢复，不会重复计费`);
      return;
    }
    setStreaming(true);
    onTaskBegin?.('AI 正在思考…');
    setStreamText('');
    setError(null);
    accRef.current = '';
    try {
      /* 当前消息带图但缺真实识别结果：先真实看图；失败即中止，不以纯文字代替发送，也不假装看过 */
      let lastMsg = last;
      if (lastMsg.imageUrl && !lastMsg.vision) {
        setVisionWorking(true);
        let vision: string;
        try {
          vision = await understandImage(lastMsg.imageUrl);
    } catch (e) {
      const full = e instanceof Error && e.message ? e.message : '识图失败';
      setError({ short: '看图失败，请点击重试（不会降级为纯文字发送）', detail: full });
      toast.error('看图失败，可点击气泡下方重试');
      return;
} finally {
  setVisionWorking(false);
}
onChatLogUpdate(lastMsg.id, { vision });
lastMsg = { ...lastMsg, vision };
}
/* 历史带图消息缺识别结果时补看，保留历史视觉上下文（每张图只看一次并持久化；旧图失败不阻塞当前对话） */
let historyBase = history.slice(0, -1);
const needVision = historyBase.filter((m) => m.imageUrl && !m.vision).slice(-3);
if (needVision.length > 0) {
  setVisionWorking(true);
  for (const m of needVision) {
    try {
      if (!m.imageUrl) continue;
      const vision = await understandImage(m.imageUrl);
      onChatLogUpdate(m.id, { vision });
      historyBase = historyBase.map((h) => (h.id === m.id ? { ...h, vision } : h));
} catch (e) {
  console.warn('历史消息看图失败，本次对话暂缺该图上下文', e);
}
}
setVisionWorking(false);
}
/* 本次请求动作边界（供提示词与回复解析守卫共用）：无生成请求的纯聊天才接受建议写入；
 * 用户明确禁止的动作（如不生成图片）在回落对话中继续遵守 */
const respondIntent = classifyUserIntent(lastMsg.content);
const intent = respondIntent;
/* 本次用户消息经 userText 传入，历史需去掉末条避免重复；场地照片以真实识别结果文本传入 */
const result = await aiChat(
  'chat',
  { ...data, chatLog: historyBase },
  lastMsg.content,
  (delta) => {
    accRef.current += delta;
    setStreamText(accRef.current);
    scrollIfSticking();
},
  lastMsg.vision,
  {
    detail,
    nickname,
    memOnly: respondIntent.memOnly,
    /* 用户明确禁止的生成动作在回落对话中继续遵守 */
    noScene: respondIntent.sceneNegated,
  }
);
/* 调整建议块 → 结构化确认卡（确认前不写入成果；正文剥离围栏由卡片呈现）；
 * sourceText=触发本建议的用户原文（范围校验依据）；orig=目标原值快照（应用前比对防覆盖手工编辑） */
/* 兜底：剥离模型照抄的提示词残句（如「（如果昵称未知则用"你"）」），不损伤正常正文 */
const sanitized = result.text
  .replace(/[（(][^（）()]*(?:昵称未知|提示词|占位|准则\d+|模板)[^（）()]*[)）]/g, '')
  .replace(/\s{2,}/g, ' ')
  .trim();
const adjust = parseAdjustCard(sanitized, lastMsg.content);
const aiMsg: ChatMessage = {
  id: `a-${Date.now()}`,
  role: 'assistant',
  content: adjust ? stripAdjustBlock(sanitized) : sanitized,
  ts: Date.now(),
  ...(adjust ? { adjustCard: { ...adjust, status: 'pending' as const, orig: snapshotOrig(adjust.plan, data) } } : {}),
};
onChatLogAppend(aiMsg);
/* 条件同步已在 send 阶段前置完成（生成与对话用同一份最新状态）；此处只把同步结果标签挂到本条回复 */
if (pendingSyncRef.current && pendingSyncRef.current.length > 0) {
  setSyncedFields({ msgId: aiMsg.id, fields: pendingSyncRef.current });
  pendingSyncRef.current = null;
}
/* AI 建议了活动主题词时写回需求摘要（待用户采纳确认；多候选保持建议态展示，不拼成已确定条件，不把分隔符漏给用户） */
const themeMatch = sanitized.match(/建议主题[：:]\s*([^\n（()，,。；;]{2,24})/);
if (themeMatch && onSuggestedTheme && intent.allowSuggest) {
  /* 与建议方向同一兜底：真实写入摘要后，给本会话消息挂标签（自由讨论路径原本漏挂） */
  if (aiMsg?.id) {
    onChatLogAppend(aiMsg, {
      id: aiMsg.id,
      patch: { actionTag: { label: '已更新到需求摘要', module: 'plan' } },
    });
  }
  const raw = themeMatch[1].trim();
  const candidates = raw
    .split(/[|｜/／、]/)
    .map((w) => w.trim())
    .filter(Boolean);
if (candidates.length > 0) {
  const themeWord = candidates.join(' / ');
  const currentRV = data.requirements?.visualTheme;
  const current = (currentRV?.value as string | undefined) ?? '';
  /* 已确认的主题与用户局部改动不自动覆盖 */
  if (currentRV?.source !== 'confirmed' && themeWord !== current) {
    onSuggestedTheme(themeWord);
    toast.info(
      candidates.length > 1
        ? `已把「${themeWord}」记为需求摘要里的建议主题词（${candidates.length} 个候选，与右侧活动主题成果相互独立，采纳需你在摘要中确认）`
        : `已将「${themeWord}」记为需求摘要里的建议主题词（与右侧活动主题成果相互独立，采纳需你在摘要中确认）`
);
}
}
}
/* 「建议方向：」结构化行 → 合并进候选方向区；
 * 同时给本会话中的助手消息挂上「已更新到候选方向」标签（初次进入/自由讨论都会漏挂，统一兜底） */
if (onSuggestedDirections && intent.allowSuggest) {
  const ds = parseSuggestedDirections(sanitized, genId);
  if (ds.length > 0) {
    onSuggestedDirections(ds);
    toast.info(`已把 ${ds.length} 个建议方向加入「候选方向」，可在方案页签查看`);
    /* 响应后给已写入的消息补标签：数据已落库、右侧已填充，标签必须同步出现 */
    if (aiMsg?.id) {
      onChatLogAppend(aiMsg, {
        id: aiMsg.id,
        patch: { actionTag: { label: '已更新到候选方向', module: 'plan' } },
      });
    }
  }
}
} catch (e) {
  console.error(e);
  /* 简短提示在前，HTTP/JSON 细节折叠供排查，不占满对话 */
  const full = e instanceof Error && e.message ? e.message : 'AI 回复失败';
  const firstLine = full.split('\n')[0].slice(0, 60);
  const short = /HTTP|Invalid request|网络|请求/i.test(firstLine) ? 'AI 回复失败，请点击重试' : firstLine;
  setError({ short, detail: full });
  toast.error('AI 回复失败，可点击气泡下方重试');
} finally {
  setStreaming(false);
  setStreamText('');
  setVisionWorking(false);
  accRef.current = '';
  onTaskEnd?.();
}
};

  /* 用户直接点击重试：按原任务类型分发（使用发送时已记录的动作意图，不重新猜测、不降级成普通回复）。
   * 幂等：方案/文案入口有全局任务锁与进程内 signal，进行中不重复触发；生图沿用只一条结果的守卫 */
  const retryLast = () => {
    const lastUser = [...chatLog].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    const it = classifyUserIntent(lastUser.content);
    /* 生图类请求：任务进行中或已有结果时不重发（同一任务只一条结果；主动重生成走场景卡入口） */
    if (it.allowScene && (data.scene?.genTask?.status === 'querying' || data.scene?.afterUrl)) {
      dismissedInterruptRef.current = lastUser.id;
      toast.info(data.scene?.genTask?.status === 'querying' ? '布置效果图正在生成中，完成后会自动呈现' : '该消息已生成过布置效果图；需要新版本请在场景卡主动重新生成');
      return;
    }
    /* 方案/文案任务失败后的「重试」继续原任务类型、目标范围与禁止项（同任务同一套确认与保存流程） */
    if (it.allowScheme && onSchemeGen) {
      dismissedInterruptRef.current = lastUser.id;
      if (onSchemeGen(lastUser.content)) return;
    }
    if (it.allowTheme && onThemeGen) {
      dismissedInterruptRef.current = lastUser.id;
      if (onThemeGen(lastUser.content)) return;
    }
    if (it.allowCopies && onCopiesGen) {
      dismissedInterruptRef.current = lastUser.id;
      if (onCopiesGen(lastUser.content)) return;
    }
    const idx = chatLog.findIndex((m) => m.id === lastUser.id);
    void respond(chatLog.slice(0, idx + 1));
  };

  const send = async (text: string) => {
    const content = text.trim();
    /* 上传中 / 失败均不发送：等待成功或用户处理，杜绝丢图或纯文字掩盖 */
    if (venue.img && venue.img.status !== 'ok') return;
    const img = venue.readyUrl;
    /* 全局任务锁：任一 AI 任务（含生图）进行中禁发新消息（含生图入口），输入草稿保留 */
    if ((!content && !img) || streaming || taskLocked) {
      if (taskLocked && !streaming) toast.info(`${taskLabel ?? 'AI 任务'}，请稍候再发送～`);
      return;
    }

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: content || '（发送了一张场地照片）',
      ts: Date.now(),
      ...(img ? { imageUrl: img } : {}),
    };
    onChatLogAppend(userMsg);
    /* 新场地照片进入 scene：旧效果图作废（对应新场地重新生成） */
    if (img && onSceneImage) onSceneImage(img);

    /* 主动询问购买/场地时匹配资源参考 */
    setResourceHint(RESOURCE_HINT_RE.test(content) ? getMaterialMatches([content]).slice(0, 3) : null);

    setInput('');
    venue.clear();

    /* 动作意图分发（按动作分别识别允许/禁止，否定只否其就近修饰的对象）：
     * 「重新生成完整方案…不生成图片」→ 进入真实方案流程但不动生图；
     * 「只记条件/只讨论」→ 不进入任何生成分发，作为普通对话处理；
     * 对话与右侧按钮复用同一套操作、确认、任务与保存流程 */
    const intent = classifyUserIntent(content);
    const schemeDispatch = intent.allowScheme && !!onSchemeGen;
    const themeDispatch = intent.allowTheme && !!onThemeGen;
    const copiesDispatch = intent.allowCopies && !!onCopiesGen;
    const isSceneGenReq = intent.allowScene;
    /* 条件同步前置（分发与对话共用同一份最新状态）：用户明确给出的条件先写摘要，真实写入才有反馈；
     * 已确认的既有决定不静默覆盖（由 syncConditions 守卫），修改走调整确认 */
    const facts = extractExplicitFacts(content);
    if (onConditionSync && (facts.headcount || facts.budgetLimit || facts.otherNeeds || facts.region || facts.date || facts.duration)) {
      const written =
        onConditionSync({
          fields: [],
          headcount: facts.headcount,
          budgetLimit: facts.budgetLimit,
          budgetKind: facts.budgetKind,
          otherNeeds: facts.otherNeeds,
          region: facts.region,
          date: facts.date,
          duration: facts.duration,
        }) ?? [];
      if (written.length > 0) {
        const label = written.map((k) => FACT_LABEL[k] ?? k).join('、');
        if (schemeDispatch || isSceneGenReq) toast.info(`已将「${label}」同步到需求摘要`);
        else pendingSyncRef.current = written; /* 挂到本条回复的同步标签 */
      }
    }
    if (schemeDispatch) {
      if (onSchemeGen?.(content)) return;
    }
    /* 单独改主题请求：走主题草稿确认链路（新主题先待确认，确认才替换主题字段，其余模块不动），
     * 不再落入普通回复后把「建议主题」写进需求摘要（建议词类讨论仍走对话保持建议态） */
    if (themeDispatch) {
      if (onThemeGen?.(content)) return;
    }
    /* 单独文案请求（「生成文案但不要重新生成方案」）：走文案生成同一流程（任务锁/草稿确认/概述共用） */
    if (copiesDispatch) {
      if (onCopiesGen?.(content)) return;
    }
    if (isSceneGenReq) {
      const hasBefore = !!img || !!data.scene?.beforeUrl;
      if (!hasBefore) {
        const replyMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: `${nickname ? `亲爱的${nickname}，` : ''}我非常乐意为你生成逼真的场地布置效果图！\n\n为了能够严格锁定门窗、梁柱与真实机位结构，仅添加可移动活动软装，我们需要一张**原始场地照片**作为底图哦～\n\n你可以点击输入框左下角的 📎 上传场地照片，或者在左侧「场景布置」直接选用现成示例场地，我立刻为你施展魔法生成！`,
          ts: Date.now(),
        };
        onChatLogAppend(replyMsg);
        return;
      }

      if (data.scene?.genTask?.status === 'querying') {
        const replyMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: `${nickname ? `${nickname}，` : ''}场地布置效果图正在快马加鞭生成中（约需 1–2 分钟），请稍等片刻，生成完成后我会在对话中直接呈现给你哦～`,
          ts: Date.now(),
        };
        onChatLogAppend(replyMsg);
        return;
      }

      if (onTriggerSceneGen) {
        /* 启动提示由 Workbench triggerSceneFromAi 成功提交后单点写入（两条路径共用，防重复消息） */
        void onTriggerSceneGen().then((res) => {
          if (!res.ok) {
            toast.error(res.message || '生成未成功启动');
          }
        });
        return;
      }
    }

    await respond([...chatLog, userMsg]);
  };

  /* 当生图成功就绪时：向 chatLog 追加持久化消息卡片，永久沉淀在对话流中（不遮挡最新消息，切页/换场地不丢失） */
  useEffect(() => {
    if (!data.scene?.afterUrl || data.scene.isExample) return;
    const currentAfterUrl = data.scene.afterUrl;
    const exists = chatLog.some((m) => m.sceneCard?.afterUrl === currentAfterUrl);
    if (!exists) {
      onChatLogAppend({
        id: `scene-msg-${Date.now()}`,
        role: 'assistant',
        content: `✨ 场地布置效果图已为你生成就绪！我已经严格保留了场地的真实建筑结构与门窗透视，仅布置可移动软装物料。\n\n你可以在下方拖动中间的分割线实时查看场地布置前后的对比效果：`,
        sceneCard: {
          beforeUrl: data.scene.beforeUrl,
          afterUrl: currentAfterUrl,
          style: data.scene.lastReq?.style ?? data.scene.style,
          tags: data.scene.lastReq?.tags ?? data.scene.tags,
          density: data.scene.lastReq?.density ?? data.scene.density,
          materials: aiMaterials,
        },
        ts: Date.now(),
      });
    }
  }, [
    data.scene?.afterUrl,
    data.scene?.beforeUrl,
    data.scene?.isExample,
    chatLog,
    onChatLogAppend,
    aiMaterials,
    data.scene?.lastReq,
    data.scene?.style,
    data.scene?.tags,
    data.scene?.density,
  ]);

  /* 初始承接：项目首条用户消息（来自开始页描述或场地照片）自动获得 AI 回应。
   * 仅限新建进入（autoRespondEnabled）：刷新/重开后 chatLog 只剩用户消息时（历史回复丢失或生成中断），
   * 不自动再次请求——由未完成横幅提示用户手动继续，不静默重复扣调用。 */
useEffect(() => {
  if (!autoRespondEnabled || autoRespondedRef.current || streaming) return;
  /* 首条是 AI 招呼语 + 其次用户消息：只要末条是用户消息即承接回应（限新建进入，刷新不重复请求） */
  if (chatLog.length > 0 && chatLog[chatLog.length - 1].role === 'user') {
    autoRespondedRef.current = true;
    void respond(chatLog);
}
// eslint-disable-next-line react-hooks/exhaustive-deps
}, [chatLog]);

  return {
    input,
    setInput,
    streaming,
    streamText,
    error,
    visionWorking,
    resourceHint,
    detail,
    setDetail,
    syncedFields,
    dismissedInterruptRef,
    venue,
    chatLog,
    scrollRef,
    showJumpDown,
    onScroll,
    jumpToLatest,
    retryLast,
    send,
  };
}
