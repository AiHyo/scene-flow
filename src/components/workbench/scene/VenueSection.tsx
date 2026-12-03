import { ArrowRight, Eye, ImagePlus, MapPin, Upload, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import CompareCanvas from '@/components/scene/CompareCanvas';
import { PendingImageBar } from '@/components/shared/PendingImageBar';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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
import { sampleImg, VENUE_SAMPLES } from '@/data/venueSamples';
import type { SceneGeneration } from '@/hooks/useSceneGeneration';
import type { VenueUpload } from '@/hooks/useVenueUpload';
import { fromQuery } from '@/services/returnContext';
import type { SceneState } from '@/types/types';

export type VenueSectionProps = SceneSectionProps &
  Pick<SceneGeneration, 'generating'> &
  Pick<
    VenueUpload,
    | 'venue'
    | 'setUploadNote'
    | 'setUploadDialogOpen'
    | 'previewSample'
    | 'setPreviewSample'
    | 'confirmSample'
    | 'setConfirmSample'
    | 'applySample'
    | 'requestApplySample'
  > & {
    setScene: (p: Partial<SceneState>) => void;
  };

/** 场地照片：当前场地、上传入口、示例场地推荐，以及示例场地预览与更换确认弹窗 */
export default function VenueSection({
  data,
  scene,
  secOpen,
  toggleSec,
  fresh,
  generating,
  setScene,
  venue,
  setUploadNote,
  setUploadDialogOpen,
  previewSample,
  setPreviewSample,
  confirmSample,
  setConfirmSample,
  applySample,
  requestApplySample,
}: VenueSectionProps) {
  return (
    <>
      <CollapsibleSection
        sectionKey="venue"
        title="场地照片"
        summary={scene.beforeUrl ? '已绑定场地照片' : '未上传'}
        open={secOpen('venue')}
        onToggle={(v) => toggleSec('venue', v)}
        fresh={fresh}
        className=""
        bodyClassName="p-4 pt-0 md:p-5 md:pt-0"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>

            <p className="text-xs text-muted-foreground">真实拍摄场地或直接选用预设场地</p>
          </div>
          {/* 主操作置顶：上传弹窗一键直达，弹窗内填写诉求并直跳 AI 对话 */}
          <Button
            size="sm"
            onClick={() => {
              setUploadNote(scene.notes || '');
              setUploadDialogOpen(true);
            }}
            disabled={venue.busy}
          >
            <Upload className="h-4 w-4" />
            {scene.beforeUrl ? '更换场地照片' : '上传我的场地'}
          </Button>
        </div>

        {/* 上传中 / 失败：保留预览与重试入口 */}
        {venue.img && (
          <div className="mb-3">
            <PendingImageBar
              img={venue.img}
              onRetry={venue.retry}
              onRemove={venue.clear}
              okHint="照片已就绪…"
            />
          </div>
        )}

        {scene.beforeUrl ? (
          <div className="flex items-center gap-3 rounded-xl border bg-muted/20 p-2.5">
            <div className="overflow-hidden rounded-lg border max-w-36 shrink-0">
              <img {...sampleImg(scene.beforeUrl, '144px')} alt="当前场地" className="aspect-[3/2] w-full object-cover" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-foreground truncate">当前生效场地照片</p>
              <p
                className="mt-0.5 line-clamp-2 whitespace-pre-wrap break-words text-[11px] text-muted-foreground"
                title={scene.notes ? `布置想法：${scene.notes}` : undefined}
              >
                {scene.notes ? `布置想法：${scene.notes}` : '上传照片并写布置想法，生成效果图时小灵会参考'}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => {
                    setUploadNote(scene.notes || '');
                    setUploadDialogOpen(true);
                  }}
                >
                  更换
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                  onClick={() => {
                    setScene({ beforeUrl: undefined, afterUrl: undefined, isExample: false });
                    toast.info('已移除当前场地照片');
                  }}
                >
                  移除
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed bg-muted/30 p-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-2">
              <Upload className="h-4 w-4 text-primary" />
              还没有场地照片？点击右上角上传，或直接选用下方现成场地
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-7 shrink-0 text-xs"
              onClick={() => {
                setUploadNote(scene.notes || '');
                setUploadDialogOpen(true);
              }}
            >
              去上传
            </Button>
          </div>
        )}

        {/* 还没选场地？示例场地推荐区（最多 3 张，紧凑展示，不挤压上传与布置操作） */}
        <div className="mt-3 border-t pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">
              {scene.beforeUrl ? '换个示例场地再试：' : '还没选场地？先用示例场地图试试：'}
            </p>
            <Link
              to={`/resources?tab=local&${fromQuery(data.id ?? '', 'scene')}`}
              className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              更多场地与服务
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {VENUE_SAMPLES.map((s) => (
              <div
                key={s.id}
                className="flex flex-col overflow-hidden rounded-xl border transition-colors hover:border-primary/40"
              >
                <button
                  type="button"
                  disabled={generating || venue.busy}
                  onClick={() => requestApplySample(s)}
                  className="block w-full disabled:cursor-not-allowed disabled:opacity-50"
                  aria-label={`选用 ${s.name} 的场地图`}
                >
                  <img
                    {...sampleImg(s.before, '160px')}
                    alt={`${s.name}照片`}
                    loading="lazy"
                    className="aspect-[3/2] w-full object-cover"
                  />
                </button>
                <div className="min-w-0 px-2 pt-1.5">
                  <p className="truncate text-xs font-medium">{s.name}</p>
                  <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-muted-foreground">
                    <MapPin className="h-2.5 w-2.5 shrink-0" />
                    {s.region}
                    <Users className="ml-1 h-2.5 w-2.5 shrink-0" />
                    {s.capacity}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewSample(s)}
                  className="mt-1.5 flex w-full items-center justify-center gap-1 border-t px-2 py-1.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/5"
                >
                  <Eye className="h-3 w-3" />
                  查看场地
                </button>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
            示例场地仅用于快速体验布置（选用只更换底图，不会自动生成效果图）；真实场地可从「更多场地与服务」按地区查找。
          </p>
        </div>
      </CollapsibleSection>

      {/* 现成场地布置效果查看（静态前后对比，不调用生图） */}
      <Dialog open={previewSample !== null} onOpenChange={(o) => !o && setPreviewSample(null)}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="text-left">{previewSample?.name}</DialogTitle>
            <DialogDescription className="text-left">
              {previewSample?.desc}（{previewSample?.region} · 参考 {previewSample?.capacity}）；拖动分割线查看同一空间的布置前后变化
            </DialogDescription>
          </DialogHeader>
          {previewSample && (
            <CompareCanvas
              beforeUrl={previewSample.before}
              afterUrl={previewSample.after}
              className="aspect-[3/2] w-full rounded-xl"
            />
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground">
              选用只更换场地底图，不会自动生成效果图；历史图片与聊天完整保留。
            </p>
            <Button
              size="sm"
              className="shrink-0"
              disabled={generating}
              onClick={() => {
                const s = previewSample;
                setPreviewSample(null);
                if (s) requestApplySample(s);
              }}
            >
              <ImagePlus className="h-4 w-4" />
              选用这张场地图
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 已有活动更换场地底图：说明影响并确认（历史图片与聊天保留；选图不代表预订成功） */}
      <AlertDialog open={confirmSample !== null} onOpenChange={(o) => !o && setConfirmSample(null)}>
        <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>更换场地照片？</AlertDialogTitle>
            <AlertDialogDescription>
              将把场地底图更换为「{confirmSample?.name}」。原有效果图与新场地不再对应；历史图片和聊天记录会完整保留，选图不代表预订成功，也不会自动加入场租费用。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>先不换</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmSample) applySample(confirmSample);
                setConfirmSample(null);
              }}
            >
              确认更换
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
