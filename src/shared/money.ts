// Claude Code 金额段直接使用 stdin 的 cost.total_cost_usd。
// 该值是 Claude 上报的会话累计美元费用，不代表供应商账户的实际扣款。

import type { MoneyAmount } from './types.ts';

export function resolveClaudeSessionCost(totalCostUsd: unknown): MoneyAmount | null {
  if (typeof totalCostUsd !== 'number' || !Number.isFinite(totalCostUsd) || totalCostUsd < 0) return null;
  return { amount: totalCostUsd, currency: 'USD' };
}

/** 模型显示名归一化：去上下文后缀（glm-5.3[1m] → GLM-5.3） */
export function normalizeModelName(name: string): string {
  const stripped = name.replace(/\[\d+[km]\]$/i, '').trim();
  return stripped.replace(/^glm\b/i, 'GLM');
}
