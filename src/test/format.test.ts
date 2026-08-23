import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtTokens, fmtClock, fmtCountdown, fmtMoney, fmtPercent, fmtBar } from '../core/format.ts';

test('fmtTokens 四舍五入到十分位', () => {
  assert.equal(fmtTokens(999), '999');
  assert.equal(fmtTokens(1000), '1k');
  assert.equal(fmtTokens(108000), '108k');
  assert.equal(fmtTokens(1800), '1.8k');
  assert.equal(fmtTokens(109800), '109.8k');
  assert.equal(fmtTokens(1_500_000), '1.5M');
  assert.equal(fmtTokens(1_000_000), '1M');
});

test('fmtClock 表盘格式（F2 决策）', () => {
  assert.equal(fmtClock(0), '00:00');
  assert.equal(fmtClock(42), '00:42');
  assert.equal(fmtClock(68), '01:08');
  assert.equal(fmtClock(3599), '59:59');
  assert.equal(fmtClock(3600), '01:00:00');
  assert.equal(fmtClock(4103), '01:08:23');
});

test('fmtCountdown 窗口重置倒计时', () => {
  assert.equal(fmtCountdown(18_000), '18s');
  assert.equal(fmtCountdown(42 * 60_000), '42m');
  assert.equal(fmtCountdown((2 * 3600 + 18 * 60) * 1000), '2h18m');
  assert.equal(fmtCountdown((5 * 86400 + 3 * 3600) * 1000), '5d03h');
  assert.equal(fmtCountdown(0), '0s');
});

test('fmtMoney 两位小数', () => {
  assert.equal(fmtMoney(0.02), '0.02');
  assert.equal(fmtMoney(12.5), '12.50');
  assert.equal(fmtMoney(0), '0.00');
});

test('fmtPercent 取整', () => {
  assert.equal(fmtPercent(11.4), '11%');
  assert.equal(fmtPercent(96), '96%');
});

test('fmtBar 整块+八分块尾', () => {
  assert.equal(fmtBar(0), '░░░░░░░░░░');
  assert.equal(fmtBar(100), '██████████');
  assert.equal(fmtBar(10), '█░░░░░░░░░');
  assert.equal(fmtBar(30), '███░░░░░░░');
  // 24% → 2.4 格：2 整块 + 0.4 的八分块（round(0.4*8)=3 → EIGHTHS[2]='▍'）
  assert.equal(fmtBar(24), '██▍░░░░░░░');
  // 92% → 9.2 格：9 整块 + ▎（round(0.2*8)=2 → EIGHTHS[1]），与设计稿告警态一致
  assert.equal(fmtBar(92), '█████████▎');
  // 5% → 0.5 格：无整块，只有 ▌
  assert.equal(fmtBar(5), '▌░░░░░░░░░');
});
