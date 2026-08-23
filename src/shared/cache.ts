// TTL 缓存：渲染进程只读，HTTP 全部走旁路刷新进程（技术方案 §5）。
// 文件都在 ~/.claude/claude-line/cache/ 下的小 JSON，读写失败一律静默降级。

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const CACHE_DIR =
  process.env.CLAUDE_LINE_CACHE_DIR ?? join(homedir(), '.claude', 'claude-line', 'cache');

export interface CacheEntry<T> {
  ts: number;
  value: T;
}

export function readCache<T>(name: string): CacheEntry<T> | null {
  try {
    return JSON.parse(readFileSync(join(CACHE_DIR, name), 'utf8'));
  } catch {
    return null;
  }
}

export function writeCache<T>(name: string, value: T, now = Date.now()): void {
  try {
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(join(CACHE_DIR, name), JSON.stringify({ ts: now, value }));
  } catch {
    /* 缓存写失败不影响渲染 */
  }
}

export function isStale<T>(entry: CacheEntry<T> | null, ttlMs: number, now = Date.now()): boolean {
  return !entry || now - entry.ts > ttlMs;
}
