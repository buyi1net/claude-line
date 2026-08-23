---
description: 安装或修复 claude-line statusline（写 settings.json 的 statusLine 指向本插件）
---

# claude-line statusline 安装

执行以下跨平台配置入口：

```bash
node "${CLAUDE_PLUGIN_ROOT}/src/adapters/claude-code/setup.ts" --plugin-root "${CLAUDE_PLUGIN_ROOT}"
```

该入口会：

1. 验证 `${CLAUDE_PLUGIN_ROOT}` 的 manifest 和 statusline 入口；
2. 读取 `CLAUDE_CONFIG_DIR/settings.json`，未设置时使用 `~/.claude/settings.json`；
3. 保留 JSON 其它字段，只写 `statusLine`；覆盖前备份到同一配置根的 `backups/`；
4. 重复执行相同配置时保持幂等，不制造重复备份。

`0.0.2` 起，插件启用时还会在 SessionStart 静默执行安全自检：只在 `statusLine` 缺失或仍指向旧版 `claude-line` 时恢复；用户或其它工具的状态栏保持不变。若供应商切换工具同时删除 `enabledPlugins`，插件不会被加载，自检也无法运行，必须先让切换工具保留 `claude-line@claude-line` 的启用项。

执行成功后告诉用户：重启 Claude Code 或开新会话后生效；`refreshInterval: 1` 只负责本地计时和变化检测，不代表每秒请求供应商接口。
