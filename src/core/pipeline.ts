// Claude Code 两行/三行渲染管线（当前设计基准见 design/README.md 与 design/preview.ts）。
// 纯函数：StatusData → 行数组。收起逻辑与设计决策一一对应：
// 非 git 收 git 段、思考关收 🧠 段、余额失败收分母、API 计费收行 3。

import type { StatusData, QuotaWindow } from '../shared/types.ts';
import { displayProviderName } from '../shared/provider-display.ts';
import { fmtTokens, fmtClock, fmtCountdown, fmtMoney, fmtPercent } from './format.ts';
import { C, fg, ctxTone, quotaTone, cacheTone, timerTone, balanceTone, toneColor } from './theme.ts';

/** 渲染一个额度窗口：图标 + 读数（分档色，安全档绿色——全档有色 2026-08-19 定稿）+ 重置倒计时 */
function renderWindow(icon: string, w: QuotaWindow, now: number): string {
  const tone = quotaTone(w.remainingPercent);
  // 安全档绿（健康）、中段黄、危险红；图标不跟色只负责识别
  const readingColor = tone === 'dim' ? C.green : toneColor(tone);
  let s = `${fg(C.dim, icon)} ${fg(readingColor, `${w.label} ${fmtPercent(w.remainingPercent)}`)}`;
  if (w.resetMs != null && w.resetMs > now) {
    s += ` ${fg(C.dim2, `·${fmtCountdown(w.resetMs - now)}`)}`;
  }
  return s;
}

/** 行 1：路径 · git · ⏱ */
function renderLine1(d: StatusData, now: number): string {
  let s = fg(C.base, d.cwd);
  if (d.git) {
    const g = d.git;
    let git = fg(C.blue, `⎇ ${g.branch}`);
    if (g.changed > 0) git += ` ${fg(C.green, `+${g.changed}`)}`;
    if (g.untracked > 0) git += ` ${fg(C.red, `~${g.untracked}`)}`;
    if (g.ahead > 0) git += ` ${fg(C.yellow, `↑${g.ahead}`)}`;
    if (g.behind > 0) git += ` ${fg(C.yellow, `↓${g.behind}`)}`;
    s += ` ${fg(C.base, '·')} ${git}`;
  }
  if (d.timer) {
    const tone = timerTone(d.timer.seconds);
    s += ` ${fg(C.base, '·')} ${fg(toneColor(tone), `⏱ ${fmtClock(d.timer.seconds)}`)}`;
  }
  return s;
}

/** 行 2：模型 · 思考 · token · 缓存 · ctx 百分比 · 金额（emoji 后必须留空格，进度条已取消——终端实测观感差，2026-08-19 决策） */
function renderLine2(d: StatusData): string {
  const parts: string[] = [fg(C.blue, d.model)];

  if (d.thinking.enabled) {
    // 思考图标 🧠（用户 2026-08-19 最终指定；emoji 彩色字形，终端会渲染粉红脑，接受）
    let think = '🧠 ';
    if (d.thinking.level) think += fg(C.yellow, d.thinking.level);
    parts.push(think);
  }

  if (d.tokens) {
    parts.push(fg(C.dim2, `↑${fmtTokens(d.tokens.input)} ↓${fmtTokens(d.tokens.output)}`));
  }

  // 缓存命中率：无数据按决策显示 C 0%（正常色，首轮不制造恐慌）；有数据且 <50% 才转红
  // 与 token 段用 · 分隔（用户终端实测后拍板回退：emoji 边距叠加 · 的视觉稳定性更好）
  const hit = d.cacheHitRate;
  const hitColor = hit != null && cacheTone(hit) === 'hot' ? C.red : C.base;
  parts.push(fg(hitColor, `⚡ C${fmtPercent(hit ?? 0)}`));

  if (d.ctx) {
    const tone = ctxTone(d.ctx.usedPercent);
    const used = d.tokens ? d.tokens.input + d.tokens.output : Math.round((d.ctx.usedPercent / 100) * d.ctx.sizeTokens);
    // 🧩 图标 + 分档着色，全档有色：安全绿（健康）→ 70%黄 → 85%红；读数与明细同色（2026-08-19 定稿）
    const color = tone === 'dim' ? C.green : toneColor(tone);
    parts.push(`${fg(color, '🧩')} ${fg(color, `ctx ${fmtPercent(d.ctx.usedPercent)}`)} ${fg(color, `· ${fmtTokens(used)}/${fmtTokens(d.ctx.sizeTokens)}`)}`);
  }

  const symbol = (currency: 'CNY' | 'USD') => (currency === 'CNY' ? '¥' : '$');
  const sessionCost = d.money.sessionCost
    ? fg(C.green, `${symbol(d.money.sessionCost.currency)}${fmtMoney(d.money.sessionCost.amount)}`)
    : null;
  const balance = d.money.balance
    ? fg(
        balanceTone(d.money.balance.amount) === 'hot' ? C.red : C.green,
        `${symbol(d.money.balance.currency)}${fmtMoney(d.money.balance.amount)}`,
      )
    : null;
  if (sessionCost && balance) {
    parts.push(`💰 ${sessionCost}/${balance}`);
  } else if (sessionCost) {
    parts.push(`💰 ${sessionCost}`);
  } else if (balance) {
    parts.push(`💰 --/${balance}`);
  }

  return parts.join(` ${fg(C.base, '·')} `);
}

function quotaWindows(quota: StatusData['quota']): QuotaWindow[] {
  if (!quota) return [];
  if (Array.isArray(quota.windows)) return quota.windows;
  // 兼容 0.1.17 在本地留下的旧缓存，下一次后台刷新后自然换成 windows[]。
  const legacy = quota as any;
  return [
    legacy.window5h ? { label: '5h', ...legacy.window5h } : null,
    legacy.window7d ? { label: '7d', ...legacy.window7d } : null,
  ].filter((window): window is QuotaWindow => window != null);
}

/** 行 3：供应商 + 动态额度窗口（纯 API 计费时 quota 为 null，整行收起） */
function renderLine3(d: StatusData, now: number): string | null {
  if (!d.quota) return null;
  const windows = quotaWindows(d.quota);
  if (windows.length === 0) return null;
  const parts: string[] = [fg(C.blue, displayProviderName(d.quota.provider))];
  for (const window of windows) {
    parts.push(renderWindow(window.label === '5h' ? '⏳' : '📅', window, now));
  }
  return parts.join(` ${fg(C.base, '·')} `);
}

/** 渲染全部行。返回 2 行（API 计费）或 3 行（订阅制），不含尾随换行 */
export function render(d: StatusData, now = Date.now()): string[] {
  const lines = [renderLine1(d, now), renderLine2(d)];
  const l3 = renderLine3(d, now);
  if (l3) lines.push(l3);
  return lines;
}
