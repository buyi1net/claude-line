// Claude Code 适配器入口：stdin JSON → StatusData → core 渲染 → stdout。
// 预算约束（技术方案 §5）：全流程 ≤150ms；HTTP 只在缓存过期时派生旁路进程。

import { readStdinJson } from './stdin.ts';
import { readTail } from './transcript.ts';
import { gitInfo } from './gitinfo.ts';
import { render } from '../../core/pipeline.ts';
import { readCache, isStale, writeCache } from '../../shared/cache.ts';
import { loadConfig } from '../../shared/config.ts';
import { resolveClaudeSessionCost, normalizeModelName } from '../../shared/money.ts';
import type { MoneyAmount, StatusData, QuotaInfo } from '../../shared/types.ts';
import {
  planSourceRefresh,
  usageRefreshDue,
  recordRefreshEvent,
  recordModel,
  SOURCE_RETRY_MS,
  type BillingMode,
  type ModelSnapshots,
  type ScopedSnapshots,
  type SourceState,
} from '../../shared/source.ts';
import { readClaudeProviderIdentity } from './provider.ts';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

/** 模型/供应商变化或缓存过期时派生旁路刷新（detached，本轮渲染不等它） */
function triggerRefresh(): void {
  if (process.env.CLAUDE_LINE_DISABLE_REFRESH === '1') return;
  const self = fileURLToPath(import.meta.url);
  const child: ChildProcess = spawn(process.execPath, [join(dirname(self), 'refresh.ts')], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
}

async function main() {
  const raw = await readStdinJson();
  if (!raw) {
    // stdin 拿不到也要出点东西：空行比报错更不打扰
    process.stdout.write('\n');
    return;
  }
  const now = Date.now();
  const cfg = loadConfig();
  const cwd: string = raw.cwd ?? process.cwd();
  const [tail, git] = await Promise.all([readTail(raw.transcript_path, now, raw.session_id), gitInfo(cwd)]);
  const modelKey = String(raw.model?.id ?? raw.model?.display_name ?? 'Claude');
  const modelScope = String(raw.session_id ?? raw.transcript_path ?? raw.cwd ?? process.cwd());
  const modelCache = readCache<ModelSnapshots>('model-snapshot.json');
  const modelSnapshots =
    modelCache?.value && typeof modelCache.value === 'object' && !Array.isArray(modelCache.value)
      ? modelCache.value
      : {};
  const modelRecord = recordModel(modelSnapshots, modelScope, modelKey);
  if (modelRecord.changed) writeCache('model-snapshot.json', modelRecord.value, now);
  const provider = readClaudeProviderIdentity();
  const sourceCache = readCache<SourceState>('source.json');
  const modeCache = readCache<BillingMode>('mode.json');
  const quotaCache = readCache<QuotaInfo>('quota.json');
  const balanceCache = readCache<{ amount: number; currency: 'CNY' | 'USD' }>('balance.json');

  const refreshEventCache = readCache<ScopedSnapshots>('turn-completion-snapshot.json');
  const refreshEventSnapshots =
    refreshEventCache?.value &&
    typeof refreshEventCache.value === 'object' &&
    !Array.isArray(refreshEventCache.value)
      ? refreshEventCache.value
      : {};
  const completedTurnKey = tail.completedTurn
    ? `${tail.completedTurn.startedAt}:${tail.completedTurn.completedAt}`
    : null;
  const refreshEvent = recordRefreshEvent(refreshEventSnapshots, modelScope, completedTurnKey);
  if (refreshEvent.changed) writeCache('turn-completion-snapshot.json', refreshEvent.value, now);

  const modeValue =
    modeCache?.value === 'subscription' ||
    modeCache?.value === 'api' ||
    modeCache?.value === 'hybrid' ||
    modeCache?.value === 'unknown'
      ? modeCache.value
      : null;
  const forceRefresh = modelRecord.changed || refreshEvent.changed;
  const dataStale =
    forceRefresh ||
    usageRefreshDue(
      modeValue,
      isStale(quotaCache, cfg.quotaTtlMs, now),
      isStale(balanceCache, cfg.balanceTtlMs, now),
    );
  const sourcePlan = planSourceRefresh(
    { providerKey: provider.key },
    sourceCache?.value ?? null,
    dataStale,
    now,
    SOURCE_RETRY_MS,
    forceRefresh,
  );
  if (sourcePlan.nextState) writeCache('source.json', sourcePlan.nextState, now);
  if (sourcePlan.refresh) triggerRefresh();

  // 数据源变化后的非 ready 阶段不使用旧供应商缓存，避免余额与布局串台。
  const mode = sourcePlan.usable ? modeValue : null;
  const model: string = normalizeModelName(raw.model?.display_name ?? 'Claude');
  const usage = tail.turnUsage;

  // token 段：transcript 最近一轮优先，stdin 累计值兜底
  const tokens = usage
    ? { input: usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens, output: usage.outputTokens }
    : raw.context_window
      ? { input: raw.context_window.total_input_tokens ?? 0, output: raw.context_window.total_output_tokens ?? 0 }
      : null;

  // 缓存命中率：read/(read+write+fresh input)
  let cacheHitRate: number | null = null;
  if (usage) {
    const denom = usage.cacheReadTokens + usage.cacheWriteTokens + usage.inputTokens;
    cacheHitRate = denom > 0 ? (usage.cacheReadTokens / denom) * 100 : 0;
  }

  const ctx =
    raw.context_window && typeof raw.context_window.used_percentage === 'number'
      ? {
          usedPercent: raw.context_window.used_percentage,
          sizeTokens: raw.context_window.context_window_size ?? 0,
        }
      : null;

  // 计费模式决定供应商余额与行 3；Claude 累计费用直接取 stdin，不与余额换算。
  const hasQuota = mode === 'subscription' || mode === 'hybrid';
  const hasBalance = mode === 'api' || mode === 'hybrid';
  let balance: MoneyAmount | null = null;
  if (
    hasBalance &&
    balanceCache &&
    typeof balanceCache.value?.amount === 'number' &&
    (balanceCache.value.currency === 'CNY' || balanceCache.value.currency === 'USD') &&
    now - balanceCache.ts <= cfg.balanceKeepMs
  ) {
    balance = balanceCache.value; // keep-last-good：失败后 10 分钟内继续显示旧值
  }
  const quota = hasQuota && quotaCache ? quotaCache.value : null;

  const sessionCost = resolveClaudeSessionCost(raw.cost?.total_cost_usd);

  const data: StatusData = {
    cwd,
    git,
    timer: tail.timer,
    model,
    thinking: { enabled: !!raw.thinking?.enabled, level: raw.effort?.level },
    tokens,
    cacheHitRate,
    ctx,
    money: {
      sessionCost,
      balance,
    },
    quota,
  };

  process.stdout.write(render(data, now).join('\n') + '\n');
}

main();
