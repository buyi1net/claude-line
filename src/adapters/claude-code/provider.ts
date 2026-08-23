// Claude Code 侧的数据源检测：第三方切换工具最终会改写 settings.json，
// 因此比较接入地址与凭据指纹即可发现供应商或账号变化。

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { loadConfig, type ProviderQueryConfig } from '../../shared/config.ts';
import { findProviderById, findProviderByUrl, type ProviderGroup } from '../../shared/provider-catalog.ts';
import {
  detectProviderKind,
  findProviderQueryConfig,
  type ProviderKind,
} from '../../shared/provider-usage.ts';

export type ClaudeProviderKind = ProviderKind;

export interface ClaudeProviderIdentity {
  key: string;
  kind: ClaudeProviderKind;
  catalogId: string;
  displayName: string | null;
  group: ProviderGroup | null;
  baseUrl: string;
  apiKey: string;
  oauthToken: string;
  query: ProviderQueryConfig | null;
}

function normalizeBaseUrl(baseUrl: string): string {
  const raw = baseUrl.trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    const path = url.pathname.replace(/\/+$/, '');
    return `${url.protocol.toLowerCase()}//${url.host.toLowerCase()}${path}`;
  } catch {
    return raw.toLowerCase().replace(/\/+$/, '');
  }
}

/** key 只保存不可逆指纹，不把凭据原文写入缓存。 */
export function buildClaudeProviderIdentity(
  baseUrl: string,
  apiKey: string,
  query: ProviderQueryConfig | null = null,
  oauthToken = '',
): ClaudeProviderIdentity {
  const normalizedUrl = normalizeBaseUrl(baseUrl);
  const catalog = normalizedUrl ? findProviderByUrl(normalizedUrl) : findProviderById('anthropic');
  const kind = catalog?.queryKind ?? detectProviderKind(normalizedUrl);
  const credentialFingerprint = createHash('sha256')
    .update(`${apiKey}\0${oauthToken}`)
    .digest('hex')
    .slice(0, 16);
  const queryFingerprint = createHash('sha256').update(JSON.stringify(query ?? null)).digest('hex').slice(0, 12);
  const catalogId = catalog?.id ?? 'unknown';
  return {
    key: `${catalogId}:${normalizedUrl}:${credentialFingerprint}:${queryFingerprint}`,
    kind,
    catalogId,
    displayName: query?.displayName ?? catalog?.displayName ?? null,
    group: catalog?.group ?? (query ? 'relay' : null),
    baseUrl: normalizedUrl,
    apiKey,
    oauthToken,
    query,
  };
}

function readClaudeOAuthToken(settingsPath: string): string {
  const configDir = process.env.CLAUDE_CONFIG_DIR || dirname(settingsPath);
  try {
    const credentials = JSON.parse(readFileSync(join(configDir, '.credentials.json'), 'utf8'));
    const entry = credentials?.claudeAiOauth ?? credentials?.['claude.ai_oauth'];
    return typeof entry?.accessToken === 'string' ? entry.accessToken : '';
  } catch {
    return '';
  }
}

export function readClaudeProviderIdentity(): ClaudeProviderIdentity {
  const settingsPath =
    process.env.CLAUDE_LINE_SETTINGS_PATH ?? join(homedir(), '.claude', 'settings.json');
  try {
    const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
    const env = settings?.env ?? {};
    const baseUrl = String(env.ANTHROPIC_BASE_URL ?? '');
    const query = findProviderQueryConfig(baseUrl, loadConfig().providerQueries);
    return buildClaudeProviderIdentity(
      baseUrl,
      String(env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_API_KEY || ''),
      query,
      readClaudeOAuthToken(settingsPath),
    );
  } catch {
    return buildClaudeProviderIdentity('', '');
  }
}
