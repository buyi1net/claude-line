import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildClaudeProviderIdentity } from '../adapters/claude-code/provider.ts';

test('供应商身份：归一化地址并识别内置查询供应商', () => {
  const deepseek = buildClaudeProviderIdentity('HTTPS://API.DEEPSEEK.COM/', 'key-a');
  const zhipu = buildClaudeProviderIdentity('https://open.bigmodel.cn/api/anthropic/', 'key-a');
  assert.equal(deepseek.kind, 'deepseek');
  assert.equal(deepseek.baseUrl, 'https://api.deepseek.com');
  assert.equal(zhipu.kind, 'zhipu');
  assert.equal(zhipu.baseUrl, 'https://open.bigmodel.cn/api/anthropic');
  assert.equal(buildClaudeProviderIdentity('https://api.kimi.com/coding/', 'k').kind, 'kimi');
  assert.equal(buildClaudeProviderIdentity('https://api.minimaxi.com/anthropic', 'k').kind, 'minimax-cn');
  assert.equal(buildClaudeProviderIdentity('https://api.minimax.io/anthropic', 'k').kind, 'minimax-en');
  assert.equal(buildClaudeProviderIdentity('https://api.stepfun.com/v1', 'k').kind, 'stepfun');
  assert.equal(buildClaudeProviderIdentity('https://api.siliconflow.cn/v1', 'k').kind, 'siliconflow-cn');
  assert.equal(buildClaudeProviderIdentity('https://api.siliconflow.com/v1', 'k').kind, 'siliconflow-en');
  assert.equal(buildClaudeProviderIdentity('https://openrouter.ai/api/v1', 'k').kind, 'openrouter');
  assert.equal(buildClaudeProviderIdentity('https://api.novita.ai/v3', 'k').kind, 'novita');
  assert.equal(buildClaudeProviderIdentity('https://api.apikey.fun', 'k').kind, 'sub2api');
});

test('Claude 官方空 Base URL 走 OAuth 订阅查询身份', () => {
  const provider = buildClaudeProviderIdentity('', '', null, 'oauth-token');
  assert.equal(provider.catalogId, 'anthropic');
  assert.equal(provider.kind, 'claude-subscription');
  assert.equal(provider.displayName, 'Anthropic');
  assert.equal(provider.key.includes('oauth-token'), false);
});

test('供应商身份：同地址换账号时指纹变化，且不包含凭据原文', () => {
  const a = buildClaudeProviderIdentity('https://api.deepseek.com', 'secret-account-a');
  const b = buildClaudeProviderIdentity('https://api.deepseek.com', 'secret-account-b');
  assert.notEqual(a.key, b.key);
  assert.equal(a.key.includes('secret-account-a'), false);
});

test('供应商身份：只匹配准确官方域名，伪装子域名保持 unknown', () => {
  assert.equal(buildClaudeProviderIdentity('https://openrouter.ai.evil.example/v1', 'k').kind, 'unknown');
  assert.equal(buildClaudeProviderIdentity('https://api.deepseek.com.evil.example/v1', 'k').kind, 'unknown');
  assert.equal(buildClaudeProviderIdentity('https://zenmux.ai.evil.example/v1', 'k').kind, 'unknown');
});
