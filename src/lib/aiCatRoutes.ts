/**
 * 悬浮小猫 AI 助手在哪些页面出现（FloatingCat 渲染与导航「显示 AI 助手」提示共用）。
 * 不显示：首页（通栏全屏分幕，左侧正文、右侧固定进度点，没有可游走的留白；首屏已有「开始 AI 共策」入口）、
 * 活动广场（侧栏已有猫插画）、AI 共策入口与工作台 / 预览等沉浸页。
 */
const SHOW_ROUTES = ['/inspiration', '/cases', '/scene', '/resources', '/projects'];

export function aiCatShownOn(pathname: string): boolean {
  return SHOW_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}
