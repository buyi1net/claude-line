import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchClaudeSubscription,
  fetchCodexSubscription,
  fetchCopilotSubscription,
  fetchGeminiSubscription,
  parseClaudeSubscription,
  parseCodexSubscription,
  parseCopilotSubscription,
  parseGeminiSubscription,
} from '../shared/official-subscription.ts';

test('Claude 官方订阅解析已知与新增窗口，并保留 extra usage 余额', () => {
  const usage = parseClaudeSubscription({
    five_hour: { utilization: 20, resets_at: '2033-05-18T00:00:00Z' },
    seven_day: { utilization: 65 },
    future_window: { utilization: 10 },
    extra_usage: { is_enabled: true, monthly_limit: 100, used_credits: 25, currency: 'USD' },
  });
  assert.equal(usage?.mode, 'hybrid');
  assert.deepEqual(usage?.quota?.windows.map((item) => [item.label, item.remainingPercent]), [
    ['5h', 80],
    ['7d', 35],
    ['future_window', 90],
  ]);
  assert.deepEqual(usage?.balance, { amount: 75, currency: 'USD' });
});

test('Claude 官方订阅请求使用 OAuth beta 协议', async () => {
  let url = '';
  let headers: Record<string, string> = {};
  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    url = String(input);
    headers = init?.headers as Record<string, string>;
    return new Response(JSON.stringify({ five_hour: { utilization: 50 } }));
  }) as typeof fetch;
  const usage = await fetchClaudeSubscription('oauth-token', request);
  assert.equal(url, 'https://api.anthropic.com/api/oauth/usage');
  assert.equal(headers.Authorization, 'Bearer oauth-token');
  assert.equal(headers['anthropic-beta'], 'oauth-2025-04-20');
  assert.equal(usage?.quota?.windows[0].remainingPercent, 50);
});

test('Codex 官方订阅解析 5h/7d/30d 窗口', () => {
  const usage = parseCodexSubscription({
    rate_limit: {
      primary_window: { used_percent: 25, limit_window_seconds: 18_000, reset_at: 2_000_000_000 },
      secondary_window: { used_percent: 60, limit_window_seconds: 604_800 },
    },
  });
  assert.deepEqual(usage?.quota?.windows.map((item) => [item.label, item.remainingPercent]), [
    ['5h', 75],
    ['7d', 40],
  ]);
});

test('Codex 查询附带可选 ChatGPT 账号 ID', async () => {
  let headers: Record<string, string> = {};
  const request = (async (_input: string | URL | Request, init?: RequestInit) => {
    headers = init?.headers as Record<string, string>;
    return new Response(JSON.stringify({ rate_limit: { primary_window: { used_percent: 10 } } }));
  }) as typeof fetch;
  await fetchCodexSubscription('token', 'account-1', request);
  assert.equal(headers['ChatGPT-Account-Id'], 'account-1');
  assert.equal(headers.Authorization, 'Bearer token');
});

test('Gemini 官方订阅按模型族取最低剩余值', () => {
  const usage = parseGeminiSubscription({
    buckets: [
      { modelId: 'gemini-2.5-pro', remainingFraction: 0.8 },
      { modelId: 'gemini-3-pro', remainingFraction: 0.3 },
      { modelId: 'gemini-2.5-flash', remainingFraction: 0.7 },
    ],
  });
  assert.deepEqual(usage?.quota?.windows.map((item) => [item.label, item.remainingPercent]), [
    ['Gemini Pro', 30],
    ['Gemini Flash', 70],
  ]);
});

test('Gemini 查询先取项目再取用户额度', async () => {
  const urls: string[] = [];
  const bodies: string[] = [];
  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    urls.push(String(input));
    bodies.push(String(init?.body ?? ''));
    return urls.length === 1
      ? new Response(JSON.stringify({ cloudaicompanionProject: { id: 'project-1' } }))
      : new Response(JSON.stringify({ buckets: [{ modelId: 'gemini-pro', remainingFraction: 0.5 }] }));
  }) as typeof fetch;
  const usage = await fetchGeminiSubscription('token', request);
  assert.deepEqual(urls, [
    'https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist',
    'https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota',
  ]);
  assert.deepEqual(JSON.parse(bodies[1]), { project: 'project-1' });
  assert.equal(usage?.quota?.windows[0].remainingPercent, 50);
});

test('Gemini 额度查询只使用传入 access token，不触发 token refresh', async () => {
  const urls: string[] = [];
  const authorizations: string[] = [];
  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    urls.push(String(input));
    authorizations.push((init?.headers as Record<string, string>).Authorization);
    return urls.length === 1
      ? new Response(JSON.stringify({ cloudaicompanionProject: { id: 'project-1' } }))
      : new Response(JSON.stringify({ buckets: [{ modelId: 'gemini-pro', remainingFraction: 0.5 }] }));
  }) as typeof fetch;
  const usage = await fetchGeminiSubscription('access-token', request);
  assert.equal(usage?.quota?.windows[0].remainingPercent, 50);
  assert.ok(urls.every((url) => url !== 'https://oauth2.googleapis.com/token'));
  assert.deepEqual(authorizations, ['Bearer access-token', 'Bearer access-token']);
});

test('Copilot 官方订阅读取 Premium interactions 百分比', async () => {
  const sample = {
    quota_reset_date: '2033-05-18T00:00:00Z',
    quota_snapshots: { premium_interactions: { percent_remaining: 62, entitlement: 100, remaining: 62 } },
  };
  assert.equal(parseCopilotSubscription(sample)?.quota?.windows[0].remainingPercent, 62);
  let url = '';
  const request = (async (input: string | URL | Request) => {
    url = String(input);
    return new Response(JSON.stringify(sample));
  }) as typeof fetch;
  await fetchCopilotSubscription('github-token', 'github.example.com', request);
  assert.equal(url, 'https://github.example.com/api/v3/copilot_internal/user');
});
