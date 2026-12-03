import { useCallback, useEffect, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { toast } from 'sonner';
import type { VenueSample } from '@/data/venueSamples';
import { usePendingImage } from '@/hooks/usePendingImage';
import type { SceneState } from '@/types/types';

export interface VenueUploadParams {
  scene: SceneState;
  setScene: (p: Partial<SceneState>) => void;
  /** 生图进行中：禁用拖拽上传与示例场地选用 */
  generating: boolean;
}

/** 场地照片：上传弹窗状态、四态上传状态机（失败保留文件可重试，成功才绑定场地）、示例场地预览与更换确认 */
export function useVenueUpload({ scene, setScene, generating }: VenueUploadParams) {
  /** 右上角上传弹窗状态 */
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  /** 弹窗内填写的场地布置诉求与说明 */
  const [uploadNote, setUploadNote] = useState('');

  /* ---------- 上传场地照片（统一四态状态机：失败保留文件可重试，成功才绑定场地） ---------- */
  const venue = usePendingImage('venue');

  const onDrop = useCallback(
    (files: File[]) => {
      void venue.pick(files[0]);
    },
    [venue]
  );

  /* 上传成功 → 绑定为原始场地；替换已有照片时旧效果图立即作废（保留布置输入与分割位置等已保存字段） */
  useEffect(() => {
    const pi = venue.img;
    if (pi?.status === 'ok' && pi.url) {
      if (scene.beforeUrl && scene.beforeUrl !== pi.url) {
        toast.info('已更换场地照片，原布置效果图不再对应，可重新生成');
      }
      setScene({ ...scene, beforeUrl: pi.url, isExample: false });
      venue.clear();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venue.img?.status, venue.img?.url]);

  const { getRootProps, getInputProps, isDragActive, open: openPicker } = useDropzone({
    onDrop,
    accept: { 'image/*': ['.jpeg', '.jpg', '.png', '.webp'] },
    maxFiles: 1,
    multiple: false,
    disabled: venue.busy || generating,
  });

  /* 现成场地选用：直接秒级选用预设高质量场地原图，无需前端重复二次转存与压缩，零卡顿 */
  const [previewSample, setPreviewSample] = useState<VenueSample | null>(null);
  /* 已有活动更换底图时先说明影响并确认；未选过场地则直接选用（历史图片与聊天全程保留） */
  const [confirmSample, setConfirmSample] = useState<VenueSample | null>(null);
  const applySample = useCallback(
    (s: VenueSample) => {
      if (generating) return;
      setScene({ ...scene, beforeUrl: s.before, isExample: false });
      toast.success(`已选用「${s.name}」作为新场地，历史效果图已在 AI 对话中为你保存`);
    },
    [generating, setScene]
  );
  const requestApplySample = useCallback(
    (s: VenueSample) => {
      if (generating) return;
      if (scene.beforeUrl && scene.beforeUrl !== s.before) {
        setConfirmSample(s);
      } else {
        applySample(s);
      }
    },
    [generating, scene.beforeUrl, applySample]
  );

  return {
    uploadDialogOpen,
    setUploadDialogOpen,
    uploadNote,
    setUploadNote,
    venue,
    /* 已有照片时的「重新选择」：调用 dropzone 自带 open()（原 pickRef 从未绑定任何 input，按钮无效） */
    openPicker,
    getRootProps,
    getInputProps,
    isDragActive,
    previewSample,
    setPreviewSample,
    confirmSample,
    setConfirmSample,
    applySample,
    requestApplySample,
  };
}

export type VenueUpload = ReturnType<typeof useVenueUpload>;
