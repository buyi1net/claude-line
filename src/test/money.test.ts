import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveClaudeSessionCost, normalizeModelName } from '../shared/money.ts';

test('Claude 累计费用直接使用 total_cost_usd，不做单轮差分', () => {
  assert.deepEqual(resolveClaudeSessionCost(0.195714), { amount: 0.195714, currency: 'USD' });
  assert.deepEqual(resolveClaudeSessionCost(0.2), { amount: 0.2, currency: 'USD' });
});

test('Claude 累计费用允许 0', () => {
  assert.deepEqual(resolveClaudeSessionCost(0), { amount: 0, currency: 'USD' });
});

test('Claude 累计费用缺失或非法时不本地估算', () => {
  assert.equal(resolveClaudeSessionCost(undefined), null);
  assert.equal(resolveClaudeSessionCost(Number.NaN), null);
  assert.equal(resolveClaudeSessionCost(-1), null);
});

test('模型名归一化：去上下文后缀 + GLM 大写', () => {
  assert.equal(normalizeModelName('glm-5.3[1m]'), 'GLM-5.3');
  assert.equal(normalizeModelName('GLM-4.7'), 'GLM-4.7');
  assert.equal(normalizeModelName('glm-5.3[200k]'), 'GLM-5.3');
  assert.equal(normalizeModelName('Sonnet 4.5'), 'Sonnet 4.5');
});
