// transcript 尾读：只取文件尾 64KB，解析出 ⏱（上轮模型执行时间）与最近一轮 usage。
// 已验证的事实（2026-08-19，本机 transcript 实测）：
// - user/assistant 行均带 ISO 毫秒 timestamp
// - type=user 且含 toolUseResult 的是工具结果，不是真人消息，须排除
// - 本地命令以同一 promptId 写入 command-name/local-command-stdout，不会调用模型，须整组排除
// - stop_reason=tool_use 只是中间工具轮，只有最终 assistant 才能冻结秒表
// - 用户中断不写结束行；Claude Code sessions 注册表会以 status=idle 和 statusUpdatedAt 标记中断时刻
// - 同一轮 assistant 的 usage 行会重复出现且为该轮累计值，取最后一条即本轮最终用量
// - 子代理记录带 isSidechain=true，须排除

import type { TimerInfo } from '../../shared/types.ts';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { open, readdir, readFile } from 'node:fs/promises';
import { readCache, writeCache } from '../../shared/cache.ts';

export interface TurnUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface TailInfo {
  timer: TimerInfo | null;
  /** 最近一轮最终 usage；无 assistant 行（如会话刚开）为 null */
  turnUsage: TurnUsage | null;
  /** 适配器内部用于恢复已冻结的取消耗时 */
  turnStartedAt?: number;
  /** 最近一轮正常结束或取消的稳定事件；用于每轮只刷新一次供应商用量。 */
  completedTurn?: { startedAt: number; completedAt: number };
}

interface Line {
  ts: number;
  kind: 'user' | 'assistant';
  promptId?: string;
  terminal?: boolean;
  usage?: TurnUsage;
}

interface TimerSnapshots {
  [sessionId: string]: { startedAt: number; stoppedAt: number };
}

type TimerSnapshot = TimerSnapshots[string];

function parseUsage(u: any): TurnUsage | undefined {
  if (!u || typeof u !== 'object') return undefined;
  return {
    inputTokens: Number(u.input_tokens ?? 0),
    outputTokens: Number(u.output_tokens ?? 0),
    cacheReadTokens: Number(u.cache_read_input_tokens ?? 0),
    cacheWriteTokens: Number(u.cache_creation_input_tokens ?? 0),
  };
}

function isTerminalAssistant(message: any): boolean {
  const stopReason = message?.stop_reason;
  if (typeof stopReason === 'string') return stopReason !== 'tool_use';
  const content = Array.isArray(message?.content) ? message.content : [];
  const hasToolUse = content.some((block: any) => block?.type === 'tool_use' || block?.type === 'server_tool_use');
  return !hasToolUse && content.some((block: any) => block?.type === 'text');
}

export function parseTail(text: string, now = Date.now(), idleAt?: number): TailInfo {
  const lines: Line[] = [];
  const localCommandPromptIds = new Set<string>();
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    let j: any;
    try {
      j = JSON.parse(raw);
    } catch {
      continue; // 截断的行直接跳过（尾读必然遇到半行）
    }
    if (j.isSidechain) continue;
    const ts = j.timestamp ? Date.parse(j.timestamp) : NaN;
    if (!Number.isFinite(ts)) continue;
    const content = typeof j.message?.content === 'string' ? j.message.content.trimStart() : '';
    const promptId = typeof j.promptId === 'string' ? j.promptId : undefined;
    const isLocalCommandOutput = content.startsWith('<local-command-stdout>');
    if (isLocalCommandOutput && promptId) localCommandPromptIds.add(promptId);
    if (j.type === 'user' && !j.toolUseResult && !j.isMeta && !isLocalCommandOutput) {
      lines.push({ ts, kind: 'user', promptId });
    } else if (j.type === 'assistant' && j.message) {
      // <synthetic> 是系统合成消息（模型切换标记等），不代表真实模型回复，不计入冻结判定
      if (j.message.model === '<synthetic>') continue;
      lines.push({ ts, kind: 'assistant', terminal: isTerminalAssistant(j.message), usage: parseUsage(j.message.usage) });
    }
  }

  let lastUser: Line | undefined;
  let lastAssistant: Line | undefined;
  let lastTerminalAssistant: Line | undefined;
  let completedTurn: TailInfo['completedTurn'];
  for (const l of lines) {
    if (l.promptId && localCommandPromptIds.has(l.promptId)) continue;
    if (l.kind === 'user') lastUser = l;
    else {
      lastAssistant = l;
      if (l.terminal) {
        lastTerminalAssistant = l;
        if (lastUser && l.ts >= lastUser.ts) {
          completedTurn = { startedAt: lastUser.ts, completedAt: l.ts };
        }
      }
    }
  }

  if (!lastUser) {
    // 没有真人消息：⏱ 收起，但保留 usage（如有）
    return { timer: null, turnUsage: lastAssistant?.usage ?? null };
  }

  if (!lastTerminalAssistant || lastUser.ts > lastTerminalAssistant.ts) {
    if (typeof idleAt === 'number' && Number.isFinite(idleAt) && idleAt >= lastUser.ts) {
      const stoppedAt = Math.min(idleAt, now);
      return {
        timer: { seconds: Math.max(0, (stoppedAt - lastUser.ts) / 1000), running: false },
        turnUsage: lastAssistant?.usage ?? null,
        turnStartedAt: lastUser.ts,
        completedTurn: { startedAt: lastUser.ts, completedAt: stoppedAt },
      };
    }
    // 模型执行中，秒表跳动；但超过 10 分钟视为僵尸请求（模型切换后无响应等），收起 ⏱ 不再假装在计时
    if (now - lastUser.ts > 10 * 60 * 1000) {
      return { timer: null, turnUsage: lastAssistant?.usage ?? null, turnStartedAt: lastUser.ts, completedTurn };
    }
    return {
      timer: { seconds: Math.max(0, (now - lastUser.ts) / 1000), running: true },
      turnUsage: lastAssistant?.usage ?? null,
      turnStartedAt: lastUser.ts,
      completedTurn,
    };
  }

  // 执行完成：冻结为上轮最终耗时
  return {
    timer: { seconds: Math.max(0, (lastTerminalAssistant.ts - lastUser.ts) / 1000), running: false },
    turnUsage: lastAssistant.usage ?? null,
    turnStartedAt: lastUser.ts,
    completedTurn,
  };
}

async function readSessionIdleAt(sessionId: string | undefined): Promise<number | undefined> {
  if (!sessionId) return undefined;
  try {
    const configDir = process.env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), '.claude');
    const sessionsDir = join(configDir, 'sessions');
    const names = (await readdir(sessionsDir)).filter((name) => /^\d+\.json$/.test(name));
    const states = await Promise.all(
      names.map(async (name) => {
        try {
          return JSON.parse(await readFile(join(sessionsDir, name), 'utf8'));
        } catch {
          return null;
        }
      }),
    );
    const latest = states
      .filter((state) => state?.sessionId === sessionId && Number.isFinite(state.updatedAt))
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    return latest?.status === 'idle' && Number.isFinite(latest.statusUpdatedAt) ? latest.statusUpdatedAt : undefined;
  } catch {
    return undefined;
  }
}

export function resolveInterruptedAt(
  startedAt: number,
  currentIdleAt: number | undefined,
  saved: TimerSnapshot | undefined,
  now: number,
): number | undefined {
  if (saved?.startedAt === startedAt && Number.isFinite(saved.stoppedAt)) return saved.stoppedAt;
  if (typeof currentIdleAt !== 'number' || !Number.isFinite(currentIdleAt) || currentIdleAt < startedAt) {
    return undefined;
  }
  return Math.min(currentIdleAt, now);
}

function rememberInterruptedAt(
  sessionId: string,
  startedAt: number,
  currentIdleAt: number | undefined,
  now: number,
): number | undefined {
  const cached = readCache<TimerSnapshots>('timer-state.json')?.value;
  const snapshots = cached && typeof cached === 'object' && !Array.isArray(cached) ? cached : {};
  const saved = snapshots[sessionId];
  const stoppedAt = resolveInterruptedAt(startedAt, currentIdleAt, saved, now);
  if (stoppedAt === undefined) return undefined;
  if (saved?.startedAt !== startedAt || saved.stoppedAt !== stoppedAt) {
    writeCache('timer-state.json', { ...snapshots, [sessionId]: { startedAt, stoppedAt } }, now);
  }
  return stoppedAt;
}

/** 读 transcript 文件尾 64KB 并解析。文件不存在/不可读返回空结果 */
export async function readTail(
  transcriptPath: string | undefined,
  now = Date.now(),
  sessionId?: string,
): Promise<TailInfo> {
  if (!transcriptPath) return { timer: null, turnUsage: null };
  try {
    const idleAtPromise = readSessionIdleAt(sessionId);
    const handle = await open(transcriptPath, 'r');
    try {
      const size = (await handle.stat()).size;
      const len = Math.min(size, 65536);
      const buf = Buffer.alloc(len);
      await handle.read(buf, 0, len, size - len);
      const text = buf.toString('utf8');
      const parsed = parseTail(text, now);
      const idleAt = await idleAtPromise;
      if (!sessionId || typeof parsed.turnStartedAt !== 'number' || parsed.timer?.running === false) return parsed;
      const stoppedAt = rememberInterruptedAt(sessionId, parsed.turnStartedAt, idleAt, now);
      return stoppedAt === undefined ? parsed : parseTail(text, now, stoppedAt);
    } finally {
      await handle.close();
    }
  } catch {
    return { timer: null, turnUsage: null };
  }
}
