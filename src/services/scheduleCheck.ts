/** 方案时长一致性程序化校验：在提交结果前用结构化流程核对总时长，
 * 而不是仅靠提示词约束。原则：
 * - 用户明确时长（如「活动2小时」）存在 → 流程环节总时长不得超过；
 * - 超出时优先均匀压缩环节时长（不编造、不静默延长、不动名称/备注），
 *   压缩后仍超（存在无法压缩的刚性环节）→ 返回 needAsk=true 由用户取舍；
 * - 起止时间从首环节开始时间起按时长顺序推导，末环节结束=首环节开始+总时长；
 * - 个人时长类亮点/说明的口径由调用方对人数与流程统一（本模块只管流程）。 */

export interface ScheduleDurItem {
  name?: string;
  time?: string;
  duration?: string;
}

/** 「30 分钟」「1 小时」「1.5 小时」「90分钟」「2h」→ 分钟数 */
export function parseDurToMin(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const s = String(raw).trim();
  let m = /(\d+(?:\.\d+)?)\s*(?:个?小时|小时|h|H)/.exec(s);
  if (m) {
    const h = Number(m[1]);
    let total = h * 60;
    const rest = s.slice(m.index + m[0].length);
    const mm = /(\d+)\s*分/.exec(rest);
    if (mm) total += Number(mm[1]);
    return Number.isFinite(total) ? total : null;
  }
  m = /(\d+(?:\.\d+)?)\s*分/.exec(s);
  if (m) return Number(m[1]);
  if (/^(?:半天|一?个下午|一?个晚上)/.test(s)) return null; /* 粗略表述不硬算 */
  return null;
}

/** 「14:00」→ 分钟数 */
function hhmmToMin(t: string | null | undefined): number | null {
  if (!t) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

/** 「14:05」格式化 */
function minToHHmm(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/**
 * 把流程总时长收敛到目标时长（分钟）内。
 * - 未超（含未解析出任何时长/目标未知）→ 原样返回（unknown/缺失时长环节不动，不编造）；
 * - 超出 → 按各环节时长比例压缩（有解析时长的环节），重排 time 使起止连续一致；
 * - 单环节压到 5 分钟仍超 → needAsk（刚性内容过多，须用户取舍，不静默延长）。
 */
export function fitScheduleDur<T extends ScheduleDurItem>(items: T[], targetMin: number | null): { items: T[]; changed: boolean; needAsk: boolean; totalMin: number } {
  if (targetMin == null || targetMin <= 0 || items.length === 0) return { items, changed: false, needAsk: false, totalMin: NaN };
  const durs: Array<number | null> = items.map((it) => parseDurToMin(it.duration));
  const known = durs.filter((d): d is number => d != null && d > 0);
  if (known.length === 0) return { items, changed: false, needAsk: false, totalMin: NaN };
  let total = 0;
  for (const d of durs) total += d ?? 0;
  if (total <= targetMin) return { items, changed: false, needAsk: false, totalMin: total };
  /* 比例压缩：仅按已知时长环节按比例分摊目标时长（保底 5 分钟） */
  const scale = targetMin / total;
  const newDurs: Array<number | null> = durs.map((d) => (d == null ? null : Math.max(5, Math.round(d * scale))));
  let newTotal = 0;
  for (const d of newDurs) newTotal += d ?? 0;
  /* 保底抬升后仍超：从最长环节继续扣减（不低于5） */
  let guard = 0;
  while (newTotal > targetMin && guard < 100) {
    let maxI = -1;
    let maxV = 4;
    for (let i = 0; i < newDurs.length; i++) {
      if (newDurs[i] != null && newDurs[i]! > maxV) {
        maxV = newDurs[i]!;
        maxI = i;
      }
    }
    if (maxI < 0) break;
    newDurs[maxI] = Math.max(5, newDurs[maxI]! - 1);
    newTotal = 0;
    for (const d of newDurs) newTotal += d ?? 0;
    guard++;
  }
  if (newTotal > targetMin) return { items, changed: false, needAsk: true, totalMin: newTotal };
  /* 重排 time：保持首环节开始时间不变（无有效开始时间用 14:00 默认起点，不伪造具体日期） */
  let start = hhmmToMin(items.find((it) => it.time)?.time) ?? 14 * 60;
  const out = items.map((it, i) => {
    const d = newDurs[i];
    if (d == null) return { ...it, time: it.time ?? '' };
    const next = { ...it, time: minToHHmm(start), duration: d >= 60 ? `${d % 60 === 0 ? d / 60 : (d / 60).toFixed(1)} 小时` : `${d} 分钟` };
    start += d;
    return next;
  });
  return { items: out, changed: true, needAsk: false, totalMin: newTotal };
}

/** 文案中的起止时间与总时长同步：把「HH:mm–HH:mm」「HH:mm至HH:mm」「HH:mm—HH:mm」
 * 范围与「X小时/X分钟」总时长表述改写为结构化流程推导出的实际区间（同一数据源） */
export function syncCopiesTimes(text: string | null | undefined, startHHmm: string, endHHmm: string, totalMin: number): string {
  if (!text) return text ?? '';
  let out = text;
  /* 起止区间（含全角破折/波浪线） */
  out = out.replace(/(\d{1,2}:\d{2})\s*[–—~〜至到-]\s*(\d{1,2}:\d{2})/g, `${startHHmm}–${endHHmm}`);
  /* 总时长表述（仅当程序值可靠） */
  if (Number.isFinite(totalMin) && totalMin > 0) {
    const label = totalMin % 60 === 0 ? `${totalMin / 60} 小时` : `${totalMin} 分钟`;
    out = out.replace(/约?\s*(?:半天|[一二三四五六七八九十\d.]+\s*(?:个?小时|小时|分钟))\s*(?:的时长|左右)?/g, (m0) => (/(?:半天)/.test(m0) ? m0 : label));
    /* 个人时长口径同步（缺陷修复）：「每人 6 分钟」「5 人每人 6 分钟」等表述若与环节实际时长矛盾
     * （如环节 29 分钟却写每人 6 分钟），按环节时长/人数改写为一致口径，不保留编造数字 */
    out = out.replace(
      /(\d+)\s*人\s*(?:每人|各|每人人?手)?\s*(\d+)\s*分钟/g,
      (m0, nStr, perStr) => {
        const n = Number(nStr);
        const per = Number(perStr);
        if (!Number.isFinite(n) || !Number.isFinite(per) || n <= 0 || per <= 0) return m0;
        if (n * per === totalMin) return m0; /* 已一致，不动 */
        /* 以环节实际总时长为准重写：人数保留，每人时长=总时长/人数（保留 1 位小数去尾 0） */
        const newPer = totalMin / n;
        const perLabel = Number.isInteger(newPer) ? String(newPer) : newPer.toFixed(1).replace(/\.0$/, '');
        return `${nStr} 人每人 ${perLabel} 分钟`;
      }
    );
    out = out.replace(
      /每人\s*(\d+)\s*分钟/g,
      (m0, perStr) => {
        const per = Number(perStr);
        if (!Number.isFinite(per) || per <= 0) return m0;
        return m0; /* 单独「每人 X 分钟」无人数基准：不编造人数，保留原文（上条已覆盖 N人每人） */
      }
    );
  }
  return out;
}

/** 计算流程实际区间（首环节 time+duration 连续推到末环节结束），供文案/主题说明共用 */
export function scheduleRange<T extends ScheduleDurItem>(items: T[]): { start: string; end: string; totalMin: number } | null {
  const first = items.find((it) => it.time && hhmmToMin(it.time) != null);
  if (!first) return null;
  let cur = hhmmToMin(first.time) as number;
  const start = cur;
  let total = 0;
  for (const it of items) {
    const d = parseDurToMin(it.duration);
    if (d != null && d > 0) {
      total += d;
      cur += d;
    }
  }
  if (total <= 0) return null;
  return { start: minToHHmm(start), end: minToHHmm(cur), totalMin: total };
}

/** 用户明确的活动总时长（「活动全程2小时」「整场 90 分钟」）：方案生成与调整卡校验共用同一提取。
 * 来源为需求摘要的「其他需求」（对话里说的时长由 factsMerge 并入该字段）。 */
export function explicitDurationTarget(text: string | null | undefined): { label: string; minutes: number } | null {
  const dm = /(?:活动|全程|整场)[^。；，\n]*?(\d+(?:\.\d+)?)\s*(?:个?小时|分钟)/.exec(text ?? '');
  if (!dm) return null;
  const minutes = parseDurToMin(dm[0]);
  return minutes != null ? { label: dm[0], minutes } : null;
}

/** 环节开始时间（「14:00」「14:00-14:30」「9：30」取开头）→ 分钟数；无法识别为 null */
function startMin(t: string | null | undefined): number | null {
  const m = /^(\d{1,2})[:：](\d{2})/.exec((t ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h > 23 || mi > 59 ? null : h * 60 + mi;
}

function durLabel(min: number): string {
  if (min < 60) return `${min} 分钟`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return rest === 0 ? `${h} 小时` : `${h} 小时 ${rest} 分钟`;
}

type CheckItem = ScheduleDurItem & { id?: string };

/** 按开始时间稳定排序；无可识别时间的环节保持原相对顺序排在末尾 */
export function sortByStartTime<T extends CheckItem>(items: T[]): T[] {
  const timed = items.filter((it) => startMin(it.time) != null);
  const untimed = items.filter((it) => startMin(it.time) == null);
  return [...timed.sort((a, b) => (startMin(a.time) as number) - (startMin(b.time) as number)), ...untimed];
}

/** 排序后相邻且时间重叠的环节对：前一环节开始 + 时长 > 后一环节开始，或同一时刻开始 */
function overlapPairs<T extends CheckItem>(sorted: T[]): Array<{ a: T; b: T; sa: number; sb: number; dur: number | null }> {
  const out: Array<{ a: T; b: T; sa: number; sb: number; dur: number | null }> = [];
  for (let i = 0; i + 1 < sorted.length; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    const sa = startMin(a.time);
    const sb = startMin(b.time);
    if (sa == null || sb == null) continue;
    const dur = parseDurToMin(a.duration);
    if (sa === sb || (dur != null && dur > 0 && sa + dur > sb)) out.push({ a, b, sa, sb, dur });
  }
  return out;
}

const itemKey = (it: CheckItem) => it.id || it.name || '';
const pairKey = (a: CheckItem, b: CheckItem) => `${itemKey(a)}\u0000${itemKey(b)}`;

/**
 * 调整卡改动流程后的程序化校验（卡片确认前的预览与实际写入走同一函数，保证「卡片展示 = 实际写入」）：
 * - 按开始时间重排（新增环节不再一律追加到末尾）；
 * - 新增环节缺时长 / 缺开始时间（只能排在末尾）、调整后新出现的相邻时间重叠、总时长超出用户明确时长 → 返回待确认说明。
 * 不自动压缩或改时间（那是方案生成的职责），只如实提示，不阻止应用。
 * prev 与 next 的条目以 id（缺失时用名称）对应：prev 里没有的就是本次新增。
 */
export function checkScheduleAfterAdjust<T extends CheckItem>(
  prev: T[],
  next: T[],
  target: { label: string; minutes: number } | null
): { items: T[]; notes: string[] } {
  const items = sortByStartTime(next);
  const notes: string[] = [];
  const prevKeys = new Set(prev.map(itemKey));
  const anyTimed = items.some((it) => startMin(it.time) != null);
  for (const it of items) {
    if (prevKeys.has(itemKey(it))) continue;
    const d = parseDurToMin(it.duration);
    const noDur = d == null || d <= 0;
    /* 没有可识别开始时间的新增环节只能排在末尾：如实告诉用户，避免「卡片说排进流程、实际在最后」 */
    const noStart = anyTimed && startMin(it.time) == null;
    const name = it.name ?? '';
    if (noStart) notes.push(`新增环节「${name}」开始时间${noDur ? '和时长' : ''}待定，暂排在流程末尾`);
    else if (noDur) notes.push(`新增环节「${name}」时长待定`);
  }
  /* 调整前就重叠的相邻对不重复提示（不是本次调整造成的） */
  const before = new Set(overlapPairs(sortByStartTime(prev)).map(({ a, b }) => pairKey(a, b)));
  for (const { a, b, sa, sb, dur } of overlapPairs(items)) {
    if (before.has(pairKey(a, b))) continue;
    /* 时间按解析出的开始时刻展示（「14:00-14:30」「9：30」统一成 HH:mm），避免「14:00-14:30 起 30 分钟」 */
    const span = dur != null && dur > 0 ? `${minToHHmm(sa)} 起 ${durLabel(dur)}` : `${minToHHmm(sa)} 开始`;
    notes.push(`「${a.name ?? ''}」（${span}）与「${b.name ?? ''}」（${minToHHmm(sb)} 开始）时间重叠`);
  }
  if (target && target.minutes > 0) {
    let total = 0;
    for (const it of items) {
      const d = parseDurToMin(it.duration);
      if (d != null && d > 0) total += d;
    }
    if (total > target.minutes) {
      notes.push(`调整后流程总时长约 ${durLabel(total)}，超过「${target.label}」的明确要求，需要你取舍（缩短或删减环节）`);
    }
  }
  return { items, notes };
}
