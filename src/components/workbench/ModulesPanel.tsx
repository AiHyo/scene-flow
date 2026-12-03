import { ImageIcon, Wallet } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import BudgetModule from '@/components/workbench/BudgetModule';
import PlanModule from '@/components/workbench/PlanModule';
import SceneModule from '@/components/workbench/SceneModule';
import type { useChatActions } from '@/hooks/useChatActions';
import type { useChatWriteback } from '@/hooks/useChatWriteback';
import type { ProjectPersistence } from '@/hooks/useProjectPersistence';
import { knownTotal } from '@/services/budgetMath';
import type { ProjectData } from '@/types/types';

type ChatActions = ReturnType<typeof useChatActions>;

export interface ModulesPanelProps
  extends Pick<ProjectPersistence, 'patch' | 'patchNow' | 'getLatestData'>,
    Pick<
      ChatActions,
      | 'reqSignal'
      | 'reqEditSignal'
      | 'sceneSignal'
      | 'schemeSignal'
      | 'themeSignal'
      | 'copiesSignal'
      | 'logTaskToChat'
      | 'logUserRequest'
      | 'triggerSceneFromAi'
    >,
    Pick<ReturnType<typeof useChatWriteback>, 'uploadSceneOnly'> {
  data: ProjectData;
  modTab: string | null;
  handleModTab: (v: string) => void;
  taskLocked: boolean;
  beginTask: (label: string) => void;
  endTask: () => void;
  allCollapsed: boolean;
  freshTabs: Array<'plan' | 'scene' | 'budget'>;
}

/* 成果栏页签内容（桌面右栏与移动主区共用同一份，受控页签状态同步） */
export default function ModulesPanel({
  data,
  modTab,
  handleModTab,
  patch,
  patchNow,
  getLatestData,
  reqSignal,
  reqEditSignal,
  sceneSignal,
  schemeSignal,
  themeSignal,
  copiesSignal,
  logTaskToChat,
  logUserRequest,
  triggerSceneFromAi,
  uploadSceneOnly,
  taskLocked,
  beginTask,
  endTask,
  allCollapsed,
  freshTabs,
}: ModulesPanelProps) {
  /* 底部双列 Bento 速览卡数据（实时由当前项目场景图与预算明细派生，无假数据） */
  const previewThumb = data.scene?.afterUrl || data.scene?.beforeUrl || null;
  const budgetItems = data.budget?.items ?? [];
  const budgetSpent = knownTotal(budgetItems);
  const budgetLimit = data.budget?.limit ?? null;
  const budgetPct = budgetLimit && budgetLimit > 0 ? Math.min(100, Math.round((budgetSpent / budgetLimit) * 100)) : null;

  return (
    /* @container：模块按成果栏自身宽度切换布局（窄=单列紧凑、宽=多列完整），与视口断点无关 */
    <Tabs value={modTab ?? (data.intent === 'venue' ? 'scene' : 'plan')} onValueChange={handleModTab} className="@container w-full">
      {/* 移动端与中等屏显示局部页签条；桌面宽屏（lg+）已移入顶部栏居中胶囊切换，避免双份重复 */}
      <div className="px-1 md:px-0 lg:hidden">
        <TabsList className="h-11 w-full justify-start gap-1 overflow-x-auto rounded-full bg-muted/80 p-1 md:w-fit">
          <TabsTrigger value="plan" className="min-h-9 flex-1 rounded-full px-4 text-sm font-medium data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm md:flex-none">活动方案</TabsTrigger>
          <TabsTrigger value="scene" className="min-h-9 flex-1 rounded-full px-4 text-sm font-medium data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm md:flex-none">场景布置</TabsTrigger>
          <TabsTrigger value="budget" className="min-h-9 flex-1 rounded-full px-4 text-sm font-medium data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm md:flex-none">预算与准备</TabsTrigger>
        </TabsList>
      </div>
      <div className="mt-4 px-1 md:mt-3 lg:mt-0 md:px-0">
        <TabsContent value="plan" className="mt-0 flex flex-col gap-5" id="mod-plan">
          {/* 底部双列 Bento 状态速览（实景缩略 + 预算进度条），点卡直达对应页签 */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleModTab('scene')}
              className="sf-card sf-card-hover flex items-center justify-between gap-2.5 rounded-2xl p-3.5 text-left"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground">场地布置预览</p>
                <p className="mt-1 truncate text-[11px] text-muted-foreground">
                  {data.scene?.afterUrl ? '已生成效果图' : data.scene?.beforeUrl ? '已传场地底图' : '点击上传场地照'}
                </p>
              </div>
              {previewThumb ? (
                <img src={previewThumb} alt="场地缩略图" className="h-12 w-16 shrink-0 rounded-xl object-cover shadow-2xs" />
              ) : (
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <ImageIcon className="h-5 w-5" />
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleModTab('budget')}
              className="sf-card sf-card-hover flex flex-col justify-between gap-2 rounded-2xl p-3.5 text-left"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-bold text-foreground">预算进度</span>
                <Wallet className="h-3.5 w-3.5 shrink-0 text-primary" />
              </div>
              <div>
                <div className="flex items-baseline justify-between gap-1">
                  <span className="truncate text-sm font-bold text-foreground">
                    {budgetSpent > 0 ? `¥${budgetSpent.toLocaleString('zh-CN')}` : '待估算'}
                  </span>
                  {budgetLimit != null && (
                    <span className="shrink-0 text-[11px] font-medium text-primary">
                      {budgetPct != null ? `${budgetPct}%` : `上限 ¥${budgetLimit.toLocaleString('zh-CN')}`}
                    </span>
                  )}
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-300"
                    style={{ width: `${budgetPct ?? (budgetSpent > 0 ? 35 : 8)}%` }}
                  />
                </div>
              </div>
            </button>
          </div>
          <PlanModule
            data={data}
            patch={patch}
            getLatestData={getLatestData}
            /* 选用对话中给过的主题建议（「就用第二个」）靠它解析；缺失时 resolveSelectedTheme 永远落空、改调模型 */
            chatLog={data.chatLog}
            openSignal={reqSignal}
            reqEditSignal={reqEditSignal}
            copiesSignal={copiesSignal}
            schemeSignal={schemeSignal}
            themeSignal={themeSignal}
            onTaskLog={logTaskToChat}
            onUserRequest={logUserRequest}
            taskLocked={taskLocked}
            onTaskBegin={beginTask}
            onTaskEnd={endTask}
            allCollapsed={allCollapsed}
            fresh={freshTabs.includes('plan')}
          />
        </TabsContent>
        <TabsContent value="scene" className="mt-0" id="mod-scene">
          <SceneModule
            data={data}
            patchNow={patchNow}
            genSignal={sceneSignal}
            onUploadOnly={uploadSceneOnly}
            onGenerate={triggerSceneFromAi}
            onUserRequest={logUserRequest}
            onTaskLog={logTaskToChat}
            taskLocked={taskLocked}
            allCollapsed={allCollapsed}
            fresh={freshTabs.includes('scene')}
          />
        </TabsContent>
        <TabsContent value="budget" className="mt-0" id="mod-budget">
          <BudgetModule
            data={data}
            patch={patch}
            patchNow={patchNow}
            allCollapsed={allCollapsed}
            fresh={freshTabs.includes('budget')}
          />
        </TabsContent>
      </div>
    </Tabs>
  );
}
