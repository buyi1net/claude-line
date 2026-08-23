import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CC_SWITCH_CLAUDE_PRESET_COUNT,
  OFFICIAL_PROVIDERS,
  PROVIDER_CATALOG,
  PROVIDER_BRANDS,
  RELAY_PROVIDERS,
  findProviderByUrl,
} from '../shared/provider-catalog.ts';

test('供应商目录完整收录 cc-switch Claude 77 个原始预设并分成官方/中转两组', () => {
  const presets = PROVIDER_CATALOG.filter((provider) => provider.presetName);
  assert.equal(presets.length, CC_SWITCH_CLAUDE_PRESET_COUNT);
  assert.equal(OFFICIAL_PROVIDERS.filter((provider) => provider.presetName).length, 29);
  assert.equal(RELAY_PROVIDERS.filter((provider) => provider.presetName).length, 48);
  assert.equal(new Set(presets.map((provider) => provider.presetName)).size, CC_SWITCH_CLAUDE_PRESET_COUNT);
});

test('原始预设归并为品牌，站点与套餐只作为变体保留', () => {
  const presetBrands = PROVIDER_BRANDS.filter((brand) =>
    brand.variants.some((variant) => variant.presetName),
  );
  assert.equal(presetBrands.filter((brand) => brand.group === 'official').length, 20);
  assert.equal(presetBrands.filter((brand) => brand.group === 'relay').length, 45);

  const zhipu = presetBrands.find((brand) => brand.id === 'zhipu');
  assert.equal(zhipu?.displayName, 'Zhipu');
  assert.deepEqual(zhipu?.variants.map((variant) => variant.variant), ['China', 'International']);
  assert.ok(zhipu?.variants.every((variant) => variant.displayName === 'Zhipu'));
});

test('目录识别与查询能力分离：没有余额接口的中转站仍可识别品牌', () => {
  const provider = findProviderByUrl('https://api.zetaapi.ai/v1');
  assert.equal(provider?.displayName, 'ZetaAPI');
  assert.equal(provider?.group, 'relay');
  assert.equal(provider?.queryAccess, 'generic');
  assert.equal(provider?.queryKind, undefined);
});

test('同主机产品按具体路径优先识别', () => {
  assert.equal(
    findProviderByUrl('https://ark.cn-beijing.volces.com/api/plan/v3')?.id,
    'volcengine-agent-plan',
  );
  assert.equal(
    findProviderByUrl('https://ark.cn-beijing.volces.com/api/coding/v3')?.id,
    'volcengine-coding-plan',
  );
  assert.equal(findProviderByUrl('https://ark.cn-beijing.volces.com/api/compatible')?.id, 'doubao-seed');
});

test('域名匹配有标签边界，不接受伪装后缀', () => {
  assert.equal(findProviderByUrl('https://api.deepseek.com.evil.example/v1'), null);
  assert.equal(findProviderByUrl('https://open.bigmodel.cn.evil.example/v1'), null);
  assert.equal(findProviderByUrl('https://foo.zenmux.ai/v1')?.id, 'zenmux');
});

test('其它 Agent 宿主新增的服务与同品牌别名也进入共享目录', () => {
  assert.equal(findProviderByUrl('https://api.openai.com/v1')?.displayName, 'OpenAI');
  assert.equal(findProviderByUrl('https://team-a.openai.azure.com/openai')?.displayName, 'Azure OpenAI');
  assert.equal(findProviderByUrl('https://tokenhub.tencentmaas.com/v1')?.displayName, 'Tencent Hunyuan');
  assert.ok(OFFICIAL_PROVIDERS.find((provider) => provider.id === 'gemini')?.aliases?.includes('Google Official'));
  assert.ok(RELAY_PROVIDERS.find((provider) => provider.id === 'new-api')?.aliases?.includes('NewAPI'));
});
