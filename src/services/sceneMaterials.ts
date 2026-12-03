import { PARTNER_CATALOG } from '@/data/partnerCatalog';
import type { ProjectData } from '@/types/types';

/** 布置要求里的预设布置元素 */
export const DECOR_TAGS = ['灯光', '舞台', '桌椅', '装饰', '签到区', '氛围', '绿植', '照片墙'];

export type SceneMaterialItem = {
  name: string;
  category?: string;
  partner?: { name: string; url: string; platform: string };
};

/**
 * 计算本次布置实际用到的材料数据与对应的轻量合作商 Badge 标签。
 * 元素优先取生成快照（lastReq.tags），否则取当前输入，都没有时取前 3 个预设元素；再补项目已有物料（前 4 项）。
 */
export function buildSceneMaterials(
  lastReqTags: string[] | undefined,
  tags: string[],
  materials: ProjectData['materials']
): SceneMaterialItem[] {
  const activeTags = lastReqTags ?? (tags.length > 0 ? tags : DECOR_TAGS.slice(0, 3));
  const items: SceneMaterialItem[] = [];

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

  // 结合项目已有物料补充
  for (const m of (materials ?? []).slice(0, 4)) {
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
}
