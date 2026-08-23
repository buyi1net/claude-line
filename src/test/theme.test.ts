import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ctxTone, quotaTone, cacheTone, timerTone, balanceTone, fg, C } from '../core/theme.ts';

test('ctx 分档边界（85/70）', () => {
  assert.equal(ctxTone(84), 'mid');
  assert.equal(ctxTone(85), 'hot');
  assert.equal(ctxTone(69), 'dim');
  assert.equal(ctxTone(70), 'mid');
  assert.equal(ctxTone(92), 'hot');
});

test('额度分档边界（剩余口径 10/30）', () => {
  assert.equal(quotaTone(31), 'dim');
  assert.equal(quotaTone(30), 'mid');
  assert.equal(quotaTone(11), 'mid');
  assert.equal(quotaTone(10), 'hot');
  assert.equal(quotaTone(7), 'hot');
});

test('缓存/计时/余额分档', () => {
  assert.equal(cacheTone(96), 'base');
  assert.equal(cacheTone(49), 'hot');
  assert.equal(cacheTone(50), 'base');
  assert.equal(timerTone(60), 'dim');
  assert.equal(timerTone(61), 'mid');
  assert.equal(balanceTone(5.01), 'dim');
  assert.equal(balanceTone(5), 'hot');
});

test('fg truecolor 转义格式', () => {
  assert.equal(fg(C.blue, 'x'), '\x1b[38;2;122;162;247mx\x1b[0m');
});
