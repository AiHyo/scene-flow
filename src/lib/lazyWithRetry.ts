import { type ComponentType, lazy } from 'react';

const RELOAD_FLAG = 'sf:chunk-reload';

function readFlag(): boolean {
  try {
    return sessionStorage.getItem(RELOAD_FLAG) !== null;
  } catch {
    return true; // 存储不可用时不自动刷新，避免无法打断的刷新循环
  }
}

function writeFlag(on: boolean) {
  try {
    if (on) sessionStorage.setItem(RELOAD_FLAG, '1');
    else sessionStorage.removeItem(RELOAD_FLAG);
  } catch {
    /* 忽略：只影响是否自动刷新 */
  }
}

/**
 * React.lazy + 部署后旧页面兜底：新版本发布后文件名哈希变化，已打开的旧页面
 * 再去请求旧 chunk 会 404。此时整页刷新一次拿到新的 index.html；
 * 同一会话内刷新后仍失败则抛给错误边界，不再循环刷新。
 */
export function lazyWithRetry<T extends ComponentType>(load: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      const mod = await load();
      writeFlag(false);
      return mod;
    } catch (err) {
      if (readFlag()) throw err;
      writeFlag(true);
      window.location.reload();
      return new Promise<never>(() => {});
    }
  });
}
