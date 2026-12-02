import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';

/** 路由 chunk 加载中：延迟 200ms 才显示，快速切换时不闪一下 */
export default function RouteFallback() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setShow(true), 200);
    return () => window.clearTimeout(t);
  }, []);
  if (!show) return <div className="min-h-[60vh]" aria-hidden="true" />;
  return (
    <div className="flex min-h-[60vh] items-center justify-center text-muted-foreground" role="status">
      <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
      <span className="sr-only">页面加载中</span>
    </div>
  );
}
