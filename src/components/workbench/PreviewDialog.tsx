import type { Dispatch, SetStateAction } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent } from '@/components/ui/dialog';

/* 成果预览宽弹窗：不跳转页面；长内容在弹窗内滚动；独立页面为次级入口 */
export default function PreviewDialog({
  id,
  title,
  previewOpen,
  setPreviewOpen,
}: {
  id: string | undefined;
  title: string;
  previewOpen: boolean;
  setPreviewOpen: Dispatch<SetStateAction<boolean>>;
}) {
  return (
    <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
      {/* [&>button.absolute]:hidden 隐藏 DialogContent 自带的角落关闭叉号，只保留标题行右侧那颗，避免双叉号重叠 */}
      <DialogContent className="flex h-[92dvh] max-w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden p-0 md:max-w-6xl [&>button.absolute]:hidden">
        <div className="flex shrink-0 items-center gap-2 px-4 py-3 border-solid border-[#dbab2d] bg-[#ffe75100] bg-none border-[0px] border-[#dbbc6b]">
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{title} · 成果预览</span>
          <Button asChild variant="outline" size="sm">
            <a href={`/preview/${id}`} target="_blank" rel="noreferrer">
              <ExternalLink className="h-4 w-4" />
              <span className="hidden sm:inline">在独立页面打开</span>
              <span className="sm:hidden">独立页</span>
            </a>
          </Button>
          <DialogClose asChild>
            <Button variant="ghost" size="icon" aria-label="关闭预览" onClick={() => setPreviewOpen(false)}>
              <X className="h-4 w-4" />
            </Button>
          </DialogClose>
        </div>
        <iframe
          src={`/preview/${id}?embed=1`}
          title="成果预览"
          className="min-h-0 w-full flex-1 border-0 bg-muted/30"
        />
      </DialogContent>
    </Dialog>
  );
}
