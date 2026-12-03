import { useCallback, useRef } from 'react';
import SceneOptionsForm from '@/components/workbench/scene/SceneOptionsForm';
import SceneResult from '@/components/workbench/scene/SceneResult';
import type { SceneSectionProps } from '@/components/workbench/scene/sectionProps';
import VenueSection from '@/components/workbench/scene/VenueSection';
import VenueUploadDialog from '@/components/workbench/scene/VenueUploadDialog';
import { useSceneGeneration } from '@/hooks/useSceneGeneration';
import { useSceneOptions } from '@/hooks/useSceneOptions';
import { useVenueUpload } from '@/hooks/useVenueUpload';
import type { ProjectData, SceneState } from '@/types/types';

interface SceneModuleProps {
  data: ProjectData;
  /** 关键场景变更（滑块/生图快照/原图绑定/布置输入防抖到期）立即落库版本 */
  patchNow: (partial: Partial<ProjectData>) => void;
  /** 外部请求打开生成要求预览（对话区「生成布置效果」入口；用户确认才真正生图） */
  genSignal?: number;
  /** 上传/更换场地照片后：直达 AI 对话发送图文消息开启深度对话（独立场景页流程） */
  onUploadAndChat?: (imageUrl: string, note?: string) => void;
  /** 工作区内上传/更换照片：仅更新当前活动场地原图与布置说明，不发送 AI 消息、不导航（由用户另行主动触发生成/对话） */
  onUploadOnly?: (imageUrl: string, note?: string) => void;
  /** 共用生图流程（与对话内触发同源；按钮/对话/轮询统一走这里，含全局任务锁检查） */
  onGenerate?: (opts?: { density?: 'simple' | 'medium' | 'rich'; tags?: string[]; extra?: string }) => Promise<{ ok: boolean; message?: string; needsBefore?: boolean; busy?: boolean }>;
  /** 按钮触发生图前，先在会话流插入自然用户请求（与对话触发同一流程） */
  onUserRequest?: (msg: string) => void;
  /** 生图任务状态消息进会话（失败反馈等，携带成果标签） */
  onTaskLog?: (msg: string, actionTag?: { label: string; module: 'plan' | 'scene' | 'budget' }) => void;
  /** 全局任务锁：任一 AI 任务进行中禁用生图入口 */
  taskLocked?: boolean;

  /** 全部收起 */
  allCollapsed?: boolean;
  /** 新内容红点提示 */
  fresh?: boolean;
}

export default function SceneModule({ data, patchNow, genSignal, onUploadAndChat, onUploadOnly, onGenerate, onUserRequest, onTaskLog, taskLocked, allCollapsed, fresh }: SceneModuleProps) {
  const scene = data.scene ?? {};
  /* 卡片展开/收起：随项目持久化（data.ui.collapsed）；allCollapsed 为全局收起 */
  const uiC = data.ui?.collapsed ?? {};
  const secOpen = (k: string) => !(allCollapsed || uiC[k]);
  const toggleSec = (k: string, next: boolean) =>
    patchNow({ ui: { ...data.ui, collapsed: { ...uiC, [k]: !next } } });
  /* 最新 scene/patchNow 存 ref：防抖合并后基于最新值立即落库，避免闭包快照覆盖并发更新 */
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const patchNowRef = useRef(patchNow);
  patchNowRef.current = patchNow;

  /* 布置输入与对比分割位置：本地草稿 + 防抖立即落库（挂载恢复、卸载补写） */
  const {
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
    onComparePos,
  } = useSceneOptions({ scene, sceneRef, patchNowRef });

  const setScene = useCallback(
    (p: Partial<SceneState>) => patchNow({ scene: { ...scene, ...p } }),
    [patchNow, scene]
  );

  /* 生成布置效果图：提交 / 轮询 / 结果写回 / 恢复查询 / 下载 */
  const { generating, busy, generate, downloadAfter } = useSceneGeneration({
    data,
    scene,
    setScene,
    sceneRef,
    patchNowRef,
    genSignal,
    onGenerate,
    onUserRequest,
    onTaskLog,
    taskLocked,
    density,
    tags,
    extra,
  });

  /* 场地照片：上传状态机、上传弹窗、示例场地 */
  const venueUpload = useVenueUpload({ scene, setScene, generating });

  const section: SceneSectionProps = { data, scene, secOpen, toggleSec, fresh };

  return (
    /* 窄成果栏：左列与右列上下排列（照片在上、效果在下）；宽成果视图恢复两列对比 */
    <div className="grid gap-6 @4xl:grid-cols-2">
      {/* 左列 */}
      <div className="flex flex-col gap-6">
        {/* 场地照片（含现成场地布置效果查看、更换场地确认） */}
        <VenueSection
          {...section}
          generating={generating}
          setScene={setScene}
          venue={venueUpload.venue}
          setUploadNote={venueUpload.setUploadNote}
          setUploadDialogOpen={venueUpload.setUploadDialogOpen}
          previewSample={venueUpload.previewSample}
          setPreviewSample={venueUpload.setPreviewSample}
          confirmSample={venueUpload.confirmSample}
          setConfirmSample={venueUpload.setConfirmSample}
          applySample={venueUpload.applySample}
          requestApplySample={venueUpload.requestApplySample}
        />

        {/* 布置要求 */}
        <SceneOptionsForm
          {...section}
          taskLocked={taskLocked}
          style={style}
          setStyle={setStyle}
          extra={extra}
          setExtra={setExtra}
          tags={tags}
          density={density}
          setDensity={setDensity}
          customTag={customTag}
          setCustomTag={setCustomTag}
          persistSceneInput={persistSceneInput}
          toggleTag={toggleTag}
          addCustomTag={addCustomTag}
          busy={busy}
          generating={generating}
          generate={generate}
          downloadAfter={downloadAfter}
        />
      </div>

      {/* 右列：效果展示（含大图查看） */}
      <SceneResult
        {...section}
        taskLocked={taskLocked}
        style={style}
        tags={tags}
        extra={extra}
        onComparePos={onComparePos}
        busy={busy}
        generate={generate}
        downloadAfter={downloadAfter}
      />

      {/* 场景布置：右上角上传场地照片弹窗（嵌套诉求说明，确认后一键直跳 AI 对话以用户身份发送图文） */}
      <VenueUploadDialog
        scene={scene}
        setScene={setScene}
        onUploadAndChat={onUploadAndChat}
        onUploadOnly={onUploadOnly}
        uploadDialogOpen={venueUpload.uploadDialogOpen}
        setUploadDialogOpen={venueUpload.setUploadDialogOpen}
        uploadNote={venueUpload.uploadNote}
        setUploadNote={venueUpload.setUploadNote}
        venue={venueUpload.venue}
        openPicker={venueUpload.openPicker}
        getRootProps={venueUpload.getRootProps}
        getInputProps={venueUpload.getInputProps}
        isDragActive={venueUpload.isDragActive}
      />
    </div>
  );
}
