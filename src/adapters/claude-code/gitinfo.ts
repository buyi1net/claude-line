// git 取数：porcelain=v2 一次解析全段复用。
// 1s 刷新下的短路：.git/index 的 mtime+size 没变 → 直接用上次结果，跳过子进程。

import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { GitInfo } from '../../shared/types.ts';

const CACHE_DIR = join(homedir(), '.claude', 'claude-line', 'cache');

interface GitCacheEntry {
  indexMtimeMs: number;
  indexSize: number;
  info: GitInfo;
}

function statIndex(cwd: string): { mtimeMs: number; size: number } | null {
  try {
    const st = statSync(join(cwd, '.git', 'index'));
    return { mtimeMs: st.mtimeMs, size: st.size };
  } catch {
    return null;
  }
}

export function parsePorcelainV2(out: string): GitInfo {
  let branch = '';
  let ahead = 0;
  let behind = 0;
  let changed = 0;
  let untracked = 0;
  for (const raw of out.split('\n')) {
    const l = raw.trim();
    if (l.startsWith('# branch.head ')) branch = l.slice(14);
    else if (l.startsWith('# branch.ab ')) {
      const m = l.match(/\+(\d+) -(\d+)/);
      if (m) {
        ahead = Number(m[1]);
        behind = Number(m[2]);
      }
    } else if (l.startsWith('1 ') || l.startsWith('2 ') || l.startsWith('u ')) changed++;
    else if (l.startsWith('? ')) untracked++;
  }
  return { branch, changed, untracked, ahead, behind };
}

export async function gitInfo(cwd: string, force = false): Promise<GitInfo | null> {
  const idx = statIndex(cwd);
  if (!idx) return null; // 非 git 目录

  const cacheFile = join(CACHE_DIR, 'git.json');
  let cache: Record<string, GitCacheEntry> = {};
  try {
    cache = JSON.parse(readFileSync(cacheFile, 'utf8'));
  } catch {
    /* 无缓存 */
  }
  const hit = cache[cwd];
  if (!force && hit && hit.indexMtimeMs === idx.mtimeMs && hit.indexSize === idx.size) {
    return hit.info; // 索引未变：跳过 git 子进程（1s 刷新的主要省点）
  }

  const info = await new Promise<GitInfo | null>((resolve) => {
    // GIT_OPTIONAL_LOCKS=0：不建锁文件，避免与 IDE 等并发写者竞争（借 coralline 优化）
    execFile(
      'git',
      ['status', '--porcelain=v2', '--branch'],
      { cwd, timeout: 5000, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } },
      (err, stdout) => {
        if (err) return resolve(hit ? hit.info : null); // 失败时退回旧缓存
        resolve(parsePorcelainV2(stdout));
      },
    );
  });
  if (info) {
    cache[cwd] = { indexMtimeMs: idx.mtimeMs, indexSize: idx.size, info };
    try {
      mkdirSync(CACHE_DIR, { recursive: true });
      writeFileSync(cacheFile, JSON.stringify(cache));
    } catch {
      /* 缓存写失败不影响渲染 */
    }
  }
  return info;
}
