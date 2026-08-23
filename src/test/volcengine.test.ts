import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseVolcengineAgentPlan,
  parseVolcengineCodingPlan,
  signVolcengineRequest,
  volcengineCanonicalQuery,
  volcengineRegion,
} from '../shared/volcengine.ts';

test('火山方舟签名使用固定查询顺序、火山 scope 与空 body hash', () => {
  const query = volcengineCanonicalQuery('GetAFPUsage', 'cn-beijing');
  assert.equal(query, 'Action=GetAFPUsage&Region=cn-beijing&Version=2024-01-01');
  const signed = signVolcengineRequest(
    'AKLTtest',
    'secretkey',
    'cn-beijing',
    query,
    new Date('2024-06-21T00:00:00Z'),
  );
  assert.equal(signed.xDate, '20240621T000000Z');
  assert.equal(signed.contentSha256, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.match(
    signed.authorization,
    /^HMAC-SHA256 Credential=AKLTtest\/20240621\/cn-beijing\/ark\/request, SignedHeaders=host;x-date;x-content-sha256;content-type, Signature=[0-9a-f]{64}$/,
  );
});

test('火山方舟从数据面主机提取 Region', () => {
  assert.equal(volcengineRegion('https://ark.cn-shanghai.volces.com/api/coding/v3'), 'cn-shanghai');
  assert.equal(volcengineRegion('https://example.com/api/coding'), 'cn-beijing');
});

test('火山 Agent Plan 绝对用量转换为剩余百分比', () => {
  const quota = parseVolcengineAgentPlan({
    Result: {
      AFPFiveHour: { Quota: 100, Used: 25, ResetTime: 2_000_000_000 },
      AFPWeekly: { Quota: '200', Used: '50' },
      AFPMonthly: { Quota: 0, Used: 0 },
    },
  });
  assert.deepEqual(quota?.windows.map((item) => [item.label, item.remainingPercent]), [
    ['5h', 75],
    ['7d', 75],
  ]);
  assert.equal(quota?.windows[0].resetMs, 2_000_000_000_000);
});

test('火山 Coding Plan 百分比窗口兼容字段别名', () => {
  const quota = parseVolcengineCodingPlan({
    Result: {
      QuotaUsage: [
        { Level: 'session', Percent: 20 },
        { Type: 'weekly', UsedPercent: '65' },
        { Window: 'unknown', Percent: 10 },
      ],
    },
  });
  assert.deepEqual(quota?.windows.map((item) => [item.label, item.remainingPercent]), [
    ['5h', 80],
    ['7d', 35],
  ]);
});

