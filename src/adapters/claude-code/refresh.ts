// 旁路刷新进程：由渲染入口 detached 派生，绝不在渲染路径里发 HTTP。
// 职责：识别供应商 → 查询对应余额或订阅端点 → 原子提交模式与数据。
// 每个供应商指纹单独用锁防并发（O_EXCL），孤儿锁 60s 后可覆盖。

import { openSync, closeSync, unlinkSync, statSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { CACHE_DIR, readCache, writeCache } from '../../shared/cache.ts';
import { loadConfig } from '../../shared/config.ts';
import type { BillingMode, SourceState } from '../../shared/source.ts';
import { fetchProviderUsage } from '../../shared/provider-usage.ts';
import { readClaudeProviderIdentity } from './provider.ts';

function lockPath(providerKey: string): string {
  const fingerprint = createHash('sha256').update(providerKey).digest('hex').slice(0, 16);
  return join(CACHE_DIR, `.refresh-${fingerprint}.lock`);
}

function acquireLock(lock: string): boolean {
  try {
    mkdirSync(CACHE_DIR, { recursive: true });
    const fd = openSync(lock, 'wx');
    closeSync(fd);
    return true;
  } catch {
    try {
      // 孤儿锁：超过 60s 视为上次进程死亡，覆盖
      if (Date.now() - statSync(lock).mtimeMs > 60_000) {
        unlinkSync(lock);
        const fd = openSync(lock, 'wx');
        closeSync(fd);
        return true;
      }
    } catch {
      /* 覆盖失败 */
    }
    return false;
  }
}

/** 先写供应商数据，最后把 source 标成 ready，避免渲染进程读到半套新状态。 */
function commit(target: SourceState, mode: BillingMode, writeData?: () => void): boolean {
  const current = readCache<SourceState>('source.json')?.value ?? null;
  const provider = readClaudeProviderIdentity();
  if (!current || current.providerKey !== target.providerKey || provider.key !== target.providerKey) return false;
  writeData?.();
  writeCache('mode.json', mode);
  writeCache('source.json', { ...current, status: 'ready', attemptTs: Date.now() });
  return true;
}

/** 新数据源实际请求失败后才进入退避；周期刷新失败则继续显示同源旧值。 */
function markFailure(target: SourceState): void {
  const current = readCache<SourceState>('source.json')?.value ?? null;
  const provider = readClaudeProviderIdentity();
  if (!current || current.providerKey !== target.providerKey || provider.key !== target.providerKey) return;
  if (current.status !== 'ready') {
    writeCache('source.json', { ...current, status: 'backoff', attemptTs: Date.now() });
  }
}

async function main() {
  const target = readCache<SourceState>('source.json')?.value ?? null;
  if (!target) return;
  const lock = lockPath(target.providerKey);
  if (!acquireLock(lock)) return;
  try {
    const prov = readClaudeProviderIdentity();
    if (prov.key !== target.providerKey) return;

    const cfg = loadConfig();
    const canQueryWithoutApiKey = prov.kind === 'volcengine' || prov.kind === 'claude-subscription';
    if ((!prov.apiKey && !canQueryWithoutApiKey) || (prov.kind === 'unknown' && !prov.query)) {
      commit(target, 'unknown');
    } else {
      const usage = await fetchProviderUsage(prov.kind, prov.baseUrl, prov.apiKey, fetch, {
        query: prov.query,
        credentials: cfg.providerCredentials,
        oauthToken: prov.oauthToken,
      }).catch(() => null);
      if (!usage) {
        markFailure(target);
        return;
      }
      commit(target, usage.mode, () => {
        if (usage.balance) writeCache('balance.json', usage.balance);
        if (usage.quota) writeCache('quota.json', usage.quota);
      });
    }
  } finally {
    try {
      unlinkSync(lock);
    } catch {
      /* 锁已不在 */
    }
  }
}

main();
