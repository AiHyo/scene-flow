import { knownTotal, unpricedItems } from '@/services/budgetMath';
import { deriveTimeRange, fixCopiesTimeRange, isUnknownReqValue, sanitizeCopiesDates, sanitizeCopiesFacts } from '@/services/deliverables';
import { missingConditions } from '@/services/factsMerge';
import { ensureIds } from '@/services/normalize';
import { fitScheduleDur, parseDurToMin, scheduleRange, syncCopiesTimes } from '@/services/scheduleCheck';
import type { BudgetItem, ProjectData, ScheduleItem } from '@/types/types';

/** 完整方案生成的模型输出（只取会写入成果的字段） */
export type SchemeJson = {
  theme?: ProjectData['theme'];
  schedule?: ScheduleItem[];
  budgetItems?: BudgetItem[];
  materials?: ProjectData['materials'];
  tasks?: ProjectData['tasks'];
  copies?: ProjectData['copies'];
};

/* 时长硬约束程序化校验（提交前，非仅提示词）：对话明确的时长从需求摘要携带，
 * 流程总时长超出 → 比例压缩重排（起止连续、不编造日期/场地）；压不动 → 如实说明需用户取舍 */
export function fitSchemeDuration(input: ScheduleItem[], durText: string): { schedule: ScheduleItem[]; durNote: string[] } {
  let schedule = input;
  const durNote: string[] = [];
  const dm = /(?:活动|全程|整场)[^。；，\n]*?(\d+(?:\.\d+)?)\s*(?:个?小时|分钟)/.exec(durText);
  const targetMin = dm?.[0] ? parseDurToMin(dm[0]) : null;
  if (targetMin != null && schedule.length > 0) {
    const fit = fitScheduleDur(schedule, targetMin);
    if (fit.needAsk) {
      durNote.push(`流程环节总时长超出了「${dm?.[0] ?? ""}」的明确要求且存在刚性环节（单环节已无法再压缩），已保留生成结果但需要你取舍：可减少环节、合并内容或告诉我调整时长要求～`);
    } else if (fit.changed) {
      schedule = fit.items as typeof schedule;
      durNote.push(`流程总时长已按你的明确时长「${dm?.[0] ?? ""}」程序收敛：各环节时长与起止时间已按比例重排，未延长你的要求。`);
    }
  }
  return { schedule, durNote };
}

/** 完整方案里的文案：先做时长/起止时间程序同步（与流程同一数据源），再做事实校验与未定日期擦除；
 * 模型没给文案时保留现有文案 */
export function finalizeSchemeCopies(copies: ProjectData['copies'] | undefined, schedule: ScheduleItem[], now: ProjectData): ProjectData['copies'] {
  /* 流程实际区间（首环节开始→末环节结束）：主题说明/文案时间共用同一数据源 */
  const rng = scheduleRange(schedule);
  const syncCopiesTime = (cc: ProjectData['copies']) => {
    if (!cc || !rng) return cc;
    return {
      ...cc,
      invite: syncCopiesTimes(cc.invite, rng.start, rng.end, rng.totalMin),
      hosting: cc.hosting ? syncCopiesTimes(cc.hosting, rng.start, rng.end, rng.totalMin) : cc.hosting,
    };
  };
  if (!copies) return now.copies ?? {};
  const synced = syncCopiesTime(copies);
  let outCopies = synced;
  const fr = sanitizeCopiesFacts(outCopies, {
    confirmedSpots: [],
    readyMaterialNames: (now.materials ?? []).filter((m) => m.ready).map((m) => m.name ?? ''),
    requirementNeeds: (now.requirements?.otherNeeds as string | undefined) ?? '',
  });
  if (fr.fixes.length > 0) outCopies = { ...outCopies, invite: fr.invite, hosting: fr.hosting, onsite: fr.onsite };
  /* 日期未定：擦除编造的相对/具体日期（「下周日」→「日期待定」），与需求摘要同一未知判定 */
  const dateUnknown = isUnknownReqValue(now.requirements?.date);
  const fd = sanitizeCopiesDates(outCopies, dateUnknown);
  if (fd.fixed) outCopies = { ...outCopies, invite: fd.invite, hosting: fd.hosting, onsite: fd.onsite };
  return outCopies;
}

/** 会话内方案概览：按实际写入的数据组织六类成果（主题理由/流程/费用物料重点/任务/文案/待确认），不只报条数 */
export function buildSchemeOverview({
  selectedName,
  parsed,
  schedule,
  budgetItems,
  materials,
  tasks,
  now,
}: {
  selectedName: string;
  parsed: Pick<SchemeJson, 'theme' | 'copies'>;
  schedule: ScheduleItem[];
  budgetItems: BudgetItem[];
  materials: NonNullable<ProjectData['materials']>;
  tasks: NonNullable<ProjectData['tasks']>;
  now: ProjectData;
}): string {
  /* 提取核心巧思简析与整体方案概览，增强伙伴感 */
  const themeHighlight = parsed.theme?.slogan || parsed.theme?.highlights?.[0] || '注重现场温情互动与氛围沉浸';
  const scheduleSummary = schedule.length > 0 ? `流程从「${schedule[0].name}」到「${schedule[schedule.length - 1].name}」递进展开` : '';
  const schemeInsight = `这套方案以「${parsed.theme?.name || selectedName}」为主线，${themeHighlight}；${scheduleSummary}，既有清晰仪式感，又给伙伴们留足了自由交流的热络氛围。`;

  const flowLine = schedule.slice(0, 5).map((it) => `${it.time ?? ''} ${it.name}`.trim()).join(' → ');
  const knownSum = knownTotal(budgetItems);
  const unpriced = unpricedItems(budgetItems);
  const topFees = [...budgetItems].sort((a, b) => (b.qty ?? 0) * (b.unitPrice ?? 0) - (a.qty ?? 0) * (a.unitPrice ?? 0)).slice(0, 3).map((it) => it.name);
  const budgetLine =
    budgetItems.length > 0
      ? `已知合计 ¥${knownSum.toLocaleString('zh-CN')}${topFees.length > 0 ? `（大头是${topFees.join('、')}）` : ''}${unpriced.length > 0 ? `，另有 ${unpriced.length} 项待询价未计入` : ''}`
      : '费用清单这次没有生成（保持原有明细）';
  const matReady = materials.filter((m) => m.ready).length;
  /* 物料/任务带实际重点（前几项名称），让用户不逐卡翻看也知道安排了什么 */
  const matNames = materials.slice(0, 3).map((m) => m.name).filter(Boolean);
  const matLine =
    materials.length > 0
      ? `${materials.length} 项物料（${matReady} 项已就绪）${matNames.length > 0 ? `，如${matNames.join('、')}${materials.length > 3 ? '等' : ''}` : ''}`
      : '物料清单这次没有生成（保持原有清单）';
  const taskNames = tasks.slice(0, 3).map((t) => t.name).filter(Boolean);
  const taskLine =
    tasks.length > 0
      ? `${tasks.length} 项准备任务${taskNames.length > 0 ? `（${taskNames.join('、')}${tasks.length > 3 ? '等' : ''}）` : ''}${tasks.some((t) => t.deadline) ? `，最近的截止是「${tasks.filter((t) => t.deadline).map((t) => t.deadline).sort()[0]}」` : ''}`
      : '任务清单这次没有生成（保持原有任务）';
  const copyLine = parsed.copies?.invite ? '邀请函/主持词/现场指引都已写好，可直接复制使用' : '文案这次没有生成（保持原有文案）';
  /* 基于写入后的最新条件计算（不读闭包里的 suppMissing：补条件弹窗刚写入的地区会被误列为待确认） */
  const stillMissing = missingConditions(now.requirements, now.budget);
  const pendingLine = stillMissing.length > 0 ? `尚待确认：${stillMissing.map((k) => (k === 'headcount' ? '人数' : k === 'region' ? '地区' : k === 'budget' ? '预算' : '日期')).join('、')}（影响数量与价格的部分已标注待定）` : '关键条件已齐；如需微调随时告诉我';
  return `我按「${selectedName}」方向整理好完整方案啦！✨\n\n🎯 **活动主线**：${schemeInsight}\n\n🕐 **主要流程**：${flowLine}${schedule.length > 5 ? ' → …' : ''}\n\n💰 **费用**：${budgetLine}\n\n📦 **物料**：${matLine}\n\n✅ **任务**：${taskLine}\n\n✉️ **文案**：${copyLine}\n\n⏳ ${pendingLine}\n\n全部内容已写入「活动方案」，点击下方查看即可核对与编辑；想调整任何细节（比如只改某个环节时间），我们继续聊～`;
}

/**
 * 完整方案返回后的写入内容与会话消息（纯计算，调用方负责 patch / 消息 / toast）。
 * now 必须是生成返回后读到的最新项目状态（getLatestData），不是发起请求时的快照：
 * 生成约 1–2 分钟，期间预算上限等仍可编辑。
 */
export function buildSchemeResult(
  parsed: SchemeJson,
  now: ProjectData,
  selectedName: string
): { patch: Partial<ProjectData>; durNote: string[]; overview: string } {
  /* 列表条目写入边界统一补稳定唯一 id：AI 输出不保证 id，缺失/重复会导致单项编辑串改 */
  const { schedule, durNote } = fitSchemeDuration(ensureIds(parsed.schedule), now.requirements?.otherNeeds ?? '');
  const budgetItems = ensureIds(parsed.budgetItems);
  const materials = ensureIds(parsed.materials);
  const tasks = ensureIds(parsed.tasks);
  const patch: Partial<ProjectData> = {
    theme: parsed.theme ?? now.theme,
    schedule,
    budget: { limit: now.budget?.limit ?? null, items: budgetItems.length > 0 ? budgetItems : (now.budget?.items ?? []) },
    materials: materials.length > 0 ? materials : (now.materials ?? []),
    tasks: tasks.length > 0 ? tasks : (now.tasks ?? []),
    copies: finalizeSchemeCopies(parsed.copies, schedule, now),
  };
  const overview = buildSchemeOverview({ selectedName, parsed, schedule, budgetItems, materials, tasks, now });
  return { patch, durNote, overview };
}

/**
 * 单独生成文案返回后的新文案与内容概述（纯计算，调用方决定直接写入还是作为待确认草稿）。
 * 返回 null：模型输出不是文案格式（没有邀请函也没有主持词）。
 */
export function buildCopiesResult(
  parsed: ProjectData['copies'] | null,
  data: ProjectData
): { newCopies: NonNullable<ProjectData['copies']>; brief: string } | null {
  if (!(parsed?.invite || parsed?.hosting)) return null;
  /* 保存前可确定矛盾检查：文案时间区间与流程推导不一致时以流程推导修正（如末项 16:00+10 分钟=16:10，
   * 邀请函写 13:45—16:00 → 修正为 13:45—16:10），不把可核对的时间矛盾存进成果 */
  const tr = deriveTimeRange(data.schedule);
  const fixedRes = fixCopiesTimeRange({ invite: parsed.invite, hosting: parsed.hosting }, tr);
  /* 生成后可核对状态校验：无场地照片的方位、未就绪物料的「已备好」、无依据的步行时间、
   * 「保证有」选址要求——逐句定点改待确认措辞，不动正常创意；ctx 只来自已确认数据，不读旧草稿 */
  const factRes = sanitizeCopiesFacts(
    { invite: fixedRes.invite || parsed.invite, hosting: fixedRes.hosting || parsed.hosting, onsite: parsed.onsite ?? [] },
    {
      /* 已采纳布置位置（用户确认过的位置表述）：场地照片不在此列——有照片只代表有参考图 */
      confirmedSpots: [],
      readyMaterialNames: (data.materials ?? []).filter((m) => m.ready).map((m) => m.name ?? ''),
      allMaterialNames: (data.materials ?? []).map((m) => m.name ?? ''),
      requirementNeeds: (data.requirements?.otherNeeds as string | undefined) ?? '',
    }
  );
  const newCopies = { ...data.copies, ...parsed, invite: factRes.invite || parsed.invite, hosting: factRes.hosting || parsed.hosting, onsite: factRes.onsite };
  const timeNote =
    fixedRes.fixed && tr
      ? `；文案中的时间已按流程表推导修正为 ${tr.start}—${tr.end}${tr.crossDay ? '（跨日，次日结束）' : ''}`
      : '';
  /* 内容概述：不只汇报成功，给出实际写了什么（邀请函主旨/主持词变化/指引用途） */
  const inviteBrief = parsed.invite?.trim().replace(/\s+/g, ' ').slice(0, 46);
  const hostingBrief = parsed.hosting?.trim().replace(/\s+/g, ' ').slice(0, 46);
  const onsiteCount = (parsed.onsite ?? []).filter((l) => l?.trim()).length;
  const brief = [
    inviteBrief ? `邀请函围绕「${inviteBrief}」展开` : '',
    hostingBrief ? `主持词改为「${hostingBrief}」的开场脉络` : '',
    onsiteCount > 0 ? `现场指引 ${onsiteCount} 条（签到、动线与注意事项）` : '',
  ]
    .filter(Boolean)
    .join('；') + timeNote + (factRes.fixes.length > 0 ? `；${factRes.fixes.join('；')}` : '');
  return { newCopies, brief };
}
