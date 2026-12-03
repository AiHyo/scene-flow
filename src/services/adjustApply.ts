import { applySchedulePatch, checkOrig, locateKey, normName, normTime } from '@/services/adjustPatch';
import { extractScope, type ScopeModule } from '@/services/facts';
import { ensureIds } from '@/services/normalize';
import { checkScheduleAfterAdjust, explicitDurationTarget } from '@/services/scheduleCheck';
import { normalizeTags } from '@/services/sceneTags';
import type { AdjustCard, ProjectData, ScheduleItem } from '@/types/types';

/** 调整卡写入结果（Workbench onAdjust 的返回形状） */
export type AdjustResult = {
  ok: boolean;
  modules: Array<'plan' | 'scene' | 'budget'>;
  failed?: string[];
  undoneFields?: string[];
  /** 流程校验提示（缺时长 / 重叠 / 超总时长）：写入卡片「尚需确认」，与确认前预览同源 */
  notes?: string[];
};

/** computeAdjust 的纯计算结果：result = 不写入、直接返回给调用方；否则为待持久化的新数据 */
export type AdjustOutcome =
  | { result: AdjustResult }
  | {
      nextData: ProjectData;
      modules: Array<'plan' | 'scene' | 'budget'>;
      failed: string[];
      undoneFields: string[];
      /** 流程校验提示；undefined 表示本次没有处理流程（重试只跑其他模块时保留卡片原提示） */
      notes?: string[];
    };

/* ---- 调整卡写入辅助（组件内纯函数，闭包无状态） ---- */
/** 旧配色冲突清理：旧色词→新色词逐词一一映射替换（不再全部替换成同一个主词），
 * 再折叠相邻重复（防「浅蓝与浅蓝」），只动颜色词不重写整句 */
export const OLD_COLOR_WORDS = ['海盐蓝', '克莱因蓝', '雾霾蓝', '藏蓝', '宝蓝', '天蓝', '浅蓝', '深蓝', '蓝色系', '蓝调', '薄荷绿', '牛油果绿', '墨绿', '绿色系', '香槟金', '金色系', '珊瑚粉', '粉色系', '紫色系', '酒红', '红色系', '暖橙', '橙色系', '奶油白', '米白', '纯白', '月白', '黑色系', '高级灰'];
export const syncColorWords = (
  src: { theme?: ProjectData['theme']; copies?: ProjectData['copies']; scene?: ProjectData['scene'] },
  newColor: string
): { theme: ProjectData['theme']; copies: ProjectData['copies']; scene: ProjectData['scene'] } => {
  const newWords = newColor
    .split(/[与和/、,，\s]+/)
    .map((x) => x.trim())
    .filter((x) => x.length >= 2);
  /* 找出正文中实际出现的旧色词（按词表顺序），与新旧词按出现顺序一一映射 */
  const replaceIn = (text: string): string => {
    if (newWords.length === 0) return text;
    const found = OLD_COLOR_WORDS.filter((w) => text.includes(w) && !newColor.includes(w));
    if (found.length === 0) return text;
    let out = text;
    found.forEach((w, i) => {
      const to = newWords[i % newWords.length];
      out = out.split(w).join(to);
    });
    /* 折叠替换产生的相邻重复（如「浅蓝与浅蓝」→「浅蓝」） */
    for (const w of new Set(newWords)) {
      out = out.replace(new RegExp(`${w}\\s*[与和、]\\s*${w}`, 'g'), w);
    }
    return out;
  };
  let theme = src.theme;
  if (theme?.highlights) {
    const hl = theme.highlights.map((h) => (typeof h === 'string' ? replaceIn(h) : h));
    if (hl.some((h, i) => h !== theme?.highlights?.[i])) theme = { ...theme, highlights: hl };
  }
  /* 场景主题（scene.style）同步替换同款旧色词：配色调整「视觉风格/活动亮点/场景主题」三处一次落地；
   * scene.extra（布置补充说明）不自动扩展——除非用户本次点名范围包含场景模块外的明确要求 */
  let scene = src.scene;
  if (scene && typeof scene.style === 'string' && scene.style) {
    const v = replaceIn(scene.style);
    if (v !== scene.style) scene = { ...scene, style: v };
  }
  let copies = src.copies;
  if (copies) {
    const next: typeof copies = { ...copies };
    let touched = false;
    if (typeof copies.invite === 'string' && copies.invite) {
      const v = replaceIn(copies.invite);
      if (v !== copies.invite) { next.invite = v; touched = true; }
    }
    if (typeof copies.hosting === 'string' && copies.hosting) {
      const v = replaceIn(copies.hosting);
      if (v !== copies.hosting) { next.hosting = v; touched = true; }
    }
    if (Array.isArray(copies.onsite)) {
      const arr = copies.onsite.map((x) => (typeof x === 'string' ? replaceIn(x) : x));
      if (arr.some((x, i) => x !== copies?.onsite?.[i])) { next.onsite = arr; touched = true; }
    }
    if (touched) copies = next;
  }
  return { theme, copies, scene };
};
/** 未完成字段清单：本次应处理但没落地的部分（重试只跑这些；已落地的不重复执行） */
export const collectUndone = (
  plan: AdjustCard['plan'],
  failed: string[],
  modules: Array<'plan' | 'scene' | 'budget'>
): string[] => {
  const undone: string[] = [];
  const failedSome = (kw: string) => failed.some((f) => f.includes(kw));
  if ((plan.schedulePatch || plan.scheduleAdd || plan.scheduleRemoveNames) && failedSome('环节')) undone.push('schedule');
  if ((plan.budgetRemoveNames || plan.budgetAdd) && failedSome('费用项')) undone.push('budget');
  if ((plan.materialsAdd || plan.materialsRemoveNames) && failedSome('物料')) undone.push('materials');
  /* 无任何模块落地且 plan 有内容：全部未完成 */
  if (modules.length === 0) {
    if (plan.visualTheme) undone.push('visualTheme');
    if (plan.theme) undone.push('theme');
    if (plan.schedulePatch || plan.scheduleAdd || plan.scheduleRemoveNames) undone.push('schedule');
    if (plan.budgetAdd || plan.budgetRemoveNames) undone.push('budget');
    if (plan.materialsAdd || plan.materialsRemoveNames) undone.push('materials');
    if (plan.sceneTags || plan.sceneStyle !== undefined || plan.sceneExtra !== undefined) undone.push('scene');
  }
  return [...new Set(undone)];
};
/** 范围校验：用户明确「只改 X，其余不变」时，补丁越界模块整体拒绝（不静默改已确认范围） */
export const SCOPE_LABEL: Record<ScopeModule, string> = {
  schedule: '流程',
  budget: '费用',
  materials: '物料',
  scene: '布置要求',
  theme: '主题',
  visualTheme: '配色',
  conditions: '条件',
  copies: '文案',
  tasks: '任务',
};

const hasSchedulePlan = (plan: AdjustCard['plan']) => !!(plan.schedulePatch || plan.scheduleAdd || plan.scheduleRemoveNames);

/**
 * 流程部分的写入计算（computeAdjust 与卡片预览 adjustScheduleNotes 共用）：
 * 删除 → 字段补丁 → 新增，然后按开始时间重排并校验（checkScheduleAfterAdjust）。
 * retry 非空表示重试未完成项：找不到要删的环节视为前次已删成功，不再报失败。
 */
export function applySchedulePlan(
  data: ProjectData,
  plan: AdjustCard['plan'],
  retry: ReadonlySet<string>
): { next: ScheduleItem[]; touched: boolean; idBackfilled: boolean; failed: string[]; notes: string[] } {
  const raw = data.schedule ?? [];
  const cur = ensureIds(raw); /* 历史缺 ID 数据补齐一次并稳定保存（不每次生成新 id） */
  let next = cur;
  /* id 补齐单独算持久化数据（稳定落库），但不算「模块成功」——没有实际内容变更不能标已应用 */
  const idBackfilled = raw.some((it, i) => cur[i] !== it);
  const failed: string[] = [];
  let touched = false;
  if (plan.scheduleRemoveNames) {
    for (const name of plan.scheduleRemoveNames) {
      const hitIdx = next.findIndex((it) => normName(it.name) === normName(name));
      if (hitIdx >= 0) {
        next = next.filter((_, i) => i !== hitIdx);
        touched = true;
      } else if (retry.size === 0) {
        failed.push(`未找到「${name}」环节，未删除`);
      } /* 重试中找不到 = 前次已删成功，静默跳过 */
    }
  }
  if (plan.schedulePatch && plan.schedulePatch.length > 0) {
    const r = applySchedulePatch(next, plan.schedulePatch);
    if (r.next !== next) touched = true;
    next = r.next;
    failed.push(...r.failures);
  }
  if (plan.scheduleAdd) {
    for (const s of plan.scheduleAdd) {
      if (next.some((it) => normName(it.name) === normName(s.name))) continue; /* 同名不重复新增 */
      next = [
        ...next,
        {
          id: `adj-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
          name: s.name,
          time: normTime(s.time ?? ''),
          duration: s.duration ?? '',
          note: s.note ?? '',
        },
      ];
      touched = true;
    }
  }
  if (!touched) return { next, touched, idBackfilled, failed, notes: [] };
  const checked = checkScheduleAfterAdjust(cur, next, explicitDurationTarget(data.requirements?.otherNeeds));
  return { next: checked.items, touched, idBackfilled, failed, notes: checked.notes };
}

/** 卡片确认前展示的流程提示（新增缺时长 / 时间重叠 / 超出明确总时长）：与应用时同一计算 */
export function adjustScheduleNotes(data: ProjectData, plan: AdjustCard['plan']): string[] {
  return hasSchedulePlan(plan) ? applySchedulePlan(data, plan, new Set()).notes : [];
}

/**
 * 应用后卡片上保留的流程提示：首次应用用实际写入的结果替换确认前的预览；
 * 重试未完成项（卡片已是 applied）时与前次提示合并——前次写入的改动仍在流程里，提示依然成立；
 * notes 为 undefined（本次没处理流程）时保留原提示。
 */
export function nextScheduleNotes(card: AdjustCard, notes: string[] | undefined): string[] | undefined {
  if (notes === undefined) return card.scheduleNotes;
  if (card.status === 'applied') return [...new Set([...(card.scheduleNotes ?? []), ...notes])];
  return notes;
}

/** 调整建议卡确认：只写入本次受影响内容（精准合并，不整套重写）；
 * 涉及布置要求变更时旧效果图保留并标记 stale（对应调整前要求），不自动生图；
 * 返回成功状态与更新到的模块，失败项由调用方提示 */
/** 调整建议卡确认：写入前逐字段校验（格式异常保留原数据并记失败，绝不写入致崩数据）；
 * undoneFields 重试时只处理未完成字段，已应用项不重复执行；
 * 取消布置元素时级联清理相关流程/费用/物料；配色变更同步清理旧配色冲突文案 */
export function computeAdjust(data: ProjectData, card: AdjustCard): AdjustOutcome {
  /* 幂等：已应用且无未完成项不可重复执行；「应用中」不再持久化（刷新后按实际数据判定），无双击风险由会话内锁守卫 */
  if (card.status === 'applied' && !(card.undoneFields && card.undoneFields.length > 0)) {
    return { result: { ok: false, modules: [], failed: ['该建议已应用，无需重复确认'] } };
  }
  const planEarly = card.plan ?? {};
  /* 已应用幂等识别（恢复判定先于旧值冲突守卫）：上次保存被中断后（卡片仍待确认/应用中/失败）
   * 成果其实已写入——目标值已落地且点名同步域内无旧色词残留 → 直接收敛为完成状态，
   * 不重复写入、不把自己的写入结果误判为「等待期间被外部修改」。检查范围=用户本次点名的
   * 配色同步域（活动亮点/场景主题/文案），未点名模块（主题名/补充说明等）不在判定内 */
  const scopeEarly = extractScope(card.sourceText ?? '');
  if (
    typeof planEarly.visualTheme === 'string' &&
    planEarly.visualTheme.trim() &&
    (data.requirements?.visualTheme?.value ?? '') === planEarly.visualTheme.trim()
  ) {
    const noOld = (t?: string | null) => !OLD_COLOR_WORDS.some((w) => (t ?? '').includes(w) && !planEarly.visualTheme!.includes(w));
    const syncTheme = !scopeEarly.restricted || scopeEarly.allowed.includes('theme');
    const syncScene = !scopeEarly.restricted || scopeEarly.allowed.includes('scene');
    const syncCopies = !scopeEarly.restricted || scopeEarly.allowed.includes('copies');
    const allSettled =
      (!syncTheme || (data.theme?.highlights ?? []).every((h) => noOld(typeof h === 'string' ? h : ''))) &&
      (!syncScene || noOld(data.scene?.style)) &&
      (!syncCopies ||
        (noOld(data.copies?.invite) &&
          noOld(data.copies?.hosting) &&
          (data.copies?.onsite ?? []).every((t) => noOld(typeof t === 'string' ? t : ''))));
    if (allSettled && (card.status === 'pending' || card.status === 'failed' || card.status === 'editing' || card.status === 'applying')) {
      return { result: { ok: true, modules: ['plan'] } };
    }
  }
  const plan = card.plan ?? {};
  const retry = new Set(card.undoneFields ?? []);
  const want = (k: string) => retry.size === 0 || retry.has(k);
  const modules: Array<'plan' | 'scene' | 'budget'> = [];
  const failed: string[] = [];

  /* 目标字段白名单校验：用户本次点名的是活动主题成果（名称/口号/亮点），
   * 建议却把内容写进配色字段 → 阻止应用并明确报错——不靠卡片标题正确就放行，也不猜目标重新映射 */
  const srcText = card.sourceText ?? '';
  const wantsThemeFields = /主题名|主题名称|口号|标语|亮点/.test(srcText) && /(主题|应用|替换|采用|选择)/.test(srcText);
  const planOnlyVisual = plan.visualTheme !== undefined && !plan.theme && !plan.schedulePatch && !plan.scheduleAdd && !plan.budgetAdd && !plan.materialsAdd && !plan.sceneTags && plan.sceneStyle === undefined && plan.sceneExtra === undefined;
  if (wantsThemeFields && planOnlyVisual) {
    return {
      result: {
        ok: false,
        modules: [],
        failed: [
          '本次要修改的是活动主题（名称/口号/亮点），但建议把主题内容写进了配色字段，已阻止应用（成果未变化）。请重新说明：把选中的主题名、口号和亮点应用到活动主题',
        ],
      },
    };
  }

  /* 范围校验：用户明确「只改 X，其余不变」时，越界补丁整体拒绝，不改写已确认范围 */
  const scope = extractScope(card.sourceText ?? '');
  const planHas: Array<[ScopeModule, boolean]> = [
    ['schedule', hasSchedulePlan(plan)],
    ['budget', !!(plan.budgetAdd || plan.budgetRemoveNames)],
    ['materials', !!(plan.materialsAdd || plan.materialsRemoveNames)],
    ['scene', !!(plan.sceneTags || plan.sceneStyle !== undefined || plan.sceneExtra !== undefined)],
    ['visualTheme', plan.visualTheme !== undefined],
    ['theme', !!plan.theme],
  ];
  if (scope.restricted) {
    const outOfScope = planHas.filter(([m, has]) => has && !scope.allowed.includes(m)).map(([m]) => SCOPE_LABEL[m]);
    if (outOfScope.length > 0) {
      return {
        result: {
          ok: false,
          modules: [],
          failed: [
            `本次请求只涉及${scope.allowed.map((m) => SCOPE_LABEL[m]).join('、')}，但建议中包含${outOfScope.join('、')}的改动，已拒绝应用。如确实需要一并调整，请重新说明范围`,
          ],
        },
      };
    }
    /* 反向缺失检查：用户点名要改的字段建议里没有变更数据 → 明确记未完成，不无声跳过、不声称完成。
     * visualTheme 配色同步域（活动亮点/场景主题/文案的颜色词随配色统一替换）不算缺失 */
    const SYNC_DOMAIN: ScopeModule[] = ['theme', 'scene', 'copies'];
    const missing = scope.allowed.filter(
      (m) => !planHas.some(([pm, has]) => pm === m && has) && !(plan.visualTheme !== undefined && SYNC_DOMAIN.includes(m))
    );
    if (missing.length > 0) {
      failed.push(`本次请求还涉及${missing.map((m) => SCOPE_LABEL[m]).join('、')}，但建议里没有这些字段的变更数据，已记为未完成`);
    }
  }
  /* 版本检查：等待期间用户手工改过目标 → 拒绝应用，不用旧建议覆盖新编辑 */
  const origFails = checkOrig(card, data);
  if (origFails.length > 0) return { result: { ok: false, modules: [], failed: origFails } };

  let req = data.requirements;
  let theme = data.theme;
  let schedule = data.schedule;
  let budget = data.budget;
  let materials = data.materials;
  let copies = data.copies;
  let scene = data.scene;

  /* 主题/视觉主题：只覆盖指定字段 */
  if (want('visualTheme') && typeof plan.visualTheme === 'string' && plan.visualTheme.trim()) {
    req = { ...req, visualTheme: { value: plan.visualTheme.trim(), source: 'confirmed' } };
    modules.push('plan');
    /* 旧配色冲突清理：旧色词→新色词逐词映射替换，只动颜色词不重写整段文案。
     * 同步范围=用户本次点名的模块（视觉风格/活动亮点/场景主题三处对应 theme.highlights 与 scene.style）；
     * 明确要求其他字段不动时不自动扩展到文案或场景补充说明（scene.extra），未限定范围时默认同步文案 */
    const syncTheme = !scope.restricted || scope.allowed.includes('theme');
    const syncScene = !scope.restricted || scope.allowed.includes('scene');
    const syncCopies = !scope.restricted || scope.allowed.includes('copies');
    const cleaned = syncColorWords(
      { ...(syncTheme ? { theme } : {}), ...(syncScene ? { scene } : {}), ...(syncCopies ? { copies } : {}) },
      plan.visualTheme.trim()
    );
    /* 只取实际参与同步的字段：未传入的字段 syncColorWords 返回 undefined，整体赋值会清空主题 / 场景（含原图、效果图）/ 文案 */
    if (syncTheme) theme = cleaned.theme;
    if (syncScene) scene = cleaned.scene;
    if (syncCopies) copies = cleaned.copies;
  }
  if (want('theme') && plan.theme) {
    /* 字段级：只写明确提供的字段；slogan 为 null/空串表示明确清空 */
    theme = {
      ...theme,
      ...(plan.theme.name ? { name: plan.theme.name } : {}),
      ...(plan.theme.slogan !== undefined ? { slogan: plan.theme.slogan ?? '' } : {}),
      ...(plan.theme.highlights ? { highlights: plan.theme.highlights } : {}),
    };
    modules.push('plan');
  }
  /* 流程：字段级补丁（按 id/名称定位，只改明确列出的字段，其余条目与字段原样保留，绝不整套替换）；
   * 改动后按开始时间重排并做时长/重叠/总时长校验（与卡片预览同一函数） */
  let scheduleNotes: string[] | undefined; /* undefined = 本次没有处理流程 */
  if (want('schedule') && hasSchedulePlan(plan)) {
    const r = applySchedulePlan(data, plan, retry);
    failed.push(...r.failed);
    scheduleNotes = r.notes;
    if (r.touched || r.idBackfilled) {
      schedule = r.next; /* 内容或 id 补齐任一变化都持久化 */
      if (r.touched) modules.push('plan'); /* 只有真实内容变更才计入已应用模块 */
    }
  }
  /* 预算：按规整名称（去#id后缀/分隔符，与 schedulePatch 同源）增删；删项须实况存在（无则记失败不虚构）；
   * 重试时已删成功的项自然不在清单中 → 不再误报「未找到」永卡未完成；新增同名幂等跳过 */
  const budgetItems = [...(budget?.items ?? [])];
  let budgetTouched = false;
  if (plan.budgetRemoveNames && want('budget')) {
    for (const name of plan.budgetRemoveNames) {
      const lk = locateKey({ name });
      const idx = budgetItems.findIndex((it) => (lk.id ? it.id === lk.id : normName(it.name) === normName(lk.name)));
      if (idx >= 0) {
        budgetItems.splice(idx, 1);
        budgetTouched = true;
      } else if (retry.size === 0) {
        failed.push(`未找到「${lk.name}」费用项`);
      } /* 重试中找不到 = 前次已删成功，静默跳过 */
    }
  }
  if (plan.budgetAdd && want('budget')) {
    for (const it of plan.budgetAdd) {
      if (typeof it.name !== 'string' || !it.name.trim()) continue;
      if (budgetItems.some((x) => normName(x.name) === normName(it.name))) continue; /* 不重复新增 */
      const unknown = it.unitPrice == null || !Number.isFinite(Number(it.unitPrice));
      budgetItems.push({
        id: `adj-${Date.now()}-${it.name}`,
        name: it.name,
        qty: Number(it.qty) || 1,
        unitPrice: unknown ? 0 : Number(it.unitPrice),
        ...(unknown ? { priceUnknown: true } : {}),
      });
      budgetTouched = true;
    }
  }
  if (budgetTouched) {
    budget = { ...budget, items: budgetItems }; /* limit 不动；合计按数量×单价计算 */
    modules.push('budget');
  }
  /* 物料：按规整名称增删（同 budget）；重试时已删项不再误报 */
  const mats = [...(materials ?? [])];
  let matTouched = false;
  if (plan.materialsRemoveNames && want('materials')) {
    for (const name of plan.materialsRemoveNames) {
      const lk = locateKey({ name });
      const idx = mats.findIndex((it) => (lk.id ? it.id === lk.id : normName(it.name) === normName(lk.name)));
      if (idx >= 0) {
        mats.splice(idx, 1);
        matTouched = true;
      } else if (retry.size === 0) {
        failed.push(`未找到「${lk.name}」物料`);
      } /* 重试中找不到 = 前次已删成功，静默跳过 */
    }
  }
  if (plan.materialsAdd && want('materials')) {
    for (const it of plan.materialsAdd) {
      if (typeof it.name !== 'string' || !it.name.trim()) continue;
      if (mats.some((x) => normName(x.name) === normName(it.name))) continue;
      mats.push({ id: `adj-${Date.now()}-${it.name}`, category: it.category || '其他', name: it.name, qty: it.qty ?? '', ready: false });
      matTouched = true;
    }
  }
  if (matTouched) {
    materials = mats;
    modules.push('budget');
  }
  /* 布置要求：tags 归一化写入（字符串也安全拆分，杜绝 tags.filter 崩溃）；
   * 已有效果图标 stale（保留旧图，重新生成由用户触发）；
   * 移除的布置元素级联清理相关流程环节、费用与物料，让「取消舞台」真正落地 */
  if (want('scene') && (plan.sceneTags || plan.sceneStyle !== undefined || plan.sceneExtra !== undefined)) {
    const cur = scene ?? {};
    const curTags = normalizeTags(cur.tags);
    const nextTags = plan.sceneTags ? normalizeTags(plan.sceneTags) : curTags;
    const removed = curTags.filter((t) => !nextTags.includes(t));
    const hadAfter = !!cur.afterUrl;
    scene = {
      ...cur,
      ...(plan.sceneStyle !== undefined ? { style: plan.sceneStyle } : {}),
      ...(plan.sceneExtra !== undefined ? { extra: plan.sceneExtra } : {}),
      ...(plan.sceneTags ? { tags: nextTags } : {}),
      ...(hadAfter ? { stale: true } : {}),
    };
    modules.push('scene');
    if (removed.length > 0) {
      const hit = (txt: string) => removed.some((t) => txt.includes(t));
      schedule = (schedule ?? []).filter((it) => !hit(it.name) && !(it.note && hit(it.note)));
      budget = { ...(budget ?? { limit: null, items: [] }), items: (budget?.items ?? []).filter((it) => !hit(it.name)) };
      materials = (materials ?? []).filter((it) => !hit(it.name));
    }
  }

  const changed =
    theme !== data.theme ||
    copies !== data.copies ||
    req !== data.requirements ||
    schedule !== data.schedule ||
    budget !== data.budget ||
    materials !== data.materials ||
    scene !== data.scene;
  if (!changed) {
    return { result: { ok: false, modules: [], failed: failed.length > 0 ? failed : ['本次建议未包含可写入的变更'] } };
  }
  const nextData: ProjectData = {
    ...data,
    ...(req !== data.requirements ? { requirements: req } : {}),
    ...(theme !== data.theme ? { theme } : {}),
    ...(schedule !== data.schedule ? { schedule } : {}),
    ...(budget !== data.budget ? { budget } : {}),
    ...(materials !== data.materials ? { materials } : {}),
    ...(copies !== data.copies ? { copies } : {}),
    ...(scene !== data.scene ? { scene } : {}),
  };
  return { nextData, modules, failed, undoneFields: collectUndone(plan, failed, modules), notes: scheduleNotes };
}
