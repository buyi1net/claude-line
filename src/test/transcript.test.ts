import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTail, resolveInterruptedAt } from '../adapters/claude-code/transcript.ts';

const NOW = Date.parse('2026-08-19T08:00:00.000Z');

function line(type: string, iso: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ type, timestamp: iso, ...extra });
}

const USER = (iso: string, withTool = false) =>
  line('user', iso, withTool ? { toolUseResult: {}, message: {} } : { message: {} });
const ASSIST = (iso: string, usage?: object, stopReason = 'end_turn') =>
  line('assistant', iso, {
    message: {
      ...(usage ? { usage } : {}),
      stop_reason: stopReason,
      content: [{ type: stopReason === 'tool_use' ? 'tool_use' : 'text' }],
    },
    isSidechain: false,
  });

test('执行中：最新真人消息晚于 assistant，秒表跳动', () => {
  const text = [
    ASSIST('2026-08-19T07:59:30.000Z', { input_tokens: 10, output_tokens: 5 }),
    USER('2026-08-19T07:59:57.720Z'),
    ASSIST('2026-08-19T07:59:58.000Z'), // 这条不该存在于此场景，构造反向：删掉
  ]
    .slice(0, 2)
    .join('\n');
  const r = parseTail(text, NOW);
  assert.equal(r.timer?.running, true);
  assert.equal(r.timer?.seconds, 2.28); // now - 07:59:57.720
});

test('冻结：assistant 晚于真人消息，差值即上轮耗时', () => {
  const text = [
    USER('2026-08-19T07:59:25.000Z'),
    ASSIST('2026-08-19T07:59:57.000Z', { input_tokens: 250, output_tokens: 201, cache_read_input_tokens: 147392, cache_creation_input_tokens: 0 }),
  ].join('\n');
  const r = parseTail(text, NOW);
  assert.equal(r.timer?.running, false);
  assert.equal(r.timer?.seconds, 32);
  assert.deepEqual(r.completedTurn, {
    startedAt: Date.parse('2026-08-19T07:59:25.000Z'),
    completedAt: Date.parse('2026-08-19T07:59:57.000Z'),
  });
  assert.deepEqual(r.turnUsage, { inputTokens: 250, outputTokens: 201, cacheReadTokens: 147392, cacheWriteTokens: 0 });
});

test('工具结果 user 行不算真人消息', () => {
  const text = [
    USER('2026-08-19T07:59:25.000Z'),
    ASSIST('2026-08-19T07:59:30.000Z', { input_tokens: 1, output_tokens: 2 }),
    USER('2026-08-19T07:59:35.000Z', true), // toolUseResult
    ASSIST('2026-08-19T07:59:40.000Z', { input_tokens: 3, output_tokens: 4 }),
  ].join('\n');
  const r = parseTail(text, NOW);
  // 真人消息仍是 07:59:25，最后 assistant 07:59:40 → 冻结 15s
  assert.equal(r.timer?.running, false);
  assert.equal(r.timer?.seconds, 15);
});

test('工具调用中的 assistant 不是整轮结束，最终 end_turn 才冻结', () => {
  const active = [
    USER('2026-08-19T07:59:25.000Z'),
    ASSIST('2026-08-19T07:59:30.000Z', { input_tokens: 1, output_tokens: 2 }, 'tool_use'),
    USER('2026-08-19T07:59:31.000Z', true),
    ASSIST('2026-08-19T07:59:40.000Z', { input_tokens: 3, output_tokens: 4 }, 'tool_use'),
    USER('2026-08-19T07:59:41.000Z', true),
  ].join('\n');
  const running = parseTail(active, NOW);
  assert.equal(running.timer?.running, true);
  assert.equal(running.timer?.seconds, 35);
  assert.equal(running.completedTurn, undefined);

  const completed = parseTail(`${active}\n${ASSIST('2026-08-19T07:59:57.000Z', { input_tokens: 5, output_tokens: 6 })}`, NOW);
  assert.equal(completed.timer?.running, false);
  assert.equal(completed.timer?.seconds, 32);
  assert.equal(completed.completedTurn?.completedAt, Date.parse('2026-08-19T07:59:57.000Z'));
});

test('子代理与无时间戳行被忽略；截断半行跳过', () => {
  const text = [
    line('assistant', '2026-08-19T07:59:20.000Z', { message: {}, isSidechain: true }),
    '{"type":"user","timestamp":"2026-08-19T07:59:25.0', // 截断
    USER('2026-08-19T07:59:26.000Z'),
    line('ai-title', 'no-ts-field'),
  ].join('\n');
  const r = parseTail(text, NOW);
  assert.equal(r.timer?.running, true);
});

test('无真人消息：timer 收起但保留 usage', () => {
  const text = [ASSIST('2026-08-19T07:59:30.000Z', { input_tokens: 7, output_tokens: 8 })].join('\n');
  const r = parseTail(text, NOW);
  assert.equal(r.timer, null);
  assert.equal(r.turnUsage?.inputTokens, 7);
});

test('会话刚开（只有一条真人消息且已 3 秒）：running', () => {
  const text = [USER('2026-08-19T07:59:57.000Z')].join('\n');
  const r = parseTail(text, NOW);
  assert.equal(r.timer?.running, true);
  assert.equal(r.timer?.seconds, 3);
});

test('任务取消：session 转为 idle 时冻结在状态更新时间', () => {
  const text = [USER('2026-08-19T07:59:50.000Z')].join('\n');
  const idleAt = Date.parse('2026-08-19T07:59:54.250Z');
  const r = parseTail(text, NOW, idleAt);
  assert.equal(r.timer?.running, false);
  assert.equal(r.timer?.seconds, 4.25);
  assert.deepEqual(r.completedTurn, {
    startedAt: Date.parse('2026-08-19T07:59:50.000Z'),
    completedAt: idleAt,
  });
});

test('下一轮已经开始时仍保留最近一轮完成事件', () => {
  const text = [
    USER('2026-08-19T07:59:25.000Z'),
    ASSIST('2026-08-19T07:59:30.000Z'),
    USER('2026-08-19T07:59:58.000Z'),
  ].join('\n');
  const r = parseTail(text, NOW);
  assert.equal(r.timer?.running, true);
  assert.deepEqual(r.completedTurn, {
    startedAt: Date.parse('2026-08-19T07:59:25.000Z'),
    completedAt: Date.parse('2026-08-19T07:59:30.000Z'),
  });
});

test('旧 idle 状态早于本轮 user，不误判为取消', () => {
  const text = [USER('2026-08-19T07:59:57.000Z')].join('\n');
  const oldIdleAt = Date.parse('2026-08-19T07:59:55.000Z');
  const r = parseTail(text, NOW, oldIdleAt);
  assert.equal(r.timer?.running, true);
  assert.equal(r.timer?.seconds, 3);
});

test('取消时间一经记录，后续 idle 状态刷新不能延长耗时', () => {
  const startedAt = Date.parse('2026-08-19T07:59:50.000Z');
  const stoppedAt = Date.parse('2026-08-19T07:59:54.250Z');
  const refreshedIdleAt = Date.parse('2026-08-19T07:59:59.000Z');
  const result = resolveInterruptedAt(startedAt, refreshedIdleAt, { startedAt, stoppedAt }, NOW);
  assert.equal(result, stoppedAt);
});

test('超过僵尸上限仍保留本轮开始时间，供取消快照恢复', () => {
  const startedAt = Date.parse('2026-08-19T07:40:00.000Z');
  const text = [USER('2026-08-19T07:40:00.000Z')].join('\n');
  const r = parseTail(text, NOW);
  assert.equal(r.timer, null);
  assert.equal(r.turnStartedAt, startedAt);
});

test('synthetic 消息不干扰冻结判定；僵尸请求（>10min 无回复）收起 ⏱', () => {
  const OLD = '2026-08-19T07:00:00.000Z';
  const text = [
    USER('2026-08-19T07:55:00.000Z'),
    ASSIST('2026-08-19T07:55:05.000Z', { input_tokens: 1, output_tokens: 2 }),
    USER('2026-08-19T08:00:00.000Z'), // 这条之后只有 synthetic
    line('assistant', '2026-08-19T08:00:01.000Z', { message: { model: '<synthetic>', usage: {} } }),
  ].join('\n');
  // now = 08:01：执行中 1 分钟 → 正常跳动
  const t1 = parseTail(text, Date.parse('2026-08-19T08:01:00.000Z'));
  assert.equal(t1.timer?.running, true);
  assert.equal(Math.round(t1.timer?.seconds ?? -1), 60);
  // now = 08:11：超过 10 分钟 → 僵尸态收起
  const t2 = parseTail(text, Date.parse('2026-08-19T08:11:00.000Z'));
  assert.equal(t2.timer, null);
  void OLD;
});

test('本地命令不启动新一轮计时，保留上一轮已冻结耗时', () => {
  const promptId = 'local-model-command';
  const text = [
    USER('2026-08-19T07:59:25.000Z'),
    ASSIST('2026-08-19T07:59:29.000Z', { input_tokens: 1, output_tokens: 2 }),
    line('user', '2026-08-19T07:59:57.999Z', {
      promptId,
      isMeta: true,
      message: { role: 'user', content: '<local-command-caveat>本地命令提示</local-command-caveat>' },
    }),
    line('user', '2026-08-19T07:59:58.000Z', {
      promptId,
      message: { role: 'user', content: '<command-name>/model</command-name><command-args></command-args>' },
    }),
    line('user', '2026-08-19T07:59:58.000Z', {
      promptId,
      message: { role: 'user', content: '<local-command-stdout>模型已切换</local-command-stdout>' },
    }),
  ].join('\n');
  const r = parseTail(text, NOW);
  assert.equal(r.timer?.running, false);
  assert.equal(r.timer?.seconds, 4);
});
