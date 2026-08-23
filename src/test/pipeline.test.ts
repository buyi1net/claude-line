import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../core/pipeline.ts';
import type { StatusData } from '../shared/types.ts';

// 固定 now 让倒计时可断言
const NOW = 1_800_000_000_000;

/** 订阅制常态样例（对应设计稿「订阅 · 常态」） */
function subscriptionFixture(): StatusData {
  return {
    cwd: 'D:/iAgent/claude-line',
    git: { branch: 'main', changed: 2, untracked: 1, ahead: 1, behind: 2 },
    timer: { seconds: 32, running: false },
    model: 'GLM-5.3',
    thinking: { enabled: true, level: 'max' },
    tokens: { input: 108000, output: 1800 },
    cacheHitRate: 96,
    ctx: { usedPercent: 11, sizeTokens: 1_000_000 },
    money: { sessionCost: { amount: 0.2, currency: 'USD' }, balance: null },
    quota: {
      provider: 'zhipu',
      windows: [
        { label: '5h', remainingPercent: 42, resetMs: NOW + (2 * 3600 + 18 * 60) * 1000 },
        { label: '7d', remainingPercent: 87, resetMs: NOW + 5 * 86400 * 1000 + 3 * 3600 * 1000 },
      ],
    },
  };
}

/** 去 ANSI 转义，便于对纯文本断言 */
function strip(s: string): string {
  return s.replace(/\x1b\[[0-9;]*m/g, '');
}

test('订阅制常态：三行 + 关键片段（去进度条版）', () => {
  const lines = render(subscriptionFixture(), NOW);
  assert.equal(lines.length, 3);
  assert.equal(strip(lines[0]), 'D:/iAgent/claude-line · ⎇ main +2 ~1 ↑1 ↓2 · ⏱ 00:32');
  assert.equal(strip(lines[1]), 'GLM-5.3 · 🧠 max · ↑108k ↓1.8k · ⚡ C96% · 🧩 ctx 11% · 109.8k/1M · 💰 $0.20');
  assert.equal(strip(lines[2]), 'Zhipu · ⏳ 5h 42% ·2h18m · 📅 7d 87% ·5d03h');
});

test('API 计费：两行 + 金额分母', () => {
  const d = subscriptionFixture();
  d.quota = null;
  d.money = { sessionCost: { amount: 0.2, currency: 'USD' }, balance: { amount: 12.5, currency: 'CNY' } };
  const lines = render(d, NOW);
  assert.equal(lines.length, 2);
  assert.equal(strip(lines[1]), 'GLM-5.3 · 🧠 max · ↑108k ↓1.8k · ⚡ C96% · 🧩 ctx 11% · 109.8k/1M · 💰 $0.20/¥12.50');
});

test('低余额分母转红（保留红色转义断言）', () => {
  const d = subscriptionFixture();
  d.quota = null;
  d.money = { sessionCost: { amount: 0.2, currency: 'USD' }, balance: { amount: 3.2, currency: 'CNY' } };
  const lines = render(d, NOW);
  const hot = `\x1b[38;2;247;118;142m¥3.20\x1b[0m`;  assert.ok(lines[1].includes(hot), '分母应为红色 ¥3.20');
});

test('收起态：非 git · 思考关 · 缓存 0% · 余额缺失', () => {
  const d = subscriptionFixture();
  d.git = null;
  d.timer = null;
  d.thinking = { enabled: false };
  d.cacheHitRate = null;
  d.ctx = { usedPercent: 0, sizeTokens: 1_000_000 };
  d.quota.windows = d.quota.windows.slice(1);
  const lines = render(d, NOW);
  assert.equal(strip(lines[0]), 'D:/iAgent/claude-line');
  assert.equal(strip(lines[1]), 'GLM-5.3 · ↑108k ↓1.8k · ⚡ C0% · 🧩 ctx 0% · 109.8k/1M · 💰 $0.20');
  assert.equal(strip(lines[2]), 'Zhipu · 📅 7d 87% ·5d03h');
});

test('告警态：ctx 92% 红 · 缓存 31% 红 · 5h 剩 7% 红', () => {
  const d = subscriptionFixture();
  d.cacheHitRate = 31;
  d.ctx = { usedPercent: 92, sizeTokens: 1_000_000 };
  d.quota.windows[0] = { label: '5h', remainingPercent: 7, resetMs: NOW + 3600 * 1000 };
  const lines = render(d, NOW);
  const red = (s: string) => `\x1b[38;2;247;118;142m${s}\x1b[0m`;
  assert.ok(lines[1].includes(red('⚡ C31%')));
  assert.ok(lines[1].includes(red('🧩')));
  assert.ok(lines[1].includes(red('ctx 92%')));
  assert.ok(lines[1].includes(red('· 109.8k/1M')));
  assert.ok(lines[2].includes(red('5h 7%')));
});

test('混合计费：余额与动态额度窗口同时显示', () => {
  const d = subscriptionFixture();
  d.money.balance = { amount: 18.5, currency: 'CNY' };
  d.quota = {
    provider: 'apikey.fun',
    windows: [
      { label: '1d', remainingPercent: 80, resetMs: null },
      { label: '30d', remainingPercent: 55, resetMs: null },
    ],
  };
  const lines = render(d, NOW);
  assert.equal(lines.length, 3);
  assert.ok(strip(lines[1]).endsWith('💰 $0.20/¥18.50'));
  assert.equal(strip(lines[2]), 'ApiKey · 📅 1d 80% · 📅 30d 55%');
});

test('Claude 未提供累计费用时不估算，余额保留原币种和分母位置', () => {
  const d = subscriptionFixture();
  d.quota = null;
  d.money = { sessionCost: null, balance: { amount: 12.5, currency: 'CNY' } };
  const lines = render(d, NOW);
  assert.ok(strip(lines[1]).endsWith('💰 --/¥12.50'));
});

test('慢请求 ⏱ 转黄', () => {
  const d = subscriptionFixture();
  d.timer = { seconds: 108, running: true };
  const lines = render(d, NOW);
  const yellow = `\x1b[38;2;224;175;104m⏱ 01:48\x1b[0m`;
  assert.ok(lines[0].includes(yellow));
});

test('安全档全档有色：ctx 绿、额度绿（2026-08-19 定稿）', () => {
  const d = subscriptionFixture(); // ctx 11% 安全档、5h 42%、7d 87%（均安全档）
  const lines = render(d, NOW);
  const green = (s: string) => `\x1b[38;2;158;206;106m${s}\x1b[0m`;
  assert.ok(lines[1].includes(green('🧩')));
  assert.ok(lines[1].includes(green('ctx 11%')));
  assert.ok(lines[1].includes(green('· 109.8k/1M')));
  assert.ok(lines[2].includes(green('5h 42%')));
  assert.ok(lines[2].includes(green('7d 87%')));
});
