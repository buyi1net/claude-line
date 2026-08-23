import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchProviderUsage,
  fetchConfiguredProviderUsage,
  findProviderQueryConfig,
  parseKimiQuota,
  parseMiniMaxQuota,
  parseNovitaBalance,
  parseOpenRouterBalance,
  parseSiliconFlowBalance,
  parseStepFunBalance,
  parseSub2ApiUsage,
  parseZenMuxQuota,
} from '../shared/provider-usage.ts';

test('中转查询配置只按完整域名标签匹配', () => {
  const configs = [
    { id: 'relay-a', matchHosts: ['*.relay.example'], protocol: 'generic-balance' as const },
  ];
  assert.equal(findProviderQueryConfig('https://api.relay.example/v1', configs)?.id, 'relay-a');
  assert.equal(findProviderQueryConfig('https://relay.example.evil.test/v1', configs), null);
});

test('中转查询配置的普通主机精确匹配，子域必须显式使用通配符', () => {
  const configs = [
    { id: 'relay-a', matchHosts: ['relay.example'], protocol: 'generic-balance' as const },
  ];
  assert.equal(findProviderQueryConfig('https://relay.example/v1', configs)?.id, 'relay-a');
  assert.equal(findProviderQueryConfig('https://api.relay.example/v1', configs), null);
});

test('New API 查询使用独立后台凭据，不复用推理 Key', async () => {
  let headers: Record<string, string> = {};
  const request = (async (_input: string | URL | Request, init?: RequestInit) => {
    headers = init?.headers as Record<string, string>;
    return new Response(JSON.stringify({ success: true, data: { quota: 2_500_000, used_quota: 500_000 } }));
  }) as typeof fetch;
  const usage = await fetchConfiguredProviderUsage(
    {
      id: 'my-new-api',
      matchHosts: ['relay.example'],
      protocol: 'new-api',
      accessToken: 'admin-token',
      userId: '42',
    },
    'https://relay.example/v1',
    'inference-key',
    request,
  );
  assert.equal(headers.Authorization, 'Bearer admin-token');
  assert.equal(headers['New-Api-User'], '42');
  assert.deepEqual(usage?.balance, { amount: 5, currency: 'USD' });
});

test('跨域通用余额查询不自动泄露推理 Key', async () => {
  let called = false;
  const request = (async () => {
    called = true;
    return new Response('{}');
  }) as typeof fetch;
  const usage = await fetchConfiguredProviderUsage(
    {
      id: 'relay-a',
      matchHosts: ['relay.example'],
      protocol: 'generic-balance',
      baseUrl: 'https://billing.example',
    },
    'https://relay.example/v1',
    'inference-key',
    request,
  );
  assert.equal(usage, null);
  assert.equal(called, false);
});

test('第三方余额解析：数值/字符串、币种和 Novita 单位换算', () => {
  assert.deepEqual(parseStepFunBalance({ balance: '12.5' }), { amount: 12.5, currency: 'CNY' });
  assert.deepEqual(parseSiliconFlowBalance({ data: { totalBalance: '7.2' } }, false), {
    amount: 7.2,
    currency: 'CNY',
  });
  assert.deepEqual(parseSiliconFlowBalance({ data: { totalBalance: 3 } }, true), {
    amount: 3,
    currency: 'USD',
  });
  assert.deepEqual(parseOpenRouterBalance({ data: { total_credits: 20, total_usage: 6.5 } }), {
    amount: 13.5,
    currency: 'USD',
  });
  assert.deepEqual(parseNovitaBalance({ availableBalance: 123456 }), { amount: 12.3456, currency: 'USD' });
});

test('Kimi 套餐：绝对剩余量换算为 5h/7d 剩余百分比', () => {
  const quota = parseKimiQuota({
    limits: [{ detail: { limit: 100, remaining: 25, resetTime: 2_000_000_000 } }],
    usage: { limit: '400', remaining: '300', resetTime: '2033-05-18T00:00:00Z' },
  })!;
  assert.deepEqual(quota.windows.map((window) => [window.label, window.remainingPercent]), [
    ['5h', 25],
    ['7d', 75],
  ]);
  assert.equal(quota.windows[0].resetMs, 2_000_000_000_000);
});

test('MiniMax 套餐：直接使用剩余百分比，未启用周桶不展示', () => {
  const quota = parseMiniMaxQuota({
    base_resp: { status_code: 0 },
    model_remains: [
      { model_name: 'video', current_interval_remaining_percent: 1 },
      {
        model_name: 'general',
        current_interval_remaining_percent: 66,
        current_weekly_status: 3,
      },
    ],
  })!;
  assert.deepEqual(quota.windows.map((window) => [window.label, window.remainingPercent]), [['5h', 66]]);
});

test('ZenMux 套餐：usage_percentage 小数口径换算为剩余百分比', () => {
  const quota = parseZenMuxQuota({
    success: true,
    data: {
      quota_5_hour: { usage_percentage: 0.2, resets_at: '2033-05-18T00:00:00Z' },
      quota_7_day: { usage_percentage: '0.65' },
    },
  })!;
  assert.deepEqual(quota.windows.map((window) => [window.label, window.remainingPercent]), [
    ['5h', 80],
    ['7d', 35],
  ]);
});

test('Sub2API 钱包与 API Key 配额解析为余额', () => {
  assert.deepEqual(parseSub2ApiUsage({ isValid: true, mode: 'unrestricted', remaining: 9.5, unit: 'USD' }), {
    mode: 'api',
    balance: { amount: 9.5, currency: 'USD' },
  });
  assert.deepEqual(
    parseSub2ApiUsage({ isValid: true, mode: 'quota_limited', quota: { remaining: 4, unit: 'CNY' } }),
    { mode: 'api', balance: { amount: 4, currency: 'CNY' } },
  );
});

test('Sub2API 订阅：日/周/月窗口统一为剩余百分比', () => {
  const usage = parseSub2ApiUsage({
    isValid: true,
    subscription: {
      daily_usage_usd: 2,
      daily_limit_usd: 10,
      weekly_usage_usd: 25,
      weekly_limit_usd: 100,
      monthly_usage_usd: 150,
      monthly_limit_usd: 200,
    },
  })!;
  assert.equal(usage.mode, 'subscription');
  assert.deepEqual(usage.quota?.windows.map((window) => [window.label, window.remainingPercent]), [
    ['1d', 80],
    ['7d', 75],
    ['30d', 25],
  ]);
});

test('Sub2API 配额与限流并存时保留余额和全部窗口', () => {
  const usage = parseSub2ApiUsage({
    isValid: true,
    quota: { remaining: 8, unit: 'USD' },
    rate_limits: [
      { window: '5h', used: 25, limit: 100, reset_at: 2_000_000_000 },
      { window: '7d', used: 10, limit: 20 },
    ],
  })!;
  assert.equal(usage.mode, 'hybrid');
  assert.deepEqual(usage.balance, { amount: 8, currency: 'USD' });
  assert.deepEqual(usage.quota?.windows.map((window) => [window.label, window.remainingPercent]), [
    ['5h', 75],
    ['7d', 50],
  ]);
});

test('ApiKey 查询固定落到同源 /v1/usage，使用 Bearer 鉴权', async () => {
  let requestUrl = '';
  let authorization = '';
  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    requestUrl = String(input);
    authorization = String((init?.headers as Record<string, string>)?.Authorization ?? '');
    return new Response(JSON.stringify({ isValid: true, remaining: 6, unit: 'USD' }), { status: 200 });
  }) as typeof fetch;

  const usage = await fetchProviderUsage('sub2api', 'https://api.apikey.fun/v1/', 'sample-key', request);
  assert.equal(requestUrl, 'https://api.apikey.fun/v1/usage');
  assert.equal(authorization, 'Bearer sample-key');
  assert.deepEqual(usage?.balance, { amount: 6, currency: 'USD' });
});

test('Zhipu 国际站额度失败时不把 Key 发送到国内余额端点', async () => {
  const requestUrls: string[] = [];
  const request = (async (input: string | URL | Request) => {
    requestUrls.push(String(input));
    return new Response('{}', { status: 401 });
  }) as typeof fetch;

  const usage = await fetchProviderUsage('zhipu', 'https://api.z.ai/api/anthropic', 'sample-key', request);
  assert.equal(usage, null);
  assert.deepEqual(requestUrls, ['https://api.z.ai/api/monitor/usage/quota/limit']);
});
