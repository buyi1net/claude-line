import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePorcelainV2 } from '../adapters/claude-code/gitinfo.ts';

const SAMPLE = `# branch.oid 0123456789abcdef
# branch.head main
# branch.upstream origin/main
# branch.ab +1 -2
1 .M N... 100644 100644 100644 abc def file1.ts
1 .M N... 100644 100644 100644 abc def src/file2.ts
u AA N... 100644 100644 100644 abc def conflicted.ts
2 R. N... 100644 100644 100644 abc def renamed.ts\0old.ts
? untracked-dir/
? notes.md`;

test('porcelain=v2 解析：分支/领先落后/改动/未跟踪', () => {
  const info = parsePorcelainV2(SAMPLE);
  assert.deepEqual(info, { branch: 'main', changed: 4, untracked: 2, ahead: 1, behind: 2 });
});

test('detached HEAD 时 branch 为 (detached)', () => {
  const info = parsePorcelainV2('# branch.head (detached)\n? x');
  assert.equal(info.branch, '(detached)');
});
