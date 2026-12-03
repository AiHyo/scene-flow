import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import AiAssistant from '@/components/workbench/AiAssistant';
import ModulesPanel from '@/components/workbench/ModulesPanel';
import PreviewDialog from '@/components/workbench/PreviewDialog';
import VersionConflictDialog from '@/components/workbench/VersionConflictDialog';
import WorkbenchHeader from '@/components/workbench/WorkbenchHeader';
import { useAuth } from '@/contexts/AuthContext';
import { useChatActions } from '@/hooks/useChatActions';
import { useChatLog } from '@/hooks/useChatLog';
import { useChatWriteback } from '@/hooks/useChatWriteback';
import { usePanelWidth } from '@/hooks/usePanelWidth';
import { useProjectPersistence } from '@/hooks/useProjectPersistence';
import { cn } from '@/lib/utils';
import { getAiStatus, listProjects } from '@/services/api';
import { clearReturnContext, getReturnContext, saveReturnContext } from '@/services/returnContext';

export default function Workbench() {
  const { id } = useParams<{ id: string }>();
  const { ready: authReady, userId, profile } = useAuth();

  /* 项目文档加载与持久化（防抖 + 串行队列 + 乐观锁 + 冲突处理 + 离开前保存），见 useProjectPersistence */
  const {
    loading,
    notFound,
    title,
    data,
    setData,
    saveState,
    savedAt,
    versionConflict,
    saveTimer,
    dirtyRef,
    persist,
    scheduleSave,
    handleLoadLatest,
    handleOverwrite,
    patch,
    patchNow,
    getLatestData,
    onTitleChange,
  } = useProjectPersistence({ id, authReady, userId });
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPanel, setAiPanel] = useState(true);
  const {
    panelW,
    panelExpanded,
    setPanelExpanded,
    expandedW,
    panelScrollRef,
    onPanelResizeStart,
    onPanelResizeMove,
    onPanelResizeEnd,
  } = usePanelWidth();
  /* 桌面/移动判定：成果模块与 AI 面板只挂载一份实例。
   * 此前桌面 aside（hidden md:block）与移动容器（md:hidden）同时嵌入 modulesPanel/AiAssistant，
   * CSS 隐藏不卸载 → 组件双实例 → effect 双触发（「先选候选方向」回复两次、任务重复执行的根因） */
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const fn = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  /* 成果栏页签（受控：对话区按钮可直接切页签，桌面/移动两处 Tabs 同步） */
  const [modTab, setModTab] = useState<string | null>(null);
  /* 有新成果更新的模块页签（收起卡片的红点提示；切到该页签即清除） */
  const [freshTabs, setFreshTabs] = useState<Array<'plan' | 'scene' | 'budget'>>([]);
  /* 全部收起：随项目持久化（data.ui.allCollapsed），进入时恢复 */
  const [allCollapsed, setAllCollapsed] = useState(false);
  useEffect(() => {
    setAllCollapsed(!!data?.ui?.allCollapsed);
  }, [data?.ui?.allCollapsed]);
  const allCollapsedRef = useRef(allCollapsed);
  allCollapsedRef.current = allCollapsed;
  const toggleAllCollapsed = useCallback(() => {
    setAllCollapsed((prev) => !prev);
  }, []);
  const handleModTab = useCallback((v: string) => {
    setModTab(v);
    setFreshTabs((prev) => prev.filter((m) => m !== v));
  }, []);
  /* ===== 跨页返回上下文：离开工作区时保存（供合作伙伴/灵感库等页面「返回当前活动」） =====
   * 恢复入口：/workbench/:id?tab=xx&restore=1（返回条/导航生成），恢复页签+滚动位置+输入草稿（草稿在 AiAssistant 内自管） */
  const [searchParams] = useSearchParams();
  /* 上下文页签：用户实际所在页签（未点过时按意图推断默认值，与 Tabs value 同源，不落 plan 假默认） */
  const effTab = modTab ?? (data?.intent === 'venue' ? 'scene' : 'plan');
  const ctxRef = useRef({ id: id ?? '', title: '', tab: null as string | null });
  ctxRef.current = { id: id ?? '', title, tab: effTab };
  useEffect(() => {
    if (id) {
      try {
        sessionStorage.setItem('sf-last-workbench', id);
      } catch {
        /* ignore */
      }
    }
    const restore = searchParams.get('restore') === '1';
    const urlTab = searchParams.get('tab');
    if (urlTab === 'plan' || urlTab === 'scene' || urlTab === 'budget') {
      /* 预览/待完善事项直达指定成果页签（优先于历史上下文） */
      setModTab(urlTab);
    } else {
      const ctx = getReturnContext();
      if (restore && ctx && ctx.projectId === id) {
        if (ctx.tab) setModTab(ctx.tab);
      }
    }
    return () => {
      if (ctxRef.current.id) {
        saveReturnContext({
          projectId: ctxRef.current.id,
          projectTitle: ctxRef.current.title,
          tab: ctxRef.current.tab,
          scrollY: window.scrollY,
        });
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  /* restore=1 且数据加载完成后：恢复离开时的滚动位置（一次） */
  const restoreScrollRef = useRef(searchParams.get('restore') === '1');
  useEffect(() => {
    if (loading || !restoreScrollRef.current || !id) return;
    restoreScrollRef.current = false;
    const ctx = getReturnContext();
    const y = ctx?.projectId === id ? (ctx.scrollY ?? 0) : 0;
    requestAnimationFrame(() => window.scrollTo({ top: y }));
    clearReturnContext();
  }, [loading, id]);
  /* ===== 全局单任务排它锁 =====
   * 同一活动同一时间只允许一个 AI 生成任务（首轮/普通对话/方向/方案/文案/生图统一管理）。
   * aiTask 为文本生成任务（组件内状态）；sceneBusy 由持久化 genTask 派生（切页/刷新仍在）。
   * 任务进行中：全部生成入口与消息发送禁用、显示当前任务，允许阅读切页与编辑草稿。 */
  const [aiTask, setAiTask] = useState<{ label: string } | null>(null);
  const sceneBusy = data?.scene?.genTask?.status === 'querying';
  const taskLocked = !!aiTask || sceneBusy;
  const taskLabel = aiTask?.label ?? '布置效果图生成中…';
  const beginTask = useCallback((label: string) => setAiTask({ label }), []);
  const endTask = useCallback(() => setAiTask(null), []);

  /* 顶部「最近活动」切换列表 */
  const [recentProjects, setRecentProjects] = useState<Array<{ id: string; title: string }>>([]);
  useEffect(() => {
    if (!authReady || !userId) return;
    /* 与项目主数据加载并行：不阻塞首屏渲染（原本串行等待，拖慢进入速度） */
    void listProjects(5)
      .then((rows) => setRecentProjects(rows.map((r) => ({ id: r.id, title: r.title }))))
      .catch(() => undefined);
  }, [authReady, userId, id]);

  /* 成果预览：默认当前工作区宽弹窗（iframe 同源加载预览页 embed 模式；关闭后本页状态零丢失） */
  const [previewOpen, setPreviewOpen] = useState(false);

  /* 新建进入标记（一次性消费）：仅创建后首次进入允许首条消息自动回应 */
  const [freshEnter] = useState(() => {
    try {
      if (sessionStorage.getItem('sf-fresh-workbench') === id) {
        sessionStorage.removeItem('sf-fresh-workbench');
        return true;
      }
    } catch {
      /* sessionStorage 不可用时按刷新处理，不自动响应 */
    }
    return false;
  });

  /* AI 运行模式：demo = 后端未配置模型密钥，AI 内容为预置示例（顶栏标注） */
  const [aiMode, setAiMode] = useState<'live' | 'demo' | null>(null);
  useEffect(() => {
    let alive = true;
    void getAiStatus()
      .then((s) => alive && setAiMode(s.mode))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  /* 全部收起状态持久化（跳过初始恢复渲染） */
  const allCollapsedInit = useRef(allCollapsed);
  useEffect(() => {
    if (allCollapsedInit.current === allCollapsed) return;
    allCollapsedInit.current = allCollapsed;
    setData((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ui: { ...prev.ui, allCollapsed } };
      void persist(title, next);
      return next;
    });
  }, [allCollapsed, persist, title]);

  const { appendChat, patchChat, updateChat } = useChatLog({ data, setData, title, persist, saveTimer, profile });

  const {
    reqSignal,
    reqEditSignal,
    sceneSignal,
    schemeSignal,
    themeSignal,
    copiesSignal,
    handleCopiesFromChat,
    openRequirements,
    openSceneFromChat,
    triggerSceneFromAi,
    openModuleTab,
    handleSchemeFromChat,
    handleThemeFromChat,
    logTaskToChat,
    logUserRequest,
  } = useChatActions({
    id,
    data,
    patch,
    patchNow,
    appendChat,
    patchChat,
    aiTask,
    taskLocked,
    taskLabel,
    modTab,
    setModTab,
    setAiPanel,
    setAiOpen,
    setFreshTabs,
    setAllCollapsed,
    setPreviewOpen,
  });

  const {
    syncConditions,
    uploadSceneOnly,
    applyAdjust,
    applyDraft,
    applySuggestedTheme,
    applySuggestedDirections,
    applySceneImage,
  } = useChatWriteback({
    data,
    setData,
    title,
    persist,
    saveTimer,
    scheduleSave,
    patch,
    patchNow,
    updateChat,
    setFreshTabs,
  });

  if (loading || !authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-3 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
        <span className="text-sm">正在载入活动…</span>
      </div>
    );
  }

  if (notFound || !data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4">
        <p className="text-sm text-muted-foreground">活动不存在或已被删除</p>
        <Button asChild variant="outline">
          <Link to="/projects">返回我的活动</Link>
        </Button>
      </div>
    );
  }

  /* 成果栏页签内容（桌面右栏与移动主区共用同一份，受控页签状态同步），见 ModulesPanel */
  const modulesPanel = (
    <ModulesPanel
      data={data}
      modTab={modTab}
      handleModTab={handleModTab}
      patch={patch}
      patchNow={patchNow}
      getLatestData={getLatestData}
      reqSignal={reqSignal}
      reqEditSignal={reqEditSignal}
      sceneSignal={sceneSignal}
      schemeSignal={schemeSignal}
      themeSignal={themeSignal}
      copiesSignal={copiesSignal}
      logTaskToChat={logTaskToChat}
      logUserRequest={logUserRequest}
      triggerSceneFromAi={triggerSceneFromAi}
      uploadSceneOnly={uploadSceneOnly}
      taskLocked={taskLocked}
      beginTask={beginTask}
      endTask={endTask}
      allCollapsed={allCollapsed}
      freshTabs={freshTabs}
    />
  );

  return (
    <div className="flex min-h-screen w-full flex-col bg-background md:h-dvh md:overflow-hidden">
      {/* 顶栏：左标题与保存胶囊 + 中段居中现代胶囊页签 + 右工具与高光预览入口 */}
      <WorkbenchHeader
        id={id}
        title={title}
        onTitleChange={onTitleChange}
        saveState={saveState}
        savedAt={savedAt}
        onRetrySave={() => persist(title, data)}
        aiMode={aiMode}
        effTab={effTab}
        handleModTab={handleModTab}
        freshTabs={freshTabs}
        recentProjects={recentProjects}
        setAiOpen={setAiOpen}
        aiPanel={aiPanel}
        setAiPanel={setAiPanel}
        panelExpanded={panelExpanded}
        setPanelExpanded={setPanelExpanded}
        allCollapsed={allCollapsed}
        toggleAllCollapsed={toggleAllCollapsed}
        onPreview={() => {
          if (dirtyRef.current && data && id && userId) {
            if (saveTimer.current) clearTimeout(saveTimer.current);
            void persist(title, data);
          }
          setPreviewOpen(true);
        }}
      />
      {/* 成果预览宽弹窗：不跳转页面；长内容在弹窗内滚动；独立页面为次级入口 */}
      <PreviewDialog id={id} title={title} previewOpen={previewOpen} setPreviewOpen={setPreviewOpen} />
      {/* 主体：桌面 = 左宽对话区（一屏高度贴合不溢出）+ 右可收起成果栏；移动 = 模块主区 + AI 抽屉 */}
      <div className="mx-auto flex w-full max-w-[1600px] flex-1 gap-0 px-0 md:min-h-0 md:gap-4 md:px-5">
        {/* 左：AI 对话协作区（独立悬浮工作室卡片，带柔和弥散投影） */}
        <div className="hidden min-h-0 min-w-0 flex-1 py-4 md:flex">
          <div className="sf-card h-full w-full overflow-hidden rounded-2xl">
            {isDesktop && (
            <AiAssistant
              data={data}
              activeTab={effTab as 'plan' | 'scene' | 'budget'}
              onChatLogAppend={appendChat}
              onChatLogUpdate={updateChat}
              onDraftApply={applyDraft}
              onSuggestedTheme={applySuggestedTheme}
              onSuggestedDirections={applySuggestedDirections}
              onSceneImage={applySceneImage}
              onConditionSync={syncConditions}
              onOpenRequirements={openRequirements}
              onOpenSceneGenerate={openSceneFromChat}
              onViewModule={openModuleTab}
              onAdjust={(card, action) => (action === 'apply' ? applyAdjust(card) : Promise.resolve({ ok: true, modules: [] }))}
              onSchemeGen={handleSchemeFromChat}
              onCopiesGen={handleCopiesFromChat}
              onThemeGen={handleThemeFromChat}
              onTriggerSceneGen={triggerSceneFromAi}
              onTaskBegin={beginTask}
              onTaskEnd={endTask}
              taskLocked={taskLocked}
              taskLabel={taskLabel}
              nickname={profile?.nickname ?? null}
              autoRespondEnabled={freshEnter}
            />
            )}
          </div>
        </div>

        {/* 右：成果栏（可拖拽调宽、可展开为宽视图；@container 按面板自身宽度切换布局，展开/收起不卸载组件不丢编辑状态） */}
        {aiPanel && (
          <aside
            ref={panelScrollRef}
            style={panelExpanded ? { width: expandedW } : { width: panelW }}
            className={cn(
              'relative hidden h-full shrink-0 overflow-y-auto py-4 pl-2 md:block'
            )}
          >
            {isDesktop && modulesPanel}
            {/* 拖拽手柄：仅窄视图显示；常驻可见抓握条，悬停放大变色并浮出提示，宽度按浏览器记忆 */}
            {!panelExpanded && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="拖拽调整成果栏宽度"
                title="拖拽调整两侧宽度"
                className="group absolute inset-y-0 left-0 z-10 flex w-3 -translate-x-1/2 cursor-col-resize touch-none items-center justify-center hover:bg-primary/10"
                onPointerDown={onPanelResizeStart}
                onPointerMove={onPanelResizeMove}
                onPointerUp={onPanelResizeEnd}
              >
                <span className="h-10 w-1 rounded-full bg-border transition-all duration-200 group-hover:h-16 group-hover:bg-primary/60" />
                <span className="pointer-events-none absolute left-4 top-1/2 z-20 -translate-y-1/2 whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-[11px] font-medium text-popover-foreground opacity-0 shadow-md transition-opacity duration-200 group-hover:opacity-100">
                  左右拖拽调整宽度
                </span>
              </div>
            )}
          </aside>
        )}

        {/* 移动端：模块主区（AI 对话经右上按钮以抽屉打开，界面连续不跳表单；单实例挂载防双触发） */}
        <div className="@container min-w-0 flex-1 px-3 pb-20 pt-4 md:hidden">
          {!isDesktop && modulesPanel}
        </div>
      </div>
      {/* 移动端 AI 助手 */}
      <Sheet open={aiOpen} onOpenChange={setAiOpen}>
        <SheetContent side="right" className="w-full p-0 md:hidden">
          <SheetHeader className="sr-only">
            <SheetTitle>AI 策划伙伴</SheetTitle>
          </SheetHeader>
          <div className={cn('h-full')}>
            <AiAssistant
              data={data}
              activeTab={effTab as 'plan' | 'scene' | 'budget'}
              onChatLogAppend={appendChat}
              onChatLogUpdate={updateChat}
              onDraftApply={applyDraft}
              onSuggestedTheme={applySuggestedTheme}
              onSuggestedDirections={applySuggestedDirections}
              onSceneImage={applySceneImage}
              onConditionSync={syncConditions}
              onOpenRequirements={openRequirements}
              onOpenSceneGenerate={openSceneFromChat}
              onViewModule={openModuleTab}
              onAdjust={(card, action) => (action === 'apply' ? applyAdjust(card) : Promise.resolve({ ok: true, modules: [] }))}
              onSchemeGen={handleSchemeFromChat}
              onCopiesGen={handleCopiesFromChat}
              onThemeGen={handleThemeFromChat}
              onTriggerSceneGen={triggerSceneFromAi}
              onTaskBegin={beginTask}
              onTaskEnd={endTask}
              taskLocked={taskLocked}
              taskLabel={taskLabel}
              nickname={profile?.nickname ?? null}
              autoRespondEnabled={freshEnter}
            />
          </div>
        </SheetContent>
      </Sheet>
      <VersionConflictDialog open={!!versionConflict} onLoadLatest={handleLoadLatest} onOverwrite={handleOverwrite} />
    </div>
  );
}
