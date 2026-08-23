---
description: 安全移除 claude-line 写入的 statusLine，保留其它 Claude 配置
---

# claude-line statusline 移除

执行以下跨平台配置入口：

```bash
node "${CLAUDE_PLUGIN_ROOT}/src/adapters/claude-code/setup.ts" --plugin-root "${CLAUDE_PLUGIN_ROOT}" --remove
```

该入口只在当前 `statusLine` 指向 `claude-line` 时删除该字段，修改前备份 `settings.json`，并保留 `env`、`permissions` 等其它配置。当前 `statusLine` 属于其它工具时不作修改；重复执行不会制造新备份。

执行成功后告诉用户：现在可以运行 `claude plugin uninstall claude-line@claude-line` 和 `claude plugin marketplace remove claude-line`。卸载插件后再执行本命令将找不到命令入口，因此必须先移除 statusline。
