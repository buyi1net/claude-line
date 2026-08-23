// 插件 SessionStart 自检：插件已启用时静默补回缺失的 claude-line statusLine。

import { resolve } from 'node:path';
import { ensureClaudeStatusLine } from './setup.ts';

function argumentValue(name: string): string | null {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] ?? null : null;
}

try {
  const pluginRoot = argumentValue('--plugin-root');
  if (!pluginRoot) throw new Error('missing plugin root');
  ensureClaudeStatusLine({ pluginRoot: resolve(pluginRoot) });
} catch {
  process.stderr.write('claude-line statusLine self-check failed; run /claude-line:setup to repair it.\n');
  process.exitCode = 1;
}
