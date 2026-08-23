import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchZhipuTeamQuota,
  fetchZhipuQuota,
  parseZhipuQuota,
  parseZhipuBalance,
  parseDeepSeekBalance,
  zhipuHost,
} from '../shared/zhipu.ts';

test('智谱团队套餐使用 type=2 与组织/项目头', async () => {
  let requestUrl = '';
  let headers: Record<string, string> = {};
  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    requestUrl = String(input);
    headers = init?.headers as Record<string, string>;
    return new Response(
      JSON.stringify({ data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, percentage: 20 }] } }),
    );
  }) as typeof fetch;
  const quota = await fetchZhipuTeamQuota('team-key', 'org-1', 'project-1', request);
  assert.equal(requestUrl, 'https://open.bigmodel.cn/api/monitor/usage/quota/limit?type=2');
  assert.equal(headers.Authorization, 'team-key');
  assert.equal(headers['bigmodel-organization'], 'org-1');
  assert.equal(headers['bigmodel-project'], 'project-1');
  assert.equal(quota?.windows[0].remainingPercent, 80);
});

const QUOTA_SAMPLE = {
  success: true,
  data: {
    level: 'max',
    limits: [
      { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 58, nextResetTime: 1_800_000_000_000 },
      { type: 'TOKENS_LIMIT', unit: 6, number: 7, percentage: 13, nextResetTime: 1_850_000_000_000 },
    ],
  },
};

test('智谱额度：percentage 是已用口径 → 剩余取 100-x，unit 锚定窗口', () => {
  const q = parseZhipuQuota(QUOTA_SAMPLE)!;
  assert.equal(q.provider, 'zhipu');
  assert.deepEqual(q.windows.map((window) => window.label), ['5h', '7d']);
  assert.equal(q.windows[0].remainingPercent, 42);
  assert.equal(q.windows[0].resetMs, 1_800_000_000_000);
  assert.equal(q.windows[1].remainingPercent, 87);
});

test('CREDIT_LIMIT 改名兼容（大小写不敏感）', () => {
  const q = parseZhipuQuota({
    data: { limits: [{ type: 'credit_limit', unit: 3, percentage: 20 }] },
  })!;
  assert.equal(q.windows[0].remainingPercent, 80);
});

test('unit 缺失兜底：单条归 5h；多条无 reset 归 5h 其余升序', () => {
  const single = parseZhipuQuota({ data: { limits: [{ type: 'TOKENS_LIMIT', percentage: 10 }] } })!;
  assert.deepEqual(single.windows.map((window) => [window.label, window.remainingPercent]), [['5h', 90]]);

  const multi = parseZhipuQuota({
    data: {
      limits: [
        { type: 'TOKENS_LIMIT', percentage: 30, nextResetTime: 2000 },
        { type: 'TOKENS_LIMIT', percentage: 60 }, // 无 reset → 5h 桶
      ],
    },
  })!;
  assert.deepEqual(multi.windows.map((window) => [window.label, window.remainingPercent]), [
    ['5h', 40],
    ['7d', 70],
  ]);
});

test('未知 type / 空 limits / 非法结构 → null（收起行 3）', () => {
  assert.equal(parseZhipuQuota({ data: { limits: [{ type: 'OTHER', percentage: 1 }] } }), null);
  assert.equal(parseZhipuQuota({ data: { limits: [] } }), null);
  assert.equal(parseZhipuQuota(null), null);
  assert.equal(parseZhipuQuota({ data: { limits: [{ type: 'TOKENS_LIMIT' }] } }), null); // 无 percentage
});

test('余额：code!=200 或结构异常 → null', () => {
  assert.equal(parseZhipuBalance({ code: 200, data: { balance: 12.5 } }), 12.5);
  assert.equal(parseZhipuBalance({ code: 401, msg: 'unauthorized' }), null);
  assert.equal(parseZhipuBalance(null), null);
});

test('host 路由：bigmodel.cn → 国内站，其余 → api.z.ai', () => {
  assert.equal(zhipuHost('https://open.bigmodel.cn/api/anthropic'), 'https://open.bigmodel.cn');
  assert.equal(zhipuHost('https://api.z.ai/api/coding/paas/v4'), 'https://api.z.ai');
});

test('Zhipu 国际站额度保留独立站点标识', async () => {
  const request = (async () => new Response(JSON.stringify(QUOTA_SAMPLE), { status: 200 })) as typeof fetch;
  const quota = await fetchZhipuQuota('https://api.z.ai/api/coding/paas/v4', 'sample-key', request);
  assert.equal(quota?.provider, 'z.ai');
});

test('DeepSeek 多币种余额优先 CNY，字符串金额可解析', () => {
  assert.deepEqual(
    parseDeepSeekBalance({
      balance_infos: [
        { currency: 'USD', total_balance: '1.25' },
        { currency: 'CNY', total_balance: '8.50' },
      ],
    }),
    { amount: 8.5, currency: 'CNY' },
  );
});
