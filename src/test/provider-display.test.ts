import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayProviderName } from '../shared/provider-display.ts';

test('供应商内部标识统一显示为官方拉丁品牌名', () => {
  assert.equal(displayProviderName('zhipu'), 'Zhipu');
  assert.equal(displayProviderName('z.ai'), 'Zhipu');
  assert.equal(displayProviderName('kimi'), 'Kimi');
  assert.equal(displayProviderName('minimax-cn'), 'MiniMax');
  assert.equal(displayProviderName('siliconflow-en'), 'SiliconFlow');
  assert.equal(displayProviderName('openrouter'), 'OpenRouter');
  assert.equal(displayProviderName('apikey.fun'), 'ApiKey');
});

test('未知供应商保留宿主提供的名称，供 Pi 和自定义中转使用', () => {
  assert.equal(displayProviderName('My Gateway'), 'My Gateway');
});
