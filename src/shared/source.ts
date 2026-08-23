// 各宿主自行发现模型/供应商变化，本模块只负责统一缓存状态转换。

export type BillingMode = 'subscription' | 'api' | 'hybrid' | 'unknown';

export interface SourceIdentity {
  providerKey: string;
}

export interface SourceState extends SourceIdentity {
  status: 'pending' | 'backoff' | 'ready';
  /** 最近一次启动刷新进程的时间，用于失败退避 */
  attemptTs: number;
}

export interface SourceRefreshPlan {
  /** 当前缓存是否属于当前供应商，可以用于布局 */
  usable: boolean;
  /** 本轮是否启动一次旁路刷新 */
  refresh: boolean;
  /** 需要先落盘的新状态；null 表示状态不变 */
  nextState: SourceState | null;
}

export const SOURCE_RETRY_MS = 30_000;

function matches(current: SourceIdentity, cached: SourceState): boolean {
  return current.providerKey === cached.providerKey;
}

export interface ScopedSnapshots {
  [scopeKey: string]: string;
}

export type ModelSnapshots = ScopedSnapshots;

function recordScopedValue(
  cached: ScopedSnapshots,
  scopeKey: string,
  valueKey: string,
  maxEntries: number,
): { changed: boolean; value: ScopedSnapshots } {
  if (cached[scopeKey] === valueKey) return { changed: false, value: cached };
  const value = { ...cached };
  delete value[scopeKey];
  value[scopeKey] = valueKey;
  const keys = Object.keys(value);
  for (const key of keys.slice(0, Math.max(0, keys.length - maxEntries))) delete value[key];
  return { changed: true, value };
}

/** 按会话记录模型，避免多个并行会话使用不同模型时互相触发变化。 */
export function recordModel(
  cached: ModelSnapshots,
  scopeKey: string,
  modelKey: string,
  maxEntries = 20,
): { changed: boolean; value: ModelSnapshots } {
  return recordScopedValue(cached, scopeKey, modelKey, maxEntries);
}

/** 宿主提供稳定事件键；同一会话的同一轮结束只触发一次刷新。 */
export function recordRefreshEvent(
  cached: ScopedSnapshots,
  scopeKey: string,
  eventKey: string | null,
  maxEntries = 20,
): { changed: boolean; value: ScopedSnapshots } {
  return eventKey ? recordScopedValue(cached, scopeKey, eventKey, maxEntries) : { changed: false, value: cached };
}

/** 按计费模式判断当前所需的余额或订阅额度缓存是否超龄。 */
export function usageRefreshDue(
  mode: BillingMode | null,
  quotaStale: boolean,
  balanceStale: boolean,
): boolean {
  if (!mode) return true;
  return (
    ((mode === 'subscription' || mode === 'hybrid') && quotaStale) ||
    ((mode === 'api' || mode === 'hybrid') && balanceStale)
  );
}

/**
 * 数据源变化时立刻隔离旧缓存；同一数据源的 TTL 过期只后台更新，继续显示旧值。
 * pending 会每秒尝试抢刷新锁；只有实际请求失败进入 backoff 后才按 retryMs 退避。
 */
export function planSourceRefresh(
  current: SourceIdentity,
  cached: SourceState | null,
  dataStale: boolean,
  now = Date.now(),
  retryMs = SOURCE_RETRY_MS,
  forceRefresh = false,
): SourceRefreshPlan {
  if (
    !cached ||
    !matches(current, cached) ||
    (cached.status !== 'pending' && cached.status !== 'backoff' && cached.status !== 'ready')
  ) {
    return {
      usable: false,
      refresh: true,
      nextState: { ...current, status: 'pending', attemptTs: now },
    };
  }

  const retryDue = !Number.isFinite(cached.attemptTs) || now - cached.attemptTs >= retryMs;
  if (cached.status === 'pending') {
    return { usable: false, refresh: true, nextState: null };
  }

  if (cached.status === 'backoff') {
    return {
      usable: false,
      refresh: retryDue,
      nextState: retryDue ? { ...cached, status: 'pending', attemptTs: now } : null,
    };
  }

  if (dataStale && (forceRefresh || retryDue)) {
    return {
      usable: true,
      refresh: true,
      nextState: { ...cached, attemptTs: now },
    };
  }

  return { usable: true, refresh: false, nextState: null };
}
