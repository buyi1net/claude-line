// 配置：默认值内置，~/.claude/claude-line/config.json 可覆盖。

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type RelayQueryProtocol = 'sub2api' | 'new-api' | 'generic-balance';

/**
 * 中转站查询必须由用户显式绑定到准确主机；未配置的中转站只识别品牌，不猜接口。
 * baseUrl 与推理地址不同源时，必须另填 apiKey/accessToken，禁止跨域复用推理 Key。
 */
export interface ProviderQueryConfig {
  id: string;
  displayName?: string;
  matchHosts: string[];
  protocol: RelayQueryProtocol;
  baseUrl?: string;
  path?: string;
  apiKey?: string;
  accessToken?: string;
  userId?: string;
  currency?: 'CNY' | 'USD';
}

export interface ProviderCredentials {
  volcengine?: {
    accessKeyId: string;
    secretAccessKey: string;
  };
  zhipuTeam?: {
    organizationId: string;
    projectId: string;
  };
}

export interface Config {
  /** 额度缓存 TTL（毫秒） */
  quotaTtlMs: number;
  /** 余额缓存 TTL（毫秒） */
  balanceTtlMs: number;
  /** 余额数据超龄多久后放弃显示（keep-last-good 上限） */
  balanceKeepMs: number;
  /** 第三方中转查询的显式协议绑定；默认空，不探测未知端点。 */
  providerQueries: ProviderQueryConfig[];
  /** 与推理 Key 不同的控制面查询凭据。 */
  providerCredentials: ProviderCredentials;
}

const DEFAULTS: Config = {
  quotaTtlMs: 60_000,
  balanceTtlMs: 60_000,
  balanceKeepMs: 600_000,
  providerQueries: [],
  providerCredentials: {},
};

export function loadConfig(): Config {
  try {
    const claudeConfigDir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
    const raw = JSON.parse(readFileSync(join(claudeConfigDir, 'claude-line', 'config.json'), 'utf8'));
    return {
      ...DEFAULTS,
      ...raw,
      providerQueries: Array.isArray(raw?.providerQueries) ? raw.providerQueries : DEFAULTS.providerQueries,
      providerCredentials:
        raw?.providerCredentials && typeof raw.providerCredentials === 'object'
          ? raw.providerCredentials
          : DEFAULTS.providerCredentials,
    };
  } catch {
    return { ...DEFAULTS };
  }
}
