import type { Dispatch, SetStateAction } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock3,
  CloudOff,
  Loader2,
  Maximize2,
  MessageSquareHeart,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import type { SaveState } from '@/hooks/useProjectPersistence';
import { cn } from '@/lib/utils';

export interface WorkbenchHeaderProps {
  id: string | undefined;
  title: string;
  onTitleChange: (v: string) => void;
  saveState: SaveState;
  savedAt: string;
  /** 保存失败胶囊里的「重试」 */
  onRetrySave: () => void;
  aiMode: 'live' | 'demo' | null;
  effTab: string;
  handleModTab: (v: string) => void;
  freshTabs: Array<'plan' | 'scene' | 'budget'>;
  recentProjects: Array<{ id: string; title: string }>;
  setAiOpen: Dispatch<SetStateAction<boolean>>;
  aiPanel: boolean;
  setAiPanel: Dispatch<SetStateAction<boolean>>;
  panelExpanded: boolean;
  setPanelExpanded: Dispatch<SetStateAction<boolean>>;
  allCollapsed: boolean;
  toggleAllCollapsed: () => void;
  /** 「预览成果」：先冲刷未保存改动再打开预览弹窗 */
  onPreview: () => void;
}

/* 顶栏：左标题与保存胶囊 + 中段居中现代胶囊页签 + 右工具与高光预览入口 */
export default function WorkbenchHeader({
  id,
  title,
  onTitleChange,
  saveState,
  savedAt,
  onRetrySave,
  aiMode,
  effTab,
  handleModTab,
  freshTabs,
  recentProjects,
  setAiOpen,
  aiPanel,
  setAiPanel,
  panelExpanded,
  setPanelExpanded,
  allCollapsed,
  toggleAllCollapsed,
  onPreview,
}: WorkbenchHeaderProps) {
  const navigate = useNavigate();
  return (
    <header className="sticky top-0 z-40 shrink-0 border-b border-border/70 bg-card/90 backdrop-blur-md">
      <div className="mx-auto flex h-15 w-full max-w-[1600px] items-center gap-2 px-3 md:px-5">
        <Button asChild variant="ghost" size="icon" className="h-9 w-9 shrink-0 rounded-full" aria-label="返回">
          <Link to="/projects">
            <ArrowLeft className="h-4.5 w-4.5" />
          </Link>
        </Button>
        <Input
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          className="min-w-0 max-w-[180px] flex-1 border-0 bg-transparent px-2 text-sm font-bold tracking-tight shadow-none focus-visible:ring-1 md:max-w-[240px] md:text-base"
          placeholder="活动名称"
        />
        {/* 保存状态胶囊 */}
        <span className="hidden items-center gap-1.5 text-xs md:inline-flex">
          {saveState === 'pending' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-700">
              <Loader2 className="h-3 w-3 animate-spin" />
              同步中…
            </span>
          )}
          {saveState === 'saving' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" />
              保存中…
            </span>
          )}
          {saveState === 'saved' && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/80 bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700">
              <Check className="h-3 w-3" />
              已保存 {savedAt}
            </span>
          )}
          {saveState === 'error' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2.5 py-0.5 text-destructive">
              <CloudOff className="h-3 w-3" />
              保存失败
              <button type="button" onClick={onRetrySave} className="inline-flex items-center gap-0.5 font-semibold underline">
                <RotateCcw className="h-3 w-3" />
                重试
              </button>
            </span>
          )}
          {saveState === 'conflict' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-amber-700">
              <CloudOff className="h-3 w-3" />
              其他窗口有更新，已暂停保存
            </span>
          )}
          {saveState === 'idle' && <span className="text-muted-foreground">自动保存已开启</span>}
        </span>

        {/* 演示模式：后端未配置模型密钥时 AI 返回预置示例，明确告知而不冒充真实生成 */}
        {aiMode === 'demo' && (
          <span
            className="inline-flex shrink-0 items-center rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-700"
            title="未配置模型密钥：AI 回复与生成内容为预置示例，效果图仅支持样例场地。配置 LLM_API_KEY 后即使用真实模型。"
          >
            演示模式
          </span>
        )}

        {/* 桌面宽屏居中分段胶囊切换（与效果图一致，一目了然切换三大成果模块） */}
        <div className="mx-auto hidden items-center rounded-full border border-border/70 bg-muted/70 p-1 lg:inline-flex">
          {([
            { key: 'plan', label: '活动方案' },
            { key: 'scene', label: '场景布置' },
            { key: 'budget', label: '预算与准备' },
          ] as const).map((t) => {
            const active = effTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => handleModTab(t.key)}
                className={cn(
                  'relative inline-flex h-8 items-center rounded-full px-4 text-sm font-medium transition-all',
                  active
                    ? 'bg-card font-semibold text-primary shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {t.label}
                {freshTabs.includes(t.key) && !active && (
                  <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-primary" />
                )}
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex items-center gap-2 lg:ml-0">
          {/* 最近活动切换 + 新建 */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-9 shrink-0 rounded-full">
                <Clock3 className="h-4 w-4" />
                <span className="hidden sm:inline">活动</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-w-[calc(100%-2rem)] md:max-w-64">
              <DropdownMenuLabel>最近活动</DropdownMenuLabel>
              {recentProjects.filter((p) => p.id !== id).slice(0, 4).map((p, i) => (
                <DropdownMenuItem key={p.id} onClick={() => navigate(`/workbench/${p.id}`)}>
                  <span className="min-w-0 truncate">{i === 0 ? `继续上次：${p.title}` : p.title}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate('/projects')}>
                <span>我的全部活动</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/plan')}>
                <Plus className="h-4 w-4" />
                新建活动
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {/* 移动端 AI 入口 */}
          <Button variant="outline" size="sm" className="h-9 rounded-full md:hidden" onClick={() => setAiOpen(true)}>
            <MessageSquareHeart className="h-4 w-4" />
            AI
          </Button>
          {/* 桌面：宽屏编辑 */}
          <Button
            variant="outline"
            size="sm"
            className="hidden h-9 gap-1.5 rounded-full md:inline-flex"
            onClick={() => setPanelExpanded((v) => !v)}
            disabled={!aiPanel}
            aria-label={panelExpanded ? '退出宽屏' : '宽屏编辑'}
            title={panelExpanded ? '退出宽屏' : '宽屏编辑'}
          >
            {panelExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            <span className="hidden xl:inline">{panelExpanded ? '退出宽屏' : '宽屏'}</span>
          </Button>
          {/* 全部收起/展开 */}
          <Button
            variant="outline"
            size="icon"
            className="hidden h-9 w-9 rounded-full md:inline-flex"
            onClick={toggleAllCollapsed}
            aria-label={allCollapsed ? '全部展开卡片' : '全部收起卡片'}
            title={allCollapsed ? '全部展开卡片' : '全部收起卡片'}
          >
            {allCollapsed ? <ChevronsUpDown className="h-4 w-4" /> : <ChevronsDownUp className="h-4 w-4" />}
          </Button>
          {/* 桌面 AI 面板开关 */}
          <Button
            variant="ghost"
            size="icon"
            className="hidden h-9 w-9 rounded-full md:inline-flex"
            onClick={() => setAiPanel((v) => !v)}
            aria-label={aiPanel ? '收起成果栏（扩大对话区）' : '展开成果栏'}
            title={aiPanel ? '收起成果栏' : '展开成果栏'}
          >
            {aiPanel ? <PanelRightClose className="h-4.5 w-4.5" /> : <PanelRightOpen className="h-4.5 w-4.5" />}
          </Button>
          <Button
            size="sm"
            className="sf-pill-cobalt h-9 rounded-full border-0 px-4 font-semibold hover:opacity-95"
            onClick={onPreview}
          >
            <Sparkles className="h-4 w-4" />
            <span className="sm:hidden">预览</span>
            <span className="hidden sm:inline">预览成果</span>
          </Button>
        </div>
      </div>
    </header>
  );
}
