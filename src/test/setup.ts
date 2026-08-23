import { resolve } from 'node:path';

// 测试不得读写正在运行的 ~/.claude/claude-line/cache/。
process.env.CLAUDE_LINE_CACHE_DIR ??= resolve(process.cwd(), '.test-cache');
