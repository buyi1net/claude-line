// 当前过渡数据模型：同时包含共享用量字段和 Claude renderer 字段，P1 将按跨宿主规划拆分。
// 字段可空性对应设计稿的「收起」语义（见 design/README.md 决策记录）。

export interface GitInfo {
  branch: string;
  /** 已跟踪文件改动数（修改+暂存，对应 +N 段） */
  changed: number;
  /** 未跟踪文件数（对应 ~N 段） */
  untracked: number;
  ahead: number;
  behind: number;
}

export interface TimerInfo {
  /** 执行中=已耗时（每秒跳动）；冻结=上轮最终耗时 */
  seconds: number;
  /** 模型是否正在执行 */
  running: boolean;
}

export interface MoneyAmount {
  amount: number;
  currency: 'CNY' | 'USD';
}

export interface MoneyInfo {
  /** Claude Code 原生上报的当前会话累计费用；缺失时不本地估算。 */
  sessionCost: MoneyAmount | null;
  /** 供应商接口返回的账户余额；订阅制无余额概念、或查询失败时为 null。 */
  balance: MoneyAmount | null;
}

export interface QuotaWindow {
  /** 窗口短标签，如 5h、1d、7d、30d */
  label: string;
  /** 剩余百分比 0-100（供应商口径统一换算为剩余） */
  remainingPercent: number;
  /** 窗口重置时间戳（毫秒），null=未知（不显示倒计时） */
  resetMs: number | null;
}

export interface QuotaInfo {
  /** 稳定的供应商内部标识，如 zhipu；core 统一转换为界面品牌名 */
  provider: string;
  /** 供应商实际返回的额度窗口，按短周期到长周期排列 */
  windows: QuotaWindow[];
}

export interface StatusData {
  cwd: string;
  git: GitInfo | null;
  timer: TimerInfo | null;
  model: string;
  thinking: { enabled: boolean; level?: string };
  /** ↑输入 ↓输出 token（无数据时为 null，整段收起） */
  tokens: { input: number; output: number } | null;
  /** 缓存命中率 0-100；无数据按设计决策显示 C 0% 而非收起 */
  cacheHitRate: number | null;
  /** ctx 条（used 为已用口径） */
  ctx: { usedPercent: number; sizeTokens: number } | null;
  money: MoneyInfo;
  /** 订阅制额度（行 3）；API 计费为 null（整行收起） */
  quota: QuotaInfo | null;
}
