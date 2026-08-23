import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { configureClaudeStatusLine, removeClaudeStatusLine } from '../adapters/claude-code/setup.ts';

function fixtureRoot(name: string): { root: string; plugin: string; config: string } {
  const root = resolve('.test-cache', `setup-${name}-${process.pid}`);
  rmSync(root, { recursive: true, force: true });
  const plugin = join(root, 'plugin');
  const config = join(root, 'config');
  mkdirSync(join(plugin, '.claude-plugin'), { recursive: true });
  mkdirSync(join(plugin, 'src', 'adapters', 'claude-code'), { recursive: true });
  writeFileSync(join(plugin, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'claude-line' }));
  writeFileSync(join(plugin, 'src', 'adapters', 'claude-code', 'index.ts'), '');
  return { root, plugin, config };
}

test('跨平台 setup 保留原配置、备份 settings 并只写 statusLine', () => {
  const fixture = fixtureRoot('write');
  try {
    mkdirSync(fixture.config, { recursive: true });
    const original = { env: { ANTHROPIC_BASE_URL: 'https://example.invalid' }, permissions: { allow: [] } };
    writeFileSync(join(fixture.config, 'settings.json'), JSON.stringify(original));

    const result = configureClaudeStatusLine({
      pluginRoot: fixture.plugin,
      configDir: fixture.config,
      now: Date.parse('2026-08-19T12:00:00Z'),
    });
    const saved = JSON.parse(readFileSync(result.settingsPath, 'utf8'));
    assert.equal(result.updated, true);
    assert.ok(result.backupPath && existsSync(result.backupPath));
    assert.deepEqual(JSON.parse(readFileSync(result.backupPath!, 'utf8')), original);
    assert.deepEqual(saved.env, original.env);
    assert.deepEqual(saved.permissions, original.permissions);
    assert.equal(saved.statusLine.type, 'command');
    assert.equal(saved.statusLine.refreshInterval, 1);
    assert.match(saved.statusLine.command, /^node ".*\/src\/adapters\/claude-code\/index\.ts"$/);

    const second = configureClaudeStatusLine({ pluginRoot: fixture.plugin, configDir: fixture.config });
    assert.equal(second.updated, false);
    assert.equal(second.backupPath, null);
  } finally {
    rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('setup 遇到非法 settings JSON 时停止且不覆盖原文件', () => {
  const fixture = fixtureRoot('invalid');
  try {
    mkdirSync(fixture.config, { recursive: true });
    const settingsPath = join(fixture.config, 'settings.json');
    writeFileSync(settingsPath, '{ broken');
    assert.throws(() => configureClaudeStatusLine({ pluginRoot: fixture.plugin, configDir: fixture.config }));
    assert.equal(readFileSync(settingsPath, 'utf8'), '{ broken');
  } finally {
    rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('remove 只删除 claude-line statusLine，保留其它配置并保持幂等', () => {
  const fixture = fixtureRoot('remove');
  try {
    mkdirSync(fixture.config, { recursive: true });
    const original = { env: { KEEP: 'yes' }, permissions: { allow: ['Read'] } };
    writeFileSync(join(fixture.config, 'settings.json'), JSON.stringify(original));
    configureClaudeStatusLine({
      pluginRoot: fixture.plugin,
      configDir: fixture.config,
      now: Date.parse('2026-08-19T12:00:00Z'),
    });

    const result = removeClaudeStatusLine({
      pluginRoot: fixture.plugin,
      configDir: fixture.config,
      now: Date.parse('2026-08-19T12:01:00Z'),
    });
    const saved = JSON.parse(readFileSync(result.settingsPath, 'utf8'));
    assert.equal(result.updated, true);
    assert.ok(result.backupPath && existsSync(result.backupPath));
    assert.equal(Object.hasOwn(saved, 'statusLine'), false);
    assert.deepEqual(saved, original);

    const second = removeClaudeStatusLine({ pluginRoot: fixture.plugin, configDir: fixture.config });
    assert.equal(second.updated, false);
    assert.equal(second.backupPath, null);

    writeFileSync(
      join(fixture.config, 'settings.json'),
      JSON.stringify({
        ...original,
        statusLine: {
          type: 'command',
          command: 'node "C:/Users/test/.claude/plugins/cache/claude-line/claude-line/0.0.0/src/adapters/claude-code/index.ts"',
          refreshInterval: 1,
        },
      }),
    );
    const previousVersion = removeClaudeStatusLine({
      pluginRoot: fixture.plugin,
      configDir: fixture.config,
      now: Date.parse('2026-08-19T12:02:00Z'),
    });
    assert.equal(previousVersion.updated, true);
    assert.equal(Object.hasOwn(JSON.parse(readFileSync(previousVersion.settingsPath, 'utf8')), 'statusLine'), false);
  } finally {
    rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('remove 不删除用户自己的 statusLine', () => {
  const fixture = fixtureRoot('remove-custom');
  try {
    mkdirSync(fixture.config, { recursive: true });
    const original = { statusLine: { type: 'command', command: 'node "D:/custom/statusline.ts"' } };
    const settingsPath = join(fixture.config, 'settings.json');
    writeFileSync(settingsPath, JSON.stringify(original));

    const result = removeClaudeStatusLine({ pluginRoot: fixture.plugin, configDir: fixture.config });
    assert.equal(result.updated, false);
    assert.equal(result.backupPath, null);
    assert.deepEqual(JSON.parse(readFileSync(settingsPath, 'utf8')), original);
  } finally {
    rmSync(fixture.root, { recursive: true, force: true });
  }
});
