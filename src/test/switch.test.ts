import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { buildClaudeProviderIdentity } from '../adapters/claude-code/provider.ts';

test('DeepSeek 切到 GLM：下一帧立即隐藏仍在 TTL 内的旧余额', () => {
  const root = resolve('.test-cache', `switch-${process.pid}-${Date.now()}`);
  const cacheDir = join(root, 'cache');
  const settingsPath = join(root, 'settings.json');
  mkdirSync(cacheDir, { recursive: true });

  try {
    const now = Date.now();
    const oldProvider = buildClaudeProviderIdentity('https://api.deepseek.com', 'deepseek-key');
    writeFileSync(
      settingsPath,
      JSON.stringify({
        env: {
          ANTHROPIC_BASE_URL: 'https://open.bigmodel.cn/api/anthropic',
          ANTHROPIC_AUTH_TOKEN: 'zhipu-key',
        },
      }),
    );
    writeFileSync(
      join(cacheDir, 'source.json'),
      JSON.stringify({
        ts: now,
        value: {
          providerKey: oldProvider.key,
          status: 'ready',
          attemptTs: now,
        },
      }),
    );
    writeFileSync(join(cacheDir, 'mode.json'), JSON.stringify({ ts: now, value: 'api' }));
    writeFileSync(
      join(cacheDir, 'balance.json'),
      JSON.stringify({ ts: now, value: { amount: 373.69, currency: 'CNY' } }),
    );

    const result = spawnSync(process.execPath, [resolve('src/adapters/claude-code/index.ts')], {
      input: JSON.stringify({ cwd: 'D:/x', model: { display_name: 'GLM-5' } }),
      encoding: 'utf8',
      env: {
        ...process.env,
        CLAUDE_LINE_CACHE_DIR: cacheDir,
        CLAUDE_LINE_SETTINGS_PATH: settingsPath,
        CLAUDE_LINE_DISABLE_REFRESH: '1',
      },
    });

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.includes('373.69'), false, '不得继续显示 DeepSeek 旧余额');
    assert.equal(result.stdout.trimEnd().split('\n').length, 2, '刷新期间使用无供应商数据的两行布局');

    const source = JSON.parse(readFileSync(join(cacheDir, 'source.json'), 'utf8')).value;
    assert.equal(source.status, 'pending');
    assert.notEqual(source.providerKey, oldProvider.key);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('同一轮对话结束事件只让入口刷新一次', () => {
  const root = resolve('.test-cache', `turn-refresh-${process.pid}-${Date.now()}`);
  const cacheDir = join(root, 'cache');
  const settingsPath = join(root, 'settings.json');
  const transcriptPath = join(root, 'transcript.jsonl');
  mkdirSync(cacheDir, { recursive: true });

  try {
    const now = Date.now();
    const provider = buildClaudeProviderIdentity('https://api.deepseek.com', 'deepseek-key');
    writeFileSync(
      settingsPath,
      JSON.stringify({
        env: {
          ANTHROPIC_BASE_URL: 'https://api.deepseek.com',
          ANTHROPIC_AUTH_TOKEN: 'deepseek-key',
        },
      }),
    );
    writeFileSync(
      transcriptPath,
      [
        JSON.stringify({ type: 'user', timestamp: new Date(now - 2_000).toISOString(), message: {} }),
        JSON.stringify({
          type: 'assistant',
          timestamp: new Date(now - 1_000).toISOString(),
          message: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }], usage: {} },
        }),
      ].join('\n'),
    );
    writeFileSync(
      join(cacheDir, 'source.json'),
      JSON.stringify({
        ts: now - 5_000,
        value: { providerKey: provider.key, status: 'ready', attemptTs: now - 5_000 },
      }),
    );
    writeFileSync(join(cacheDir, 'mode.json'), JSON.stringify({ ts: now, value: 'api' }));
    writeFileSync(
      join(cacheDir, 'balance.json'),
      JSON.stringify({ ts: now, value: { amount: 100, currency: 'USD' } }),
    );
    writeFileSync(
      join(cacheDir, 'model-snapshot.json'),
      JSON.stringify({ ts: now, value: { sessionA: 'deepseek-chat' } }),
    );

    const input = JSON.stringify({
      cwd: 'D:/x',
      session_id: 'sessionA',
      transcript_path: transcriptPath,
      model: { id: 'deepseek-chat', display_name: 'DeepSeek' },
    });
    const env = {
      ...process.env,
      CLAUDE_LINE_CACHE_DIR: cacheDir,
      CLAUDE_LINE_SETTINGS_PATH: settingsPath,
      CLAUDE_LINE_DISABLE_REFRESH: '1',
    };
    const first = spawnSync(process.execPath, [resolve('src/adapters/claude-code/index.ts')], {
      input,
      encoding: 'utf8',
      env,
    });
    assert.equal(first.status, 0, first.stderr);
    const afterFirst = JSON.parse(readFileSync(join(cacheDir, 'source.json'), 'utf8'));
    assert.ok(afterFirst.value.attemptTs > now - 5_000);
    assert.equal(
      JSON.parse(readFileSync(join(cacheDir, 'turn-completion-snapshot.json'), 'utf8')).value.sessionA,
      `${now - 2_000}:${now - 1_000}`,
    );

    const second = spawnSync(process.execPath, [resolve('src/adapters/claude-code/index.ts')], {
      input,
      encoding: 'utf8',
      env,
    });
    assert.equal(second.status, 0, second.stderr);
    const afterSecond = JSON.parse(readFileSync(join(cacheDir, 'source.json'), 'utf8'));
    assert.deepEqual(afterSecond, afterFirst);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('每分钟兜底刷新在模型长时间运行期间仍然生效', () => {
  const root = resolve('.test-cache', `idle-refresh-${process.pid}-${Date.now()}`);
  const cacheDir = join(root, 'cache');
  const settingsPath = join(root, 'settings.json');
  const transcriptPath = join(root, 'transcript.jsonl');
  mkdirSync(cacheDir, { recursive: true });

  try {
    const now = Date.now();
    const turnStartedAt = now - 3_000;
    const turnCompletedAt = now - 2_000;
    const provider = buildClaudeProviderIdentity('https://api.deepseek.com', 'deepseek-key');
    writeFileSync(
      settingsPath,
      JSON.stringify({
        env: {
          ANTHROPIC_BASE_URL: 'https://api.deepseek.com',
          ANTHROPIC_AUTH_TOKEN: 'deepseek-key',
        },
      }),
    );
    const completedLines = [
      JSON.stringify({ type: 'user', timestamp: new Date(turnStartedAt).toISOString(), message: {} }),
      JSON.stringify({
        type: 'assistant',
        timestamp: new Date(turnCompletedAt).toISOString(),
        message: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }], usage: {} },
      }),
    ];
    writeFileSync(transcriptPath, completedLines.join('\n'));
    writeFileSync(join(cacheDir, 'mode.json'), JSON.stringify({ ts: now, value: 'api' }));
    writeFileSync(
      join(cacheDir, 'balance.json'),
      JSON.stringify({ ts: now - 61_000, value: { amount: 100, currency: 'USD' } }),
    );
    writeFileSync(
      join(cacheDir, 'model-snapshot.json'),
      JSON.stringify({ ts: now, value: { sessionA: 'deepseek-chat' } }),
    );
    writeFileSync(
      join(cacheDir, 'turn-completion-snapshot.json'),
      JSON.stringify({ ts: now, value: { sessionA: `${turnStartedAt}:${turnCompletedAt}` } }),
    );

    const initialSource = {
      ts: now - 120_000,
      value: { providerKey: provider.key, status: 'ready', attemptTs: now - 120_000 },
    };
    writeFileSync(join(cacheDir, 'source.json'), JSON.stringify(initialSource));
    const input = JSON.stringify({
      cwd: 'D:/x',
      session_id: 'sessionA',
      transcript_path: transcriptPath,
      model: { id: 'deepseek-chat', display_name: 'DeepSeek' },
    });
    const env = {
      ...process.env,
      CLAUDE_LINE_CACHE_DIR: cacheDir,
      CLAUDE_LINE_SETTINGS_PATH: settingsPath,
      CLAUDE_LINE_DISABLE_REFRESH: '1',
    };

    const idle = spawnSync(process.execPath, [resolve('src/adapters/claude-code/index.ts')], {
      input,
      encoding: 'utf8',
      env,
    });
    assert.equal(idle.status, 0, idle.stderr);
    const afterIdle = JSON.parse(readFileSync(join(cacheDir, 'source.json'), 'utf8'));
    assert.ok(afterIdle.value.attemptTs > initialSource.value.attemptTs);

    writeFileSync(join(cacheDir, 'source.json'), JSON.stringify(initialSource));
    writeFileSync(
      transcriptPath,
      [...completedLines, JSON.stringify({ type: 'user', timestamp: new Date(now - 500).toISOString(), message: {} })].join(
        '\n',
      ),
    );
    const running = spawnSync(process.execPath, [resolve('src/adapters/claude-code/index.ts')], {
      input,
      encoding: 'utf8',
      env,
    });
    assert.equal(running.status, 0, running.stderr);
    const afterRunning = JSON.parse(readFileSync(join(cacheDir, 'source.json'), 'utf8'));
    assert.ok(afterRunning.value.attemptTs > initialSource.value.attemptTs);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
