import { useCallback, useEffect, useRef, useState } from 'react';

/** 工作台成果栏宽度：分栏拖拽调宽、按浏览器持久化、窗口变化收敛，以及宽屏编辑宽度 */
export function usePanelWidth() {
  /* 成果栏宽度：分栏视图下可拖拽调整；「宽屏编辑」进入固定宽度编辑视图（panelW 不参与、不覆盖）
   * 分栏宽度按浏览器持久化（localStorage），刷新/离开返回继续沿用；返回分栏时恢复该比例；窗口变化时在可用范围内收敛 */
  const clampPanelW = useCallback((w: number) => {
    /* 左侧对话区保底 520px，成果栏 360–780px */
    const maxW = Math.max(400, Math.min(780, window.innerWidth - 520));
    return Math.max(360, Math.min(maxW, w));
  }, []);
  const [panelW, setPanelW] = useState(() => {
    let w = 480;
    try {
      const raw = Number(localStorage.getItem('sf-workbench-panel-w'));
      if (Number.isFinite(raw) && raw >= 360 && raw <= 780) w = raw;
    } catch {
      /* 隐私模式等场景回退默认宽度 */
    }
    return clampPanelW(w);
  });
  const [panelExpanded, setPanelExpanded] = useState(false);
  /* 宽屏编辑宽度 = 分栏拖拽线可拖到的最左侧位置（左侧对话区保底 520px，成果栏上限 780px），随窗口实时收敛 */
  const [winW, setWinW] = useState(() => window.innerWidth);
  const expandedW = Math.max(400, Math.min(780, winW - 520));
  const panelDragRef = useRef<{ startX: number; startW: number } | null>(null);
  /* 成果栏滚动容器：查看入口切页签后回到顶部 */
  const panelScrollRef = useRef<HTMLElement | null>(null);
  /* 窗口尺寸变化：把已保存宽度收敛到当前可用范围（不恢复默认） */
  useEffect(() => {
    const onResize = () => {
      setPanelW((w) => clampPanelW(w));
      setWinW(window.innerWidth);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampPanelW]);
  const onPanelResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    panelDragRef.current = { startX: e.clientX, startW: panelW };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPanelResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = panelDragRef.current;
    if (!d) return;
    /* 拖动过程中即时收敛（左侧对话区保底 520px），两侧内容平滑跟随 */
    setPanelW(clampPanelW(d.startW - (e.clientX - d.startX)));
  };
  const onPanelResizeEnd = () => {
    panelDragRef.current = null;
    /* 松手持久化：刷新/返回后继续沿用当前宽度 */
    try {
      localStorage.setItem('sf-workbench-panel-w', String(panelW));
    } catch {
      /* 持久化失败不影响当次使用 */
    }
  };

  return {
    panelW,
    panelExpanded,
    setPanelExpanded,
    expandedW,
    panelScrollRef,
    onPanelResizeStart,
    onPanelResizeMove,
    onPanelResizeEnd,
  };
}
