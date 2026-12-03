import { Loader2, Sparkles, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { sampleImg } from '@/data/venueSamples';
import type { VenueUpload } from '@/hooks/useVenueUpload';
import { cn } from '@/lib/utils';
import type { SceneState } from '@/types/types';

export type VenueUploadDialogProps = Pick<
  VenueUpload,
  'uploadDialogOpen' | 'setUploadDialogOpen' | 'uploadNote' | 'setUploadNote' | 'venue' | 'openPicker' | 'getRootProps' | 'getInputProps' | 'isDragActive'
> & {
  scene: SceneState;
  setScene: (p: Partial<SceneState>) => void;
  /** 上传/更换场地照片后：直达 AI 对话发送图文消息开启深度对话（独立场景页流程） */
  onUploadAndChat?: (imageUrl: string, note?: string) => void;
  /** 工作区内上传/更换照片：仅更新当前活动场地原图与布置说明，不发送 AI 消息、不导航（由用户另行主动触发生成/对话） */
  onUploadOnly?: (imageUrl: string, note?: string) => void;
};

/** 场景布置：右上角上传场地照片弹窗（嵌套诉求说明，确认后一键直跳 AI 对话以用户身份发送图文） */
export default function VenueUploadDialog({
  scene,
  setScene,
  onUploadAndChat,
  onUploadOnly,
  uploadDialogOpen,
  setUploadDialogOpen,
  uploadNote,
  setUploadNote,
  venue,
  openPicker,
  getRootProps,
  getInputProps,
  isDragActive,
}: VenueUploadDialogProps) {
  return (
    <Dialog open={uploadDialogOpen} onOpenChange={setUploadDialogOpen}>
      <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-left">
            {onUploadOnly ? '上传 / 更换场地照片' : '上传我的场地照片并开启对话'}
          </DialogTitle>
          <DialogDescription className="text-left">
            {onUploadOnly
              ? '照片仅更新当前活动的场地原图与布置说明，不会发送给 AI，也不会创建新活动；需要生成布置效果时请再点击「生成布置效果图」。'
              : '上传真实拍摄的场地照片，并填写初步的想法或诉求，确认后将直接进入 AI 对话开启多轮深度策划。'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 py-2">
          {/* 照片上传/选取区 */}
          <div>
            <label className="text-xs font-medium text-foreground mb-1.5 block">场地照片</label>
            {venue.img?.url || scene.beforeUrl ? (
              <div className="flex items-center gap-3 rounded-xl border bg-muted/20 p-2.5">
                <div className="overflow-hidden rounded-lg border max-w-28 shrink-0">
                  <img
                    {...sampleImg(venue.img?.url || scene.beforeUrl || '', '112px')}
                    alt="场地预览"
                    className="aspect-[3/2] w-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-foreground truncate">
                    {venue.busy ? '正在上传中…' : '照片已就绪'}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-2 h-7 px-2 text-xs"
                    onClick={openPicker}
                    disabled={venue.busy}
                  >
                    重新选择
                  </Button>
                  {/* open() 需要已挂载的 input：有照片时拖放区不渲染，这里补一个隐藏的 */}
                  <input {...getInputProps()} />
                </div>
              </div>
            ) : (
              <div
                {...getRootProps()}
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors',
                  isDragActive ? 'border-primary bg-primary/5' : 'hover:border-primary/40',
                  venue.busy && 'pointer-events-none opacity-60'
                )}
              >
                <input {...getInputProps()} />
                {venue.busy ? (
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                ) : (
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Upload className="h-4 w-4" />
                  </span>
                )}
                <div>
                  <p className="text-xs font-medium">{venue.busy ? '正在上传…' : '点击或拖拽上传场地照片'}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">支持 JPG / PNG / WEBP，最大 1MB</p>
                </div>
              </div>
            )}
          </div>

          {/* 无照片时的轻提示：示例场地的唯一入口在面板「换个示例场地」（避免与弹窗重复） */}
          {!venue.img?.url && !scene.beforeUrl && (
            <button
              type="button"
              onClick={() => setUploadDialogOpen(false)}
              className="w-full rounded-lg border border-dashed px-3 py-2 text-left text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
            >
              没有场地照片？关闭本窗口，在下方「换个示例场地」直接选用系统预设空场景 →
            </button>
          )}

          {/* 场地布置想法或诉求（工作区内为「布置说明」，仅保存不发送）：保留简单一行 */}
          <div>
            <label className="text-xs font-medium text-foreground mb-1.5 block">
              {onUploadOnly ? '布置说明（选填，仅保存到当前活动）' : '布置想法或诉求（选填）'}
            </label>
            <Input
              placeholder="一句话说说布置想法，如：入口签到、主舞台风格、气球色系…"
              value={uploadNote}
              onChange={(e) => setUploadNote(e.target.value)}
              className="text-xs"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setUploadDialogOpen(false)}
          >
            取消
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={venue.busy || (!venue.img?.url && !scene.beforeUrl)}
            onClick={() => {
              const targetUrl = venue.img?.url || scene.beforeUrl;
              if (!targetUrl) {
                toast.error('请先上传场地照片');
                return;
              }
              setUploadDialogOpen(false);
              if (onUploadOnly) {
                /* 工作区：仅更新场地原图与布置说明，不发 AI 消息、不导航 */
                onUploadOnly(targetUrl, uploadNote);
              } else if (onUploadAndChat) {
                onUploadAndChat(targetUrl, uploadNote);
              } else {
                setScene({ ...scene, beforeUrl: targetUrl, notes: uploadNote, isExample: false });
                toast.success('场地已绑定');
              }
            }}
          >
            {onUploadOnly ? (
              <>
                <Upload className="h-3.5 w-3.5 mr-1" />
                保存照片
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5 mr-1" />
                确认并发送给 AI 伙伴
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
