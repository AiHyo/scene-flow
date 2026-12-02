import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import AppErrorBoundary, { setErrorReporter } from "./components/common/AppErrorBoundary.tsx";
import { AppWrapper } from "./components/common/PageMeta.tsx";
import '@fontsource/noto-sans-sc/400.css';
import '@fontsource/noto-sans-sc/500.css';
import '@fontsource/noto-sans-sc/700.css';
import '@fontsource/noto-sans-sc/900.css';
import '@fontsource/noto-serif-sc/600.css';
import '@fontsource/noto-serif-sc/700.css';
import "./index.css";

const SENTRY_DSN = import.meta.env['VITE_SENTRY_DSN'] as string | undefined;

/** 配置了 DSN 才下载 Sentry，并在渲染前完成初始化，首屏期间的错误同样能上报 */
async function initSentry() {
  if (!SENTRY_DSN) return;
  try {
    const Sentry = await import("@sentry/react");
    Sentry.init({ dsn: SENTRY_DSN, environment: import.meta.env.MODE });
    setErrorReporter((error, info) =>
      Sentry.captureException(error, { contexts: { react: { componentStack: info.componentStack ?? "" } } })
    );
  } catch (e) {
    console.error("Sentry 加载失败，继续启动应用", e);
  }
}

void initSentry().then(() => {
  createRoot(document.getElementById("root")!).render(
    <AppErrorBoundary>
      <AppWrapper>
        <App />
      </AppWrapper>
    </AppErrorBoundary>
  );
});
