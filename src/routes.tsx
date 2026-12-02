import { type ReactNode, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import RouteFallback from '@/components/common/RouteFallback';
import { lazyWithRetry } from '@/lib/lazyWithRetry';
/* 首页是落地页，静态导入避免「入口 → 首页 chunk」的请求瀑布；其余页面按路由懒加载 */
import Home from '@/pages/Home';

const Inspiration = lazyWithRetry(() => import('@/pages/Inspiration'));
const Cases = lazyWithRetry(() => import('@/pages/Cases'));
const PlanStart = lazyWithRetry(() => import('@/pages/PlanStart'));
const SceneStart = lazyWithRetry(() => import('@/pages/SceneStart'));
const Resources = lazyWithRetry(() => import('@/pages/Resources'));
const Workbench = lazyWithRetry(() => import('@/pages/Workbench'));
const Preview = lazyWithRetry(() => import('@/pages/Preview'));
const Projects = lazyWithRetry(() => import('@/pages/Projects'));
const Plaza = lazyWithRetry(() => import('@/pages/Plaza'));
const NotFound = lazyWithRetry(() => import('@/pages/NotFound'));

export interface RouteConfig {
  name: string;
  path: string;
  element: ReactNode;
  visible?: boolean;
  public?: boolean;
}

export const routes: RouteConfig[] = [
  { name: '首页', path: '/', element: <Home />, public: true },
  { name: '找灵感', path: '/inspiration', element: <Inspiration />, public: true },
  { name: '案例探索', path: '/cases', element: <Cases />, public: true },
  { name: '场景布置', path: '/scene', element: <SceneStart />, public: true },
  { name: '活动广场', path: '/plaza', element: <Plaza />, public: true },
  { name: 'AI 共同策划', path: '/plan', element: <PlanStart />, public: true },
  { name: '合作伙伴', path: '/resources', element: <Resources />, public: true },
  { name: '策划工作台', path: '/workbench/:id', element: <Workbench />, public: true },
  { name: '成果预览', path: '/preview/:id', element: <Preview />, public: true },
  { name: '我的活动', path: '/projects', element: <Projects />, public: true },
];

export default function AppRoutes() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        {routes.map((route) => (
          <Route key={route.path} path={route.path} element={route.element} />
        ))}
        <Route path="/sample" element={<Navigate to="/" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
