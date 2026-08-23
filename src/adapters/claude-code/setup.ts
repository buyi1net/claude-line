// 跨平台配置入口：安全写入或移除 claude-line 的 statusLine，并在修改前备份原文件。

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

interface SetupOptions {
  pluginRoot: string;
  configDir?: string;
  now?: number;
}

export interface SetupResult {
  settingsPath: string;
  backupPath: string | null;
  command: string;
  updated: boolean;
}

function commandPath(path: string): string {
  return path.replaceAll('\\', '/').replaceAll('"', '\\"');
}

function backupStamp(now: number): string {
  return new Date(now).toISOString().replace(/[:.]/g, '-');
}

function readSettings(settingsPath: string): Record<string, unknown> {
  if (!existsSync(settingsPath)) return {};
  const value = JSON.parse(readFileSync(settingsPath, 'utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Claude settings must be a JSON object: ${settingsPath}`);
  }
  return value;
}

function setupContext(options: SetupOptions): { settingsPath: string; command: string } {
  const pluginRoot = resolve(options.pluginRoot);
  const manifestPath = join(pluginRoot, '.claude-plugin', 'plugin.json');
  const entryPath = join(pluginRoot, 'src', 'adapters', 'claude-code', 'index.ts');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (manifest?.name !== 'claude-line') throw new Error(`Invalid claude-line plugin root: ${pluginRoot}`);
  if (!existsSync(entryPath)) throw new Error(`Missing statusline entry: ${entryPath}`);

  const configDir = resolve(options.configDir ?? process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'));
  return {
    settingsPath: join(configDir, 'settings.json'),
    command: `node "${commandPath(entryPath)}"`,
  };
}

function writeSettings(settingsPath: string, settings: Record<string, unknown>, now: number): string | null {
  mkdirSync(dirname(settingsPath), { recursive: true });
  let backupPath: string | null = null;
  if (existsSync(settingsPath)) {
    const backupDir = join(dirname(settingsPath), 'backups');
    mkdirSync(backupDir, { recursive: true });
    backupPath = join(backupDir, `settings.json.bak-claude-line-${backupStamp(now)}`);
    copyFileSync(settingsPath, backupPath);
  }

  const temporaryPath = join(dirname(settingsPath), `.settings.json.claude-line-${process.pid}.tmp`);
  try {
    writeFileSync(temporaryPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
    renameSync(temporaryPath, settingsPath);
  } catch (error) {
    rmSync(temporaryPath, { force: true });
    throw error;
  }
  return backupPath;
}

function isClaudeLineStatusLine(value: unknown, expectedCommand: string): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const currentCommand = (value as { command?: unknown }).command;
  if (typeof currentCommand !== 'string') return false;
  if (currentCommand === expectedCommand) return true;
  return /^node ".*\/plugins\/cache\/claude-line\/claude-line\/[^/]+\/src\/adapters\/claude-code\/index\.ts"$/.test(
    currentCommand.replaceAll('\\', '/'),
  );
}

export function configureClaudeStatusLine(options: SetupOptions): SetupResult {
  const { settingsPath, command } = setupContext(options);
  const statusLine = { type: 'command', command, refreshInterval: 1 };
  const settings = readSettings(settingsPath);
  if (JSON.stringify(settings.statusLine) === JSON.stringify(statusLine)) {
    return { settingsPath, backupPath: null, command, updated: false };
  }

  const next = { ...settings, statusLine };
  const backupPath = writeSettings(settingsPath, next, options.now ?? Date.now());
  return { settingsPath, backupPath, command, updated: true };
}

/**
 * SessionStart 自检：只补回缺失或仍指向旧版 claude-line 的 statusLine。
 * 其它工具或用户自己的 statusLine 必须原样保留。
 */
export function ensureClaudeStatusLine(options: SetupOptions): SetupResult {
  const { settingsPath, command } = setupContext(options);
  const statusLine = { type: 'command', command, refreshInterval: 1 };
  const settings = readSettings(settingsPath);

  if (JSON.stringify(settings.statusLine) === JSON.stringify(statusLine)) {
    return { settingsPath, backupPath: null, command, updated: false };
  }
  if (Object.hasOwn(settings, 'statusLine') && !isClaudeLineStatusLine(settings.statusLine, command)) {
    return { settingsPath, backupPath: null, command, updated: false };
  }

  const next = { ...settings, statusLine };
  const backupPath = writeSettings(settingsPath, next, options.now ?? Date.now());
  return { settingsPath, backupPath, command, updated: true };
}

export function removeClaudeStatusLine(options: SetupOptions): SetupResult {
  const { settingsPath, command } = setupContext(options);
  const settings = readSettings(settingsPath);
  if (!isClaudeLineStatusLine(settings.statusLine, command)) {
    return { settingsPath, backupPath: null, command, updated: false };
  }

  const next = { ...settings };
  delete next.statusLine;
  const backupPath = writeSettings(settingsPath, next, options.now ?? Date.now());
  return { settingsPath, backupPath, command, updated: true };
}

function argumentValue(name: string): string | null {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] ?? null : null;
}

function main(): void {
  const pluginRoot = argumentValue('--plugin-root');
  if (!pluginRoot) throw new Error('Usage: node setup.ts --plugin-root <claude-line-plugin-root>');
  const removing = process.argv.includes('--remove');
  const result = removing
    ? removeClaudeStatusLine({ pluginRoot })
    : configureClaudeStatusLine({ pluginRoot });
  process.stdout.write(
    removing
      ? result.updated
        ? `claude-line removed: ${result.settingsPath}${result.backupPath ? `\nbackup: ${result.backupPath}` : ''}\n`
        : `claude-line statusLine not found: ${result.settingsPath}\n`
      : result.updated
        ? `claude-line configured: ${result.settingsPath}${result.backupPath ? `\nbackup: ${result.backupPath}` : ''}\n`
        : `claude-line already configured: ${result.settingsPath}\n`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
