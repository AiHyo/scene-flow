import CopiesSection from '@/components/workbench/plan/CopiesSection';
import DirectionsSection from '@/components/workbench/plan/DirectionsSection';
import PlanConfirmDialog from '@/components/workbench/plan/PlanConfirmDialog';
import RequirementsCard from '@/components/workbench/plan/RequirementsCard';
import ScheduleSection from '@/components/workbench/plan/ScheduleSection';
import type { PlanSectionProps } from '@/components/workbench/plan/sectionProps';
import SupplementDialog from '@/components/workbench/plan/SupplementDialog';
import ThemeSection from '@/components/workbench/plan/ThemeSection';
import { type PlanGenerationOptions, usePlanGeneration } from '@/hooks/usePlanGeneration';
import { type RequirementsEditorOptions, useRequirementsEditor } from '@/hooks/useRequirementsEditor';

interface PlanModuleProps extends PlanGenerationOptions, RequirementsEditorOptions {
  /** 全部收起 */
  allCollapsed?: boolean;
  /** 新内容红点提示 */
  fresh?: boolean;
}

export default function PlanModule({ data, patch, getLatestData, openSignal, reqEditSignal, schemeSignal, themeSignal, copiesSignal, chatLog, onTaskLog, onUserRequest, taskLocked, onTaskBegin, onTaskEnd, allCollapsed, fresh }: PlanModuleProps) {
  /* 需求摘要常驻条与「全部字段」抽屉：草稿、保存、预算上限同步、定位未知项 */
  const {
    req,
    reqOpen,
    draft,
    reqBodyRef,
    setDraftValue,
    setDraftRV,
    openReqDrawer,
    cancelReqDrawer,
    saveReqDrawer,
    resolveTypePending,
  } = useRequirementsEditor({ data, patch, openSignal, reqEditSignal });
  /* AI 生成流程：方向 / 主题 / 完整方案 / 文案、替换确认、补充卡、待确认恢复、对话 *Signal */
  const {
    genLoading,
    confirmRef,
    confirmState,
    setConfirmState,
    genDirections,
    tryGenTheme,
    genScheme,
    doGenScheme,
    tryGenCopies,
    hasCopies,
    suppOpen,
    setSuppOpen,
    suppSelected,
    setSuppSelected,
    suppDraft,
    setSuppDraft,
    suppMissing,
    applySuppAndGen,
  } = usePlanGeneration({ data, patch, getLatestData, schemeSignal, themeSignal, copiesSignal, chatLog, onTaskLog, onUserRequest, taskLocked, onTaskBegin, onTaskEnd });
  /* 卡片展开/收起：随项目持久化（data.ui.collapsed）；allCollapsed 为全局收起 */
  const uiC = data.ui?.collapsed ?? {};
  const secOpen = (k: string) => !(allCollapsed || uiC[k]);
  const toggleSec = (k: string, next: boolean) =>
    patch({ ui: { ...data.ui, collapsed: { ...uiC, [k]: !next } } });
  const section: PlanSectionProps = { data, patch, secOpen, toggleSec, fresh };

  return (
    <div className="flex flex-col gap-6">
      {/* ============ 需求摘要：现代彩色条件胶囊条 ============ */}
      <RequirementsCard
        data={data}
        req={req}
        reqOpen={reqOpen}
        draft={draft}
        reqBodyRef={reqBodyRef}
        setDraftValue={setDraftValue}
        setDraftRV={setDraftRV}
        openReqDrawer={openReqDrawer}
        cancelReqDrawer={cancelReqDrawer}
        saveReqDrawer={saveReqDrawer}
        resolveTypePending={resolveTypePending}
      />

      {/* 生成完整方案前的补充卡：只列缺失项，可跳过直接要初稿（与对话内请求同一套引导） */}
      <SupplementDialog
        suppOpen={suppOpen}
        setSuppOpen={setSuppOpen}
        suppSelected={suppSelected}
        setSuppSelected={setSuppSelected}
        suppDraft={suppDraft}
        setSuppDraft={setSuppDraft}
        suppMissing={suppMissing}
        applySuppAndGen={applySuppAndGen}
        doGenScheme={doGenScheme}
      />

      {/* ============ 候选方向 ============ */}
      <DirectionsSection {...section} taskLocked={taskLocked} genLoading={genLoading} genDirections={genDirections} genScheme={genScheme} />

      {/* ============ 主题 ============ */}
      <ThemeSection {...section} taskLocked={taskLocked} genLoading={genLoading} tryGenTheme={tryGenTheme} setConfirmState={setConfirmState} />

      {/* ============ 流程时间轴 ============ */}
      <ScheduleSection {...section} setConfirmState={setConfirmState} />

      {/* ============ 文案 ============ */}
      <CopiesSection
        {...section}
        taskLocked={taskLocked}
        genLoading={genLoading}
        tryGenCopies={tryGenCopies}
        hasCopies={hasCopies}
        setConfirmState={setConfirmState}
      />

      {/* 真实 UI 警示确认弹窗（替代原生 window.confirm） */}
      <PlanConfirmDialog confirmState={confirmState} setConfirmState={setConfirmState} confirmRef={confirmRef} />
    </div>
  );
}
