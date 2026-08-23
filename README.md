<p align="center">
  <img src="assets/claude-line.png" alt="claude-line statusline preview" width="1200">
</p>

# claude-line

为 Claude Code 提供轻量、低干扰的多行状态栏：把当前目录、Git、模型、单轮执行时间、Token、缓存命中、上下文、Claude 会话累计费用、账户余额和订阅额度放到终端底部。

> Lightweight Claude Code statusline with model activity, token/context usage, provider balance, and subscription quota.

## 它显示什么

- 第一行：当前目录、Git 分支与改动、最近一轮模型执行耗时；模型结束或任务取消后计时冻结。
- 第二行：模型、思考等级、输入/输出 Token、缓存命中率、上下文占用、Claude 会话累计费用与 API 余额。
- 第三行：实际计费供应商的订阅或限流窗口；纯 API 账户自动收起这一行。
- 供应商或账号变化会立即隔离旧数据，并在后台刷新后重新决定布局；仅模型变化时立即刷新同一供应商数据，不隐藏现有布局。

## 安装与管理

要求：支持插件 marketplace 的 Claude Code，Node.js `24+`。

```bash
# 安装
claude plugin marketplace add buyi1net/claude-line
claude plugin install claude-line@claude-line

# 验证
claude plugin list

# 启用
claude plugin enable claude-line@claude-line

# 禁用
claude plugin disable claude-line@claude-line

# 更新
claude plugin marketplace update claude-line
claude plugin update claude-line@claude-line

# 卸载前先在 Claude Code 中执行：/claude-line:remove
claude plugin uninstall claude-line@claude-line
claude plugin marketplace remove claude-line
```

安装后，在 Claude Code 中执行 `/claude-line:setup`，然后重启 Claude Code 或开启新会话。该命令调用插件内置的跨平台 Node 配置入口，只更新当前 Claude 配置根中 `settings.json` 的 `statusLine` 字段，写入前会备份，保留其它配置，尤其不会改动供应商切换工具维护的 `env`。它尊重 `CLAUDE_CONFIG_DIR`，可以在隔离环境中验证。

从 `0.0.2` 起，插件启用时会在 `SessionStart` 静默自检：`statusLine` 缺失或仍指向旧版 `claude-line` 缓存时自动修复，已经正确时不写文件，用户或其它工具的状态栏也不会被覆盖。如果第三方供应商切换工具连 `enabledPlugins` 一起删除，Claude Code 不会加载本插件，自检也没有运行机会；这种情况必须让切换工具保留 `claude-line@claude-line` 的启用项，再开启新会话触发自检。

卸载前必须先在 Claude Code 中执行 `/claude-line:remove`。该命令只删除由 `claude-line` 写入的 `statusLine`，先备份并保留其它配置；当前状态栏属于其它工具时不会修改。随后再执行代码块中的两条卸载命令，避免配置继续指向已卸载插件的缓存目录。

## 供应商目录与查询能力

内置目录完整收录 cc-switch 固定参考版本的 77 个 Claude 原始预设（官方 29 / 中转 48），并归并为 65 个实际品牌（官方 20 / 中转 45）。国内站、国际站、套餐或鉴权差异只作为品牌变体；只有存在可靠接口并取得正确凭据时才查询余额，绝不会把预设数量写成供应商数量或余额接口数量。

官方服务（20 个品牌）：Anthropic（Claude）、Kimi（API / Coding Plan）、Volcengine（Agent Plan / Coding Plan）、BytePlus、Doubao、Gemini、DeepSeek、Zhipu（国内站 / 国际站）、Baidu Qianfan（Coding Plan / Token Plan）、Bailian（API / Coding）、StepFun（国内站 / 国际站）、KAT-Coder、LongCat、MiniMax（国内站 / 国际站）、BaiLing、GitHub Copilot、Codex、xAI（Grok）、Xiaomi MiMo（API / 中国区 Token Plan）、AWS Bedrock（AK/SK / API Key）。

第三方中转/聚合（45 个品牌）：PackyCode、ZetaAPI、APINebula、AICodeMirror、PatewayAI、FennoAI、RunAPI、Shengsuanyun、AIGoCode、Qiniu、AICoding、SubRouter、ApiKey、ClaudeAPI、Code0、TeamoRouter、PPIO、ClaudeCN、SiliconFlow（国内站 / 国际站）、A6API、AtlasCloud、Compshare（API / Coding Plan）、CCSub、SSSAiCode、Micu、RightCode、ETok、Cubence、CrazyRouter、DMXAPI、SudoCode（.chat / .us）、XycAi、Amux、OpenCode Go、ModelScope、AiHubMix、CherryIN、RelaxyCode、E-FlowCode、OpenRouter、TheRouter、Novita、NVIDIA、PIPELLM、JieKou AI。

### Claude 中可执行的查询

| 供应商/协议 | 余额 | 订阅/限流窗口 | 凭据条件 |
|---|---:|---:|---|
| Anthropic 官方 | 超额使用余额（若启用） | OAuth 5h、7d 等窗口 | Claude 自身 OAuth 凭据 |
| Zhipu（国内/国际站） | 国内站 API 余额 | 5h、7d Coding Plan | 当前推理 Key |
| Zhipu Team | — | 5h、7d | 另配组织 ID、项目 ID |
| Kimi For Coding | — | 5h、7d | 当前推理 Key |
| MiniMax 国内/国际 | — | 5h、7d | 当前推理 Key |
| Volcengine Agent/Coding Plan | — | 5h、7d、30d | 另配控制面 AK/SK |
| DeepSeek | CNY/USD | — | 当前推理 Key |
| StepFun | CNY | — | 当前推理 Key |
| SiliconFlow 国内/国际 | CNY/USD | — | 当前推理 Key |
| OpenRouter | USD | — | 当前推理 Key |
| Novita | USD | — | 当前推理 Key |
| ZenMux | — | 5h、7d | 必须提供真实用量 URL 与查询 Key |
| ApiKey / Sub2API | CNY/USD | 按接口返回；可与余额并存 | 当前推理 Key |
| 自定义中转 | 视协议而定 | 视协议而定 | 显式绑定 Sub2API、New API 或通用余额协议 |

第三行显示实际计费供应商，不根据模型名称猜测。例如通过 OpenRouter 调用 GLM，显示的是 `OpenRouter`。中转站也不预设套餐类型：接口返回余额就是 API，返回窗口就是订阅，两者都有就是混合模式。

## 刷新机制

`refreshInterval: 1` 让 Claude Code 每秒重新渲染本地状态，用于模型执行计时和配置变化检测；它不会每秒请求供应商接口。

- 一轮对话正常结束或被用户取消：立即触发一次后台刷新，同一轮只触发一次。
- 供应商或账号发生变化：立即触发一次后台刷新，旧供应商数据当场停用；仅模型变化时刷新同一供应商数据，并继续显示已有有效缓存。
- 没有事件触发时，API 余额和订阅额度都默认每 60 秒刷新一次；模型连续工作数小时也不会停止定期刷新。
- 任意一次刷新成功后，从成功时间重新等待 60 秒；网络失败不改写最近成功时间，并按短暂退避重试。同一供应商最近一次有效余额最多保留 10 分钟。

所有 HTTP 都在旁路进程中完成，不阻塞 statusline 渲染。

## Claude 会话累计费用

金额段斜杠前显示 Claude Code 通过 statusline stdin 提供的 `cost.total_cost_usd`。这是当前 Claude 会话的累计美元费用，不是最近一轮费用，也不保证等于第三方供应商账户的实际扣款。插件直接展示该值，不维护模型定价表、不按 Token 重算，也不做汇率换算。

斜杠后显示供应商接口返回的账户余额，并保留接口原币种，例如 `$0.20/¥39.80` 表示 Claude 上报的会话累计费用为 0.20 美元，供应商余额为 39.80 元。Claude 未提供累计费用但余额可用时显示 `--/¥39.80`；两项都不可用时收起金额段。

同一配置文件还可声明 `providerQueries`（Sub2API、New API、通用 `/user/balance`）和 `providerCredentials`（Volcengine AK/SK、Zhipu Team 组织/项目）。示例文件使用 `replace-me` 占位符；不要把填入真实凭据的配置提交或同步到公开仓库。跨域查询只有在另填查询 Key 时才会执行，插件不会把当前推理 Key 自动发到其它域名。

## 隐私与安全

- 读取当前 Claude 配置中的供应商地址与推理 Key；使用 Claude 官方订阅时读取 Claude 自身 `.credentials.json`，不会读取 CC Switch 或其它 Agent 的私有数据库。
- 只有用户显式填写时才读取 `providerQueries` / `providerCredentials` 中的额外查询凭据。
- API Key 只在进程内用于已识别供应商的固定查询端点；未知或伪装域名不会被探测。
- 缓存只保存不可逆的账号指纹，不保存 API Key 原文。
- transcript 只在本机读取尾部，用于最近一轮 Token 和执行时间；不会上传会话内容，也不会默认保存 statusline 原始 stdin。
- 本地缓存位于 `~/.claude/claude-line/cache/`，可随时删除并自动重建。

## 本地验证

```bash
npm test
claude plugin validate .
```

首发版已在以下环境完成同一发布包的测试、marketplace 安装/卸载和 setup 验证：

- Windows，Node.js `24.19.0`，Claude Code `2.1.234`；
- Ubuntu `26.04` x86_64，Linux `7.0.0-28-generic`，Node.js `24.19.0`，Claude Code `2.1.233`。

插件直接运行 TypeScript 源码，不需要安装 npm 依赖或编译。

## License

[MIT](LICENSE)
