import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStale } from '../shared/cache.ts';
import {
  usageRefreshDue,
  planSourceRefresh,
  recordRefreshEvent,
  recordModel,
  SOURCE_RETRY_MS,
  type SourceIdentity,
  type SourceState,
} from '../shared/source.ts';

const NOW = 1_800_000_000_000;
const CURRENT: SourceIdentity = { providerKey: 'zhipu:account-a' };

function ready(overrides: Partial<SourceState> = {}): SourceState {
  return { ...CURRENT, status: 'ready', attemptTs: NOW - 60_000, ...overrides };
}

test('供应商变化：即使旧数据仍新鲜，也立刻隔离并刷新', () => {
  const plan = planSourceRefresh(CURRENT, ready({ providerKey: 'deepseek:account-a' }), false, NOW);
  assert.equal(plan.usable, false);
  assert.equal(plan.refresh, true);
  assert.deepEqual(plan.nextState, { ...CURRENT, status: 'pending', attemptTs: NOW });
});

test('模型快照按会话隔离：当前会话变化不受其它会话影响', () => {
  const first = recordModel({ sessionB: 'deepseek-chat' }, 'sessionA', 'glm-5');
  assert.equal(first.changed, true);
  assert.deepEqual(first.value, { sessionB: 'deepseek-chat', sessionA: 'glm-5' });

  const same = recordModel(first.value, 'sessionA', 'glm-5');
  assert.equal(same.changed, false);
  assert.equal(same.value, first.value);
});

test('每个会话的同一轮结束事件只触发一次刷新', () => {
  const first = recordRefreshEvent({}, 'sessionA', 'turn-1');
  assert.equal(first.changed, true);
  assert.deepEqual(first.value, { sessionA: 'turn-1' });

  const same = recordRefreshEvent(first.value, 'sessionA', 'turn-1');
  assert.equal(same.changed, false);
  assert.equal(same.value, first.value);

  const running = recordRefreshEvent(first.value, 'sessionA', null);
  assert.equal(running.changed, false);
  assert.equal(running.value, first.value);

  const next = recordRefreshEvent(first.value, 'sessionA', 'turn-2');
  assert.equal(next.changed, true);
  assert.deepEqual(next.value, { sessionA: 'turn-2' });
});

test('无论模型是否在工作，都按一分钟缓存状态刷新', () => {
  assert.equal(usageRefreshDue('subscription', true, false), true);
  assert.equal(usageRefreshDue('api', false, true), true);
  assert.equal(usageRefreshDue('hybrid', true, false), true);
  assert.equal(usageRefreshDue('hybrid', false, false), false);
  assert.equal(usageRefreshDue('unknown', true, true), false);
});

test('成功刷新后的缓存时间戳重新开始一分钟等待', () => {
  const refreshed = { ts: NOW, value: { amount: 1, currency: 'USD' as const } };
  assert.equal(isStale(refreshed, 60_000, NOW + 59_999), false);
  assert.equal(isStale(refreshed, 60_000, NOW + 60_001), true);
});

test('模型变化把同一供应商数据标记为待刷新，但旧布局仍可用', () => {
  const plan = planSourceRefresh(CURRENT, ready({ attemptTs: NOW }), true, NOW, SOURCE_RETRY_MS, true);
  assert.equal(plan.usable, true);
  assert.equal(plan.refresh, true);
});

test('pending：保持隐藏并每秒尝试抢刷新锁', () => {
  const pending = { ...CURRENT, status: 'pending' as const, attemptTs: NOW - 5_000 };
  const plan = planSourceRefresh(CURRENT, pending, true, NOW);
  assert.deepEqual(plan, { usable: false, refresh: true, nextState: null });
});

test('backoff 未到退避时间：保持隐藏且不重试', () => {
  const backoff = { ...CURRENT, status: 'backoff' as const, attemptTs: NOW - 5_000 };
  const plan = planSourceRefresh(CURRENT, backoff, true, NOW);
  assert.deepEqual(plan, { usable: false, refresh: false, nextState: null });
});

test('backoff 超过退避时间：回到 pending 并重新尝试', () => {
  const backoff = { ...CURRENT, status: 'backoff' as const, attemptTs: NOW - 30_000 };
  const plan = planSourceRefresh(CURRENT, backoff, true, NOW);
  assert.equal(plan.usable, false);
  assert.equal(plan.refresh, true);
  assert.equal(plan.nextState?.status, 'pending');
  assert.equal(plan.nextState?.attemptTs, NOW);
});

test('同一数据源 TTL 过期：后台刷新但继续使用旧布局', () => {
  const plan = planSourceRefresh(CURRENT, ready(), true, NOW);
  assert.equal(plan.usable, true);
  assert.equal(plan.refresh, true);
});

test('同一数据源且数据新鲜：不刷新', () => {
  const plan = planSourceRefresh(CURRENT, ready(), false, NOW);
  assert.deepEqual(plan, { usable: true, refresh: false, nextState: null });
});
