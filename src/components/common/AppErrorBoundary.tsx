import { Component, type ErrorInfo, type ReactNode } from 'react';

type Reporter = (error: unknown, info: ErrorInfo) => void;

let reporter: Reporter | null = null;

/** 配置了 Sentry 时由 main.tsx 注入上报函数；未配置时只渲染兜底，不上报 */
export function setErrorReporter(fn: Reporter | null) {
  reporter = fn;
}

/** 全局错误边界：替代 Sentry.ErrorBoundary，使未配置 Sentry 时无需加载其 SDK */
export default class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    reporter?.(error, info);
  }

  render() {
    if (this.state.failed) return <p>应用发生错误，请刷新页面重试</p>;
    return this.props.children;
  }
}
