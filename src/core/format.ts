// 纯格式化函数：只做数字→字符串，不碰 IO、不出 ANSI 颜色。

/** token 缩写：999 / 15.5k / 200k / 1.5M。四舍五入到十分位，整数不带小数（移植自旧 statusline.sh 的 fmt_tokens） */
export function fmtTokens(n: number): string {
  if (n < 1000) return String(n);
  const [div, unit] = n >= 1_000_000 ? [1_000_000, 'M'] : [1000, 'k'];
  const tenths = Math.round((n * 10) / div);
  const whole = Math.floor(tenths / 10);
  const frac = tenths % 10;
  return frac === 0 ? `${whole}${unit}` : `${whole}.${frac}${unit}`;
}

/** ⏱ 表盘格式（设计决策 F2）：<1h → MM:SS；≥1h → HH:MM:SS。秒数向上取整避免 00:00 立即出现 */
export function fmtClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  if (s < 3600) return `${mm}:${ss}`;
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${mm}:${ss}`;
}

/** 窗口重置倒计时：5d03h / 2h18m / 42m / 18s。单位间补零到两位，不足下一级不显示 */
export function fmtCountdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h${String(m % 60).padStart(2, '0')}m`;
  return `${Math.floor(h / 24)}d${String(h % 24).padStart(2, '0')}h`;
}

/** 金额：统一两位小数。币种符号由调用方拼 */
export function fmtMoney(amount: number): string {
  return amount.toFixed(2);
}

/** 百分比：四舍五入取整 */
export function fmtPercent(p: number): string {
  return `${Math.round(p)}%`;
}

const EIGHTHS = ['▏', '▎', '▍', '▌', '▋', '▊', '▉'];

/**
 * 进度条字符序列（█ 填充 + ░ 轨道，条宽默认 10）。
 * 尾块用八分块字符过渡（0-100% 线性映射），10 格整块的分辨率只有 10%，
 * 半块能让条形与百分比数字对得上（设计稿黄档示例 ██▌ 24% 即此形态）。
 * 着色由渲染层负责，这里只出字符。
 */
export function fmtBar(percent: number, width = 10): string {
  const p = Math.min(100, Math.max(0, percent));
  const exact = (p / 100) * width;
  let full = Math.floor(exact);
  const frac = exact - full;
  const idx = Math.round(frac * 8); // 0..8
  let partial = '';
  if (idx === 8) {
    full += 1;
  } else if (idx > 0) {
    partial = EIGHTHS[idx - 1];
  }
  return '█'.repeat(full) + partial + '░'.repeat(Math.max(0, width - full - partial.length));
}
