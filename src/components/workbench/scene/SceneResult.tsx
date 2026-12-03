import { Download, ExternalLink, History, ImagePlus, Loader2, RefreshCw, Sparkles, Tag } from 'lucide-react';
import { useMemo, useState } from 'react';
import CompareCanvas from '@/components/scene/CompareCanvas';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import CollapsibleSection from '@/components/workbench/CollapsibleSection';
import type { SceneSectionProps } from '@/components/workbench/scene/sectionProps';
import type { SceneGeneration } from '@/hooks/useSceneGeneration';
import type { SceneOptions } from '@/hooks/useSceneOptions';
import { cn } from '@/lib/utils';
import { sceneReqChange } from '@/services/sceneGen';
import { buildSceneMaterials } from '@/services/sceneMaterials';

export type SceneResultProps = SceneSectionProps &
  Pick<SceneOptions, 'style' | 'tags' | 'extra' | 'onComparePos'> &
  Pick<SceneGeneration, 'busy' | 'generate' | 'downloadAfter'> & {
    taskLocked?: boolean;
  };

/** 布置效果：旧要求标注、前后对比、任务状态卡、本次生成要求快照、材料清单，以及大图对比弹窗 */
export default function SceneResult({
  data,
  scene,
  secOpen,
  toggleSec,
  fresh,
  taskLocked,
  style,
  tags,
  extra,
  onComparePos,
  busy,
  generate,
  downloadAfter,
}: SceneResultProps) {
  const [bigView, setBigView] = useState(false);

  /** 计算本次布置实际用到的材料数据与对应的轻量合作商 Badge 标签（纯计算见 services/sceneMaterials） */
  const sceneMaterials = useMemo(
    () => buildSceneMaterials(scene.lastReq?.tags, tags, data.materials),
    [scene.lastReq?.tags, tags, data.materials]
  );

  return (
    <>
      <CollapsibleSection
        sectionKey="effect"
        title="布置效果"
        summary={scene.genTask?.status === 'querying' ? '生成中…' : scene.afterUrl ? (scene.stale ? '已生成（对应旧要求）' : '已生成布置效果') : '尚未生成效果'}
        open={secOpen('effect')}
        onToggle={(v) => toggleSec('effect', v)}
        fresh={fresh}
        className=""
        bodyClassName="p-4 pt-0 md:p-5 md:pt-0"
      >
        {/* 旧图对应旧要求的独立标注：基于已保存的生成快照（lastReq）与当前要求逐项比对派生，
         * 不混入可编辑的布置说明字段；显式 stale 标志（调整写入）或要求实质变化都触发 */}
        {(() => {
          /* 判定规则（快照 lastReq 与当前已保存要求逐项比对，风格走 resolveSceneStyle）见 services/sceneGen.sceneReqChange */
          const change = sceneReqChange(data);
          if (!change) return null;
          const { oldReqBrief, curBrief } = change;
          return (
            <div className="mb-4 rounded-lg border border-chart-5/40 bg-chart-5/5 px-3 py-2.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-chart-5">
                <History className="h-3.5 w-3.5 shrink-0" /> 这张效果图对应旧布置要求
              </p>
              {oldReqBrief && <p className="mt-1 text-[11px] leading-relaxed text-foreground/75">按当时要求生成：{oldReqBrief}</p>}
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                当前要求已变化{curBrief ? `（${curBrief}）` : ''}，本图不代表最新要求的效果。
              </p>
              <Button variant="outline" size="sm" className="mt-2 h-7 border-chart-5/50 text-chart-5 hover:bg-chart-5/10" disabled={busy || taskLocked} onClick={generate}>
                <RefreshCw className="h-3.5 w-3.5" />
                按当前要求生成
              </Button>
            </div>
          );
        })()}
        {scene.afterUrl && scene.lastReq?.beforeUrl && scene.lastReq.beforeUrl !== scene.beforeUrl && (
          <div className="mb-3 rounded-lg border border-chart-5/40 bg-chart-5/5 px-3 py-2">
            <span className="text-xs leading-relaxed text-chart-5">这张效果图基于生成时的另一张场地原图（当前原图已更换）；如需基于新原图请重新生成</span>
          </div>
        )}
        {scene.afterUrl && (
          <p className="mb-3 text-[11px] leading-relaxed text-muted-foreground">
            效果图由 AI 基于场地原图做局部编辑生成：会尽量保持墙体、门窗与透视一致，仅添加可移动布置；复杂空间仍可能出现结构偏差，请以实际场地为准。
          </p>
        )}
        <div className="mb-4 flex items-center justify-between gap-2">

          {scene.afterUrl && !scene.isExample && (
            <Button variant="outline" size="sm" disabled={busy || taskLocked} onClick={generate}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              重新生成
            </Button>
          )}
        </div>

        {scene.beforeUrl && scene.afterUrl ? (
          <div className="flex flex-col gap-3">
            <CompareCanvas
              /* 对比绑定生成时实际使用的原图（lastReq.beforeUrl）：当前原图已更换时不拿旧房间效果冒充新原图对比 */
              beforeUrl={scene.lastReq?.beforeUrl ?? scene.beforeUrl}
              afterUrl={scene.afterUrl}
              className="aspect-[3/2] w-full rounded-xl"
              initial={scene.comparePos ?? 50}
              onPosChange={onComparePos}
            />
            <Button variant="outline" size="sm" className="self-start" onClick={() => setBigView(true)}>
              <ImagePlus className="h-4 w-4" />
              查看大图
            </Button>
          </div>
        ) : scene.afterUrl ? (
          <div className="overflow-hidden rounded-xl border">
            <img src={scene.afterUrl} alt="布置效果图" className="aspect-[3/2] w-full object-cover" />
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed py-16 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/15 to-primary/5 text-primary">
              <Sparkles className="h-6 w-6" />
            </span>
            <div>
              <p className="text-sm font-medium">还没有布置效果图</p>
              <p className="mt-1 max-w-56 text-xs leading-relaxed text-muted-foreground">
                上传场地照片、选好布置要求后，点击「生成布置效果图」
              </p>
            </div>
          </div>
        )}

        {scene.notes && (
          <p className="mt-4 rounded-lg bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
            布置说明：{scene.notes}
          </p>
        )}

        {/* 生成任务状态卡：任务随项目保存（切页不取消）；失败如实标因并保留重试入口 */}
        {scene.genTask && (
          <div
            className={cn(
              'mt-4 rounded-lg border p-3 text-xs leading-relaxed',
              scene.genTask.status === 'querying'
                ? 'border-primary/40 bg-primary/5'
                : 'border-destructive/40 bg-destructive/5'
            )}
          >
            <p className={cn('mb-1 font-medium', scene.genTask.status === 'querying' ? 'text-primary' : 'text-destructive')}>
              {scene.genTask.status === 'querying'
                ? '正在生成布置效果图…'
                : `上次生成未完成：${scene.genTask.error ?? '未知原因'}`}
            </p>
            <p className="text-muted-foreground">
              {scene.genTask.status === 'querying'
                ? '任务已随项目保存，切页或刷新不会取消；回到本页会自动继续查询结果，不会重复提交。'
                : '可点击下方重试重新生成（将重新提交一次生成请求）。'}
            </p>
            {scene.genTask.status === 'failed' && (
              <Button size="sm" variant="outline" className="mt-2" disabled={busy || taskLocked} onClick={generate}>
                <RefreshCw className="h-3.5 w-3.5" />
                重试生成
              </Button>
            )}
          </div>
        )}

        {/* 本次生图实际采用的要求快照：仅在有真实结果时显示（无结果不冒充完成记录） */}
        {scene.lastReq && !scene.isExample && scene.afterUrl && (
          <div className="mt-4 rounded-lg bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
            <p className="mb-1 font-medium text-foreground/80">
              本次生成采用的要求{scene.lastReq.at ? `（${new Date(scene.lastReq.at).toLocaleString('zh-CN')}）` : ''}
            </p>
            <p>主题风格：{scene.lastReq.style || '默认'}</p>
            {scene.lastReq.density && (
              <p>
                布置程度：
                {scene.lastReq.density === 'simple'
                  ? '简约档'
                  : scene.lastReq.density === 'rich'
                    ? '丰富档（不改建筑结构）'
                    : '适中档'}
              </p>
            )}
            {scene.lastReq.tags && scene.lastReq.tags.length > 0 && <p>布置元素：{scene.lastReq.tags.join('、')}</p>}
            {scene.lastReq.extra && <p>补充说明：{scene.lastReq.extra}</p>}
          </div>
        )}

        {/* 本次布置采用材料清单与轻量合作商推荐 Badge 标签（点击跳转外链，不采用大图干扰） */}
        {(scene.afterUrl || (scene.lastReq?.tags && scene.lastReq.tags.length > 0)) && (
          <div className="mt-4 rounded-xl border bg-card p-3.5 shadow-2xs">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                本次布置采用材料清单与采购推荐
              </h3>
              <span className="text-[11px] text-muted-foreground">共 {sceneMaterials.length} 项关键物料</span>
            </div>
            <div className="flex flex-col gap-2">
              {sceneMaterials.map((item, idx) => (
                <div
                  key={idx}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs"
                >
                  <span className="font-medium text-foreground">{item.name}</span>
                  {item.partner && (
                    <a
                      href={item.partner.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/20"
                      title={`查看合作物料：${item.partner.name}`}
                    >
                      <Tag className="h-2.5 w-2.5" />
                      合作推荐：{item.partner.name}
                      <ExternalLink className="ml-0.5 h-2.5 w-2.5" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 待生成时的当前布置要求（明确表示将用于下次生成，非完成记录） */}
        {!scene.afterUrl && !scene.genTask && !scene.isExample && (style.trim() || tags.length > 0 || extra.trim()) && (
          <div className="mt-4 rounded-lg border border-dashed p-3 text-xs leading-relaxed text-muted-foreground">
            <p className="mb-1 font-medium text-foreground/80">当前布置要求（将用于下次生成）</p>
            {style.trim() && <p>主题风格：{style.trim()}</p>}
            {tags.length > 0 && <p>布置元素：{tags.join('、')}</p>}
            {extra.trim() && <p>补充说明：{extra.trim()}</p>}
          </div>
        )}
      </CollapsibleSection>

      {/* 大图查看 */}
      <Dialog open={bigView} onOpenChange={setBigView}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-4xl">
          {/* 标题行内嵌一行布局放下载按钮：保留 DialogHeader 默认纵向基类（避免 flex-col/row 覆盖顺序不确定），
              右侧 pr-10 与右上角关闭叉号留出间距，不重叠 */}
          <DialogHeader className="pr-10">
            <div className="flex items-center gap-2 text-left">
              <div className="min-w-0 flex-1">
                <DialogTitle>布置效果对比</DialogTitle>
                <DialogDescription>拖动分割线对比布置前后</DialogDescription>
              </div>
              {!scene.isExample && scene.afterUrl && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 shrink-0 gap-1.5"
                  title="下载当前布置效果图到本地"
                  onClick={() => downloadAfter(scene.afterUrl as string)}
                >
                  <Download className="h-4 w-4" />
                  下载布置效果图
                </Button>
              )}
            </div>
          </DialogHeader>
          {scene.beforeUrl && scene.afterUrl && (
            <CompareCanvas
              beforeUrl={scene.beforeUrl}
              afterUrl={scene.afterUrl}
              className="aspect-[3/2] w-full rounded-xl"
              initial={scene.comparePos ?? 50}
              onPosChange={onComparePos}
            />
          )}
          {!scene.isExample && scene.afterUrl && (
            <Button variant="outline" size="sm" className="mx-auto mt-2" onClick={() => downloadAfter(scene.afterUrl as string)}>
              <Download className="h-4 w-4" />
              下载布置图
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
