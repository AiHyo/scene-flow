import { INSPIRATIONS } from '@/data/inspiration';
import { matchPartnerCatalog } from '@/data/partnerCatalog';
import { ApiError, apiRequest, apiUrl, getAuthToken } from '@/lib/apiClient';
import { sendStreamRequest } from '@/lib/sse';
import type {
  AdjustCard,
  ChatMessage,
  Direction,
  InspirationEntry,
  ProjectData,
} from '@/types/types';

/**
 * AI 共策调用。提示词、需求摘要与模式指令全部由后端组装（backend/app/ai/），
 * 前端只发送数据：项目快照、用户话语、识图结果、选项，以及与本次话语匹配到的
 * 合作资源 / 灵感条目（结构化字段，由后端模板决定如何引用）。
 */
export type AiMode = 'chat' | 'directions' | 'theme' | 'scheme' | 'copies';

/** 候选方向字段级校验：字段超长/含协议分隔符/串列的直接丢弃，防止「方向名串入预算字段」类脏数据写入。
 * 用于结构化方向生成（/plan/directions）；对话里的「建议方向：」行由后端同一规则的 Python 版解析（chat_events.py） */
export function sanitizeDirection(d: unknown, genId: () => string): Direction | null {
  if (!d || typeof d !== 'object') return null;
  const x = d as Record<string, unknown>;
  const str = (v: unknown, max: number): string | null => {
    if (typeof v !== 'string') return null;
    const s = v.trim().replace(/\s*\n\s*/g, ' ');
    if (!s || s.length > max || /[|｜{}"]/ .test(s)) return null;
    return s;
  };
  const name = str(x.name, 12);
  const style = str(x.style, 8);
  if (!name || !style) return null;
  const note = str(x.note, 40) ?? '';
  const difficulty = str(x.difficulty, 6);
  const budgetLevel = str(x.budgetLevel, 6);
  const highlights = Array.isArray(x.highlights)
    ? x.highlights.filter((h): h is string => typeof h === 'string' && h.trim() !== '' && h.trim().length <= 12 && !h.includes('|')).slice(0, 3)
    : [];
  return { id: genId(), name, style, highlights, difficulty: difficulty ?? undefined, budgetLevel: budgetLevel ?? undefined, note };
}

/** 对话流在 [DONE] 前附带的结构化事件：后端解析完整回复得到（backend/app/ai/chat_events.py）。
 * 调整卡与候选方向只以它为准；流中断时没有事件，也就不出卡（绝不基于半截文本建卡）。 */
export interface ChatEvents {
  adjust: Omit<AdjustCard, 'status'> | null;
  directions: Direction[];
}

/** 事件帧的最小形状校验（后端已清洗字段；这里只防协议错位导致渲染崩溃） */
function toChatEvents(raw: unknown): ChatEvents | null {
  if (!raw || typeof raw !== 'object') return null;
  const x = raw as { adjust?: unknown; directions?: unknown };
  const a = x.adjust as Omit<AdjustCard, 'status'> | null | undefined;
  const adjust =
    a && typeof a === 'object' && typeof a.change === 'string' && a.plan && typeof a.plan === 'object'
      ? {
          ...a,
          affects: Array.isArray(a.affects) ? a.affects : [],
          keep: Array.isArray(a.keep) ? a.keep : [],
          pending: Array.isArray(a.pending) ? a.pending : [],
          manualWarn: Array.isArray(a.manualWarn) ? a.manualWarn : [],
        }
      : null;
  const directions = Array.isArray(x.directions)
    ? (x.directions as Direction[]).filter(
        (d) => !!d && typeof d === 'object' && typeof d.id === 'string' && typeof d.name === 'string' && typeof d.style === 'string'
      )
    : [];
  return { adjust, directions };
}

export interface AiChatResult {
  /** 流式聚合后的完整文本 */
  text: string;
  /** JSON 模式下解析出的结构（解析失败为 null） */
  json: unknown | null;
  /** chat 模式：流末尾的结构化事件（无调整卡/方向、或流中断时为 null） */
  events: ChatEvents | null;
}

/** 回复详略三档（只影响下次自由讨论表达详略，不改历史，不影响结构化任务完整输出） */
export type ReplyDetail = 'brief' | 'medium' | 'detailed';

/** 按当前诉求挑选少量相关灵感条目（≤3 条）：标题/标签/玩法命中才算相关；无命中返回空，不伪造来源 */
export function relevantInspirations(userText: string, limit = 3): InspirationEntry[] {
  const text = userText.trim();
  if (text.length < 2) return [];
  const words = [
    ...new Set(
      text
        .replace(/[，。！？、；：""''（）\s]/g, ' ')
        .split(/[\s/]+/)
        .filter((w) => w.length >= 2)
    ),
  ];
  const scored = INSPIRATIONS.map((e) => {
    let score = 0;
    const title = e.title;
    for (const w of words) {
      if (title.includes(w)) score += 3;
      if (e.tags.some((t) => t.includes(w) || w.includes(t))) score += 2;
      if (e.howTo.includes(w)) score += 1;
    }
    return { e, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.e);
}

/** 合作资源与灵感目录仍在前端（多个页面共用）：这里只做确定性匹配，把命中条目以结构化字段交给后端 */
function partnerHints(userText: string, region?: string | null) {
  return matchPartnerCatalog(userText, 3, region ?? undefined).map((r) => ({ name: r.name, use: r.use, scenes: r.scenes }));
}

function inspirationHints(userText: string) {
  return relevantInspirations(userText).map((e) => ({ title: e.title, howTo: e.howTo, format: e.format, needs: e.needs }));
}

/** 发给后端的项目快照：去掉与提示词无关的界面状态与大字段，控制请求体积（后端只使用最近 12 条有效对话） */
function projectSnapshot(project: ProjectData): ProjectData {
  const { ui: _ui, pendingConfirm: _pending, ...rest } = project;
  const chatLog: ChatMessage[] = (project.chatLog ?? []).slice(-40).map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    ts: m.ts,
    ...(m.imageUrl ? { imageUrl: m.imageUrl } : {}),
    ...(m.vision ? { vision: m.vision } : {}),
  }));
  return { ...rest, chatLog };
}

/** 调用 AI 策划：chat 为流式对话（文本逐段回调，调整卡/候选方向由后端解析后随流末事件返回），
 * 其余模式返回后端校验过的结构化结果。
 * vision 为独立图像理解服务对场地照片的真实识别结果。 */
export async function aiChat(
  mode: AiMode,
  project: ProjectData,
  userText: string,
  onChunk: (delta: string) => void,
  vision?: string,
  opts?: { detail?: ReplyDetail; nickname?: string | null; memOnly?: boolean; noScene?: boolean }
): Promise<AiChatResult> {
  const snapshot = projectSnapshot(project);

  if (mode !== 'chat') {
    const res = await apiRequest<{ mode: AiMode; data: unknown; promptVersion: string }>(`/api/v1/ai/plan/${mode}`, {
      method: 'POST',
      body: JSON.stringify({ project: snapshot, userText, nickname: opts?.nickname || undefined }),
    });
    return { text: JSON.stringify(res.data), json: res.data, events: null };
  }

  const region = (project.requirements?.region?.value as string | undefined) ?? null;
  let acc = '';
  let events: ChatEvents | null = null;
  await sendStreamRequest({
    functionUrl: apiUrl('/api/v1/ai/plan/chat'),
    requestBody: {
      project: snapshot,
      userText,
      vision: vision || undefined,
      detail: opts?.detail ?? 'medium',
      nickname: opts?.nickname || undefined,
      memOnly: !!opts?.memOnly,
      noScene: !!opts?.noScene,
      partnerHints: partnerHints(userText, region),
      inspirationHints: inspirationHints(userText),
    },
    authToken: getAuthToken(),
    onData: (data) => {
      if (data === '[DONE]') return;
      try {
        const parsed = JSON.parse(data);
        if (parsed && typeof parsed === 'object' && 'sceneflow' in parsed) {
          events = toChatEvents(parsed.sceneflow);
          return;
        }
        const chunk = parsed.choices?.[0]?.delta?.content ?? '';
        if (chunk) {
          acc += chunk;
          onChunk(chunk);
        }
      } catch {
        /* 跳过无法解析的帧 */
      }
    },
    onComplete: () => undefined,
  });

  /* 流正常结束但无任何内容：视为异常，避免空消息落库形成空白气泡 */
  if (!acc.trim()) {
    throw new Error('AI 未返回内容，请稍后重试');
  }
  return { text: acc, json: null, events };
}

/** 从正文里剥离调整建议围栏块（卡片渲染代替原文） */
export function stripAdjustBlock(text: string): string {
  return text.replace(/```调整建议\s*\n[\s\S]*?```/g, '').trimEnd();
}


/** AI 调用错误分类：把 HTTP 状态/网关报文转成用户可理解的说法，并给出是否可重试的提示。
 * 限流（429/rate limit）不自动重试、不追加收费调用——只提示用户手动重试与等待时间 */
export interface AiErrorInfo {
  kind: 'rate-limit' | 'network' | 'other';
  userMessage: string;
  /** 明确的等待提示（限流返回 retry after 时提取，无则按经验值） */
  waitHint?: string;
}
export function classifyAiError(e: unknown): AiErrorInfo {
  /* 后端统一错误体：按状态码判断（429 带 retryAfter 秒数；502 structured_output_invalid 为模型输出格式问题） */
  if (e instanceof ApiError) {
    if (e.status === 429) {
      const ra = typeof e.body?.retryAfter === 'number' ? e.body.retryAfter : null;
      const wait = ra == null ? '约 1 分钟' : ra >= 120 ? `约 ${Math.ceil(ra / 60)} 分钟` : `${ra} 秒`;
      return {
        kind: 'rate-limit',
        userMessage: e.message || 'AI 调用过于频繁',
        waitHint: `建议等待 ${wait} 后再点击重试；本次操作与输入已保留，不会自动重试`,
      };
    }
    if (e.body?.code === 'structured_output_invalid') {
      return { kind: 'other', userMessage: 'AI 返回的内容格式不正确', waitHint: '可点击重试本操作；本次操作与输入已保留' };
    }
  }
  const msg = e instanceof Error ? e.message : String(e ?? '');
  const rl = /(?:429|rate.?limit|tpm_|rpm_|qps|too many requests)/i.exec(msg);
  if (rl) {
    const ra = /retry.?after\s*[:=]?\s*(\d+)\s*(s|sec|seconds)?/i.exec(msg);
    const wait = ra ? `${ra[1]} 秒` : '约 1 分钟';
    return {
      kind: 'rate-limit',
      userMessage: 'AI 服务当前繁忙（请求限流）',
      waitHint: `建议等待 ${wait} 后再点击重试；本次操作与输入已保留，不会自动重试`,
    };
  }
  if (/HTTP|network|fetch|Failed to fetch|timeout|ECONN|网络/i.test(msg)) {
    return { kind: 'network', userMessage: '网络或 AI 服务连接失败', waitHint: '可稍后点击重试；本次操作与输入已保留' };
  }
  return { kind: 'other', userMessage: 'AI 服务返回异常', waitHint: '可点击重试本操作；本次操作与输入已保留' };
}
