/** AI 伙伴对话的常量与纯函数（不依赖 React）：快捷回复、详略档位、意图正则、协议行剥离、灵感引用解析 */
import { INSPIRATIONS } from '@/data/inspiration';
import type { ReplyDetail } from '@/services/ai';
import { stripAdjustBlock } from '@/services/ai';

export const QUICK_REPLIES = ['还没想好', '给我一些建议', '先跳过这个'];

/** 回复详略三档标签（默认适中，只影响下一次回复，不改历史） */
export const DETAIL_OPTIONS: { key: ReplyDetail; label: string }[] = [
  { key: 'brief', label: '简短' },
  { key: 'medium', label: '适中' },
  { key: 'detailed', label: '详细' },
];
/** 滑块档位索引（与 DETAIL_OPTIONS 顺序对应） */
export const DETAIL_INDEX: Record<ReplyDetail, number> = { brief: 0, medium: 1, detailed: 2 };


/** 用户主动询问购买 / 场地时才展示资源提示，不每轮插卡 */
export const RESOURCE_HINT_RE = /买|购买|采购|哪里买|哪儿买|订购|租赁|租借|预订|场地|渠道|采购清单/;

/* 生成类意图（方案 / 生图 / 否定语义）统一由 services/facts.ts 的 classifyUserIntent 识别 */
/** 条件字段中文名（同步反馈展示） */
export const FACT_LABEL: Record<string, string> = { headcount: '人数', budget: '预算', region: '地区', date: '时间', otherNeeds: '其他要求' };
/** 调整卡未完成模块的中文标签（用户可见文案不暴露内部字段名） */
export const UNDONE_LABEL: Record<string, string> = {
  schedule: '流程',
  budget: '费用',
  materials: '物料',
  scene: '布置要求',
  theme: '主题',
  visualTheme: '配色',
  copies: '文案',
  tasks: '任务',
};

/** 展示层隐藏内部协议控制行（「建议方向：」结构化行已解析为候选卡；「参考灵感：」解析为可点击标签；不再在正文重复露出；仅影响展示，不改历史数据与解析） */
export const stripProtocolLines = (text: string) => {
  const stripped = stripAdjustBlock(text);
  /* 流式期间协议块未收齐（```调整建议 未闭合）：stripAdjustBlock 剥不掉，
   * 从任意未闭合代码围栏起点整段截断，绝不把半截 JSON 渲染给用户；收齐后走正常剥离 */
  const openIdx = stripped.indexOf('```');
  const safe = openIdx >= 0 ? stripped.slice(0, openIdx).trimEnd() : stripped;
  return safe
    .split('\n')
    .filter((line) => !/^建议方向[：:]/.test(line.trim()) && !/^参考灵感[：:]/.test(line.trim()))
    .join('\n');
};

/** 从回复中解析真实参考过的灵感条目（标题须与灵感库完全一致才渲染可点击标签，无匹配不伪造来源） */
export const parseInspirationRefs = (text: string): Array<{ id: string; title: string }> => {
  const lines = text.split('\n');
  const out: Array<{ id: string; title: string }> = [];
  for (const line of lines) {
    const m = line.trim().match(/^参考灵感[：:](.+)$/);
    if (!m) continue;
    for (const raw of m[1].split(/[、,，;；]/)) {
      const title = raw.trim();
      if (!title) continue;
      const hit = INSPIRATIONS.find((e) => e.title === title);
      if (hit && !out.some((x) => x.id === hit.id)) out.push({ id: hit.id, title });
    }
  }
  return out;
};

/** 模型照抄的提示词残句（如「（如果昵称未知则用"你"）」） */
const PROMPT_ECHO_RE = /[（(][^（）()]*(?:昵称未知|提示词|占位|准则\d+|模板)[^（）()]*[)）]/g;

/**
 * 模型回复兜底清理：剥离提示词残句，只压缩行内多余空白，保留换行结构。
 * 段落、表格、列表与「建议方向：」协议行都按行解析 / 渲染，换行不能当作可压缩空白。
 */
export const sanitizeReply = (text: string) =>
  (text ?? '')
    .replace(PROMPT_ECHO_RE, '')
    .replace(/[ \t　]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
