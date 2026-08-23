# Changelog

本项目遵循语义化版本。公开版本从 `0.0.1` 开始，与开发主仓库的历史内部版本分开计数。

## 0.0.2 - 2026-08-24

- 新增跨平台 `SessionStart` 自检：插件仍处于启用状态时，自动补回缺失或仍指向旧版缓存的 `statusLine`。
- 自检保持静默和幂等，只修改 `claude-line` 自己的状态栏配置，不覆盖用户或其它工具的 `statusLine`。
- 明确第三方供应商切换工具若同时删除 `enabledPlugins`，必须由切换工具保留插件启用项；插件未被加载时无法自行恢复。

## 0.0.1 - 2026-08-19

- 首次公开发布 Claude Code 多行 statusline。
- 显示路径、Git、模型、思考、Token、缓存、上下文、Claude 会话累计费用和最近一轮模型执行时间。
- 支持 API 余额、Coding Plan 套餐窗口与二者并存的混合布局。
- 收录 cc-switch 固定版本的 77 个 Claude 预设，并归并为 65 个实际品牌，明确区分官方服务与第三方中转/聚合。
- 支持 Anthropic OAuth、Zhipu 国内/国际站、Zhipu Team、Kimi、MiniMax、Volcengine、DeepSeek、StepFun、SiliconFlow、OpenRouter、Novita、ZenMux 和 ApiKey/Sub2API；中转站可显式配置 Sub2API、New API 或通用余额协议。
- 供应商或账号切换后立即隔离旧缓存，并在后台刷新。
- 一轮对话结束或取消时刷新用量；无事件时按最近一次成功时间滚动 60 秒刷新。
- 提供 Windows/Linux 共用的 setup/remove 入口，写入或移除 `statusLine` 时保留其它 Claude 配置并先备份。
