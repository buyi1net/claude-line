# claude-line 发布仓库入口

本仓库是 Claude Code 插件 `claude-line` 的公开发布快照，包含可运行 TypeScript 源码、测试、安装说明和 marketplace 清单，不包含 Pi 或其它宿主实现。

处理源码前先读 [README.md](./README.md)，再运行：

```bash
npm test
claude plugin validate .
```

供应商识别、余额、套餐解析和缓存位于 `src/shared/`；Claude Code stdin、配置、transcript、setup/remove、SessionStart 自检和刷新入口位于 `src/adapters/claude-code/`；插件 Hook 清单位于 `hooks/`；ANSI 布局位于 `src/core/`。共享查询规则不得混入宿主颜色或布局，Claude 适配器不得向未知域名发送凭据。

发布版本必须同时更新 `.claude-plugin/plugin.json`、`package.json` 和 `CHANGELOG.md`；marketplace 不重复声明版本，继续以 plugin manifest 为准。测试缓存 `.test-cache/`、用户配置、API Key 和运行日志不得提交。
