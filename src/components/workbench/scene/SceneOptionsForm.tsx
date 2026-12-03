import { Download, Loader2, Plus, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import CollapsibleSection from '@/components/workbench/CollapsibleSection';
import type { SceneSectionProps } from '@/components/workbench/scene/sectionProps';
import type { SceneGeneration } from '@/hooks/useSceneGeneration';
import type { SceneOptions } from '@/hooks/useSceneOptions';
import { cn } from '@/lib/utils';
import { DECOR_TAGS } from '@/services/sceneMaterials';

export type SceneOptionsFormProps = SceneSectionProps &
  Pick<
    SceneOptions,
    | 'style'
    | 'setStyle'
    | 'extra'
    | 'setExtra'
    | 'tags'
    | 'density'
    | 'setDensity'
    | 'customTag'
    | 'setCustomTag'
    | 'persistSceneInput'
    | 'toggleTag'
    | 'addCustomTag'
  > &
  Pick<SceneGeneration, 'busy' | 'generating' | 'generate' | 'downloadAfter'> & {
    taskLocked?: boolean;
  };

/** 布置要求：布置程度、主题风格、布置元素（预设 + 自定义）、补充说明与生成 / 下载按钮 */
export default function SceneOptionsForm({
  data,
  scene,
  secOpen,
  toggleSec,
  fresh,
  taskLocked,
  style,
  setStyle,
  extra,
  setExtra,
  tags,
  density,
  setDensity,
  customTag,
  setCustomTag,
  persistSceneInput,
  toggleTag,
  addCustomTag,
  busy,
  generating,
  generate,
  downloadAfter,
}: SceneOptionsFormProps) {
  return (
    <CollapsibleSection
      id="scene-req-anchor"
      sectionKey="reqs"
      title="布置要求"
      summary={`${tags.length} 个布置项`}
      open={secOpen('reqs')}
      onToggle={(v) => toggleSec('reqs', v)}
      fresh={fresh}
      className="scroll-mt-20 overflow-hidden"
      bodyClassName="p-4 pt-0 md:p-5 md:pt-0"
    >

      <div className="flex flex-col gap-4">
        {/* 布置程度：控制装饰密度与视觉层次，默认适中 */}
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-medium text-muted-foreground">布置程度（装饰密度）</span>
            <span className="text-[11px] text-muted-foreground">
              {density === 'simple' && '简约档：轻量点缀，留白通透，仅核心氛围物料'}
              {density === 'medium' && '适中档（默认）：标准适度，主视觉与重点区域饱满'}
              {density === 'rich' && '丰富档：高密度视觉层次（不超预算、不改建筑结构）'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[
              { key: 'simple', label: '简约', tip: '核心氛围轻量点缀' },
              { key: 'medium', label: '适中（默认）', tip: '标准适度层次饱满' },
              { key: 'rich', label: '丰富', tip: '高密度视觉氛围' },
            ].map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setDensity(opt.key as 'simple' | 'medium' | 'rich');
                  persistSceneInput({ density: opt.key as 'simple' | 'medium' | 'rich' });
                }}
                className={cn(
                  'flex flex-col items-center justify-center rounded-xl border p-2 text-center transition-all',
                  density === opt.key
                    ? 'border-primary bg-primary/10 font-medium text-primary ring-1 ring-primary'
                    : 'border-border/60 text-muted-foreground hover:bg-muted/40'
                )}
              >
                <span className="text-xs">{opt.label}</span>
                <span className="mt-0.5 text-[10px] opacity-75">{opt.tip}</span>
              </button>
            ))}
          </div>
          {density === 'rich' && (
            <p className="rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-700 dark:text-amber-400">
              💡 丰富档规则：仅提升活动装饰密度与陈列层次；不突破现有预算，优先调整已有物品摆位和组合；严格保留原有墙体、门窗、柱梁等建筑结构。
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">主题风格</span>
          <Textarea
            value={style}
            rows={2}
            className="min-h-10 resize-none text-sm"
            onChange={(e) => {
              const v = e.target.value;
              setStyle(v);
              persistSceneInput({ style: v });
            }}
            placeholder={data.theme?.name ?? '如：温暖晚宴风'}
          />
        </div>

        {/* 布置元素（预设 + 自定义输入） */}
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">布置元素（可多选或自定义输入）</span>
          <div className="flex flex-wrap gap-2">
            {DECOR_TAGS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => toggleTag(t)}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                  tags.includes(t)
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:border-primary/40 hover:text-foreground'
                )}
              >
                {t}
              </button>
            ))}
            {tags
              .filter((t) => !DECOR_TAGS.includes(t))
              .map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1 rounded-full border border-primary bg-primary/15 px-3 py-1 text-xs font-medium text-primary"
                >
                  {t}
                  <button
                    type="button"
                    onClick={() => toggleTag(t)}
                    className="opacity-60 hover:opacity-100"
                    aria-label={`移除${t}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
          </div>

          {/* 自定义元素输入区 */}
          <div className="mt-1 flex items-center gap-2">
            <Input
              value={customTag}
              onChange={(e) => setCustomTag(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomTag();
                }
              }}
              placeholder="输入自定义元素标签（如：复古黑胶留声机、多巴胺气球拱门）"
              className="h-8 flex-1 text-xs"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 shrink-0 gap-1 text-xs"
              onClick={addCustomTag}
              disabled={!customTag.trim()}
            >
              <Plus className="h-3.5 w-3.5" />
              添加元素
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">补充说明</span>
          <Textarea
            value={extra}
            onChange={(e) => {
              const v = e.target.value;
              setExtra(v);
              persistSceneInput({ extra: v });
            }}
            rows={3}
            placeholder="其他要求，比如：入口要有签到台、主色调偏蓝紫…"
          />
        </div>
        <Button size="lg" disabled={busy || taskLocked} onClick={generate}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {generating
            ? '生成中，约需 1–2 分钟…'
            : scene.beforeUrl
              ? '生成布置效果图'
              : '生成氛围概念图（无场地照片时）'}
        </Button>
        {/* 生成中离开本页任务不取消：状态与结果随项目保存，回来可见（见右列任务状态卡） */}
        {/* 已有结果可直接下载，无需重新生成 */}
        {scene.afterUrl && !scene.isExample && (
          <Button variant="outline" size="sm" onClick={() => downloadAfter(scene.afterUrl as string)}>
            <Download className="h-4 w-4" />
            下载布置图
          </Button>
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">
          AI 将<b>参考原场地照片生成布置效果</b>；会尽量保持门窗、墙体与机位不变，但生成模型无法保证与原图严格像素对齐，如效果不理想可调整要求后重新生成。生成约需 1–2 分钟，请勿关闭页面。
        </p>
      </div>
    </CollapsibleSection>
  );
}
