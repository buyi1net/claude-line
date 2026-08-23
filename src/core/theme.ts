// 轻着色语言（design/README.md 已确认决策）：路径等主体无色，
// 语义色只用于定位与警示。颜色值取自设计稿。

export const C = {
  base: '#c8c8c8', // 行主字色
  sub: '#9a9a9a',
  dim: '#8a8a8a', // 金额/倒计时/⏱
  dim2: '#6a6a6a', // token 块（V1 压暗层）
  blue: '#7aa2f7', // 分支/模型/供应商标识
  green: '#9ece6a', // git 新增/余额、ctx、额度健康
  red: '#f7768e', // git 修改/危险
  yellow: '#e0af68', // 思考力度/注意
  track: '#3a3a3a', // 进度条轨道
} as const;

/** truecolor 前景色包裹 */
export function fg(hex: string, text: string): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `\x1b[38;2;${r};${g};${b}m${text}\x1b[0m`;
}

export type Tone = 'base' | 'dim' | 'mid' | 'hot';

const TONE_COLOR: Record<Tone, string> = {
  base: C.base,
  dim: C.dim,
  mid: C.yellow,
  hot: C.red,
};

export function toneColor(tone: Tone): string {
  return TONE_COLOR[tone];
}

/** ctx 分档：≥85 红 / ≥70 黄 / 安全；renderer 将安全档显示为绿色。 */
export function ctxTone(usedPercent: number): Tone {
  if (usedPercent >= 85) return 'hot';
  if (usedPercent >= 70) return 'mid';
  return 'dim';
}

/** 额度分档（剩余口径）：≤10 红 / ≤30 黄 / 安全；renderer 将安全档显示为绿色。 */
export function quotaTone(remainingPercent: number): Tone {
  if (remainingPercent <= 10) return 'hot';
  if (remainingPercent <= 30) return 'mid';
  return 'dim';
}

/** 缓存命中率：恶化（<50%）转红，常态正常亮度不加色（S3 决策）。阈值可配 */
export function cacheTone(hitRate: number): Tone {
  return hitRate < 50 ? 'hot' : 'base';
}

/** ⏱ 慢请求：>60s 转黄（设计决策） */
export function timerTone(seconds: number): Tone {
  return seconds > 60 ? 'mid' : 'dim';
}

/** 余额：低于阈值（默认 5，按币种可配）分母转红 */
export function balanceTone(balance: number, threshold = 5): Tone {
  return balance <= threshold ? 'hot' : 'dim';
}
