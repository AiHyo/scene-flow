import { Download, ExternalLink, Eye, Sparkles, Tag } from 'lucide-react';
import { toast } from 'sonner';
import CompareCanvas from '@/components/scene/CompareCanvas';
import { Button } from '@/components/ui/button';
import { imageExt } from '@/lib/utils';
import type { ChatMessage } from '@/types/types';

const downloadSceneImg = async (url: string) => {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `场地布置效果图-${new Date().toISOString().slice(0, 10)}${imageExt(blob.type)}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(a.href);
    toast.success('已开始下载布置图');
  } catch {
    toast.error('下载失败，可右键图片另存');
  }
};

/** 消息内流式沉淀的布置效果图卡片：支持原图与效果图左右拖拽对比、材料清单与轻量Badge，不遮挡最新对话 */
export default function SceneCardView({
  m,
  setBigPreview,
}: {
  m: ChatMessage;
  setBigPreview: (url: string | null) => void;
}) {
  if (!m.sceneCard) return null;
  return (
  <div className="mt-3 overflow-hidden rounded-xl border bg-card p-3 shadow-2xs">
    <div className="mb-2.5 flex items-center justify-between">
      <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
        <Sparkles className="h-3.5 w-3.5 text-primary" />
        场地布置前后对比与方案
      </span>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-[11px] text-primary hover:bg-primary/10"
          onClick={() => setBigPreview(m.sceneCard?.afterUrl || null)}
        >
          <Eye className="mr-1 h-3 w-3" />
          查看大图
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-[11px] text-primary hover:bg-primary/10"
          onClick={() => downloadSceneImg(m.sceneCard?.afterUrl as string)}
        >
          <Download className="mr-1 h-3 w-3" />
          下载
        </Button>
      </div>
    </div>

    {/* 拖拽对比画布（有原图时支持左右滑块自由拖拽对比；无原图时展示效果图） */}
    {m.sceneCard.beforeUrl ? (
      <div className="overflow-hidden rounded-lg border">
        <CompareCanvas
          beforeUrl={m.sceneCard.beforeUrl}
          afterUrl={m.sceneCard.afterUrl}
          className="aspect-[16/9] w-full"
          initial={50}
        />
        <p className="bg-muted/40 py-1 text-center text-[10px] text-muted-foreground">
          左右拖动中间滑杆查看布置前与布置后对比
        </p>
      </div>
    ) : (
      <div className="overflow-hidden rounded-lg border">
        <img
          src={m.sceneCard.afterUrl}
          alt="布置效果图"
          className="aspect-[16/9] w-full cursor-pointer object-cover hover:opacity-95"
          onClick={() => setBigPreview(m.sceneCard?.afterUrl || null)}
        />
      </div>
    )}

    {/* 本次生图材料清单与轻量合作商 Badge 标签 */}
    {m.sceneCard.materials && m.sceneCard.materials.length > 0 && (
      <div className="mt-3 rounded-lg border bg-muted/20 p-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-medium text-foreground">本次布置用到的材料清单</span>
          <span className="text-[10px] text-muted-foreground">{m.sceneCard.materials.length} 项</span>
        </div>
        <div className="flex flex-col gap-1.5">
          {m.sceneCard.materials.map((mat, idx) => (
            <div key={idx} className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <span className="text-muted-foreground">{mat.name}</span>
              {mat.partner && (
                <a
                  href={mat.partner.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20"
                  title={`查看合作物料：${mat.partner.name}`}
                >
                  <Tag className="h-2.5 w-2.5" />
                  合作推荐：{mat.partner.name}
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              )}
            </div>
          ))}
        </div>
      </div>
    )}
  </div>
  );
}
