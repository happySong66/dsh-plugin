# WorkBuddy 插件：切换口令

在 WorkBuddy 会话里发送下面任一条独立消息，会由 `codex-dsh-bridge` 读取当前 WorkBuddy 会话并从原生时间线提取文字消息：

- `切到 DSH` / `切换到 DSH`：写入配对的 DSH 会话并打开 DSH。
- `切回 Codex` / `切到 Codex` / `切换到 Codex`：写入配对的 Codex 会话并打开 Codex。

安装方式一：在 WorkBuddy 里通过插件管理安装本目录（或把 `.codebuddy-plugin/` 所在目录加入本地插件/市场）。

安装方式二（本地文件安装，安装后需重启 WorkBuddy 才会加载）：

1. 把插件复制到 `~/.workbuddy/plugins/marketplaces/codex-dsh-bridge-local/plugin/`，并写入 `marketplaces/codex-dsh-bridge-local/.codebuddy-plugin/marketplace.json`（`plugins[].name` 为 `codex-dsh-bridge-workbuddy`，`source` 为 `./plugin`）。
2. 复制到 `~/.workbuddy/plugins/cache/codex-dsh-bridge-local/codex-dsh-bridge-workbuddy/0.3.0/`。
3. 在 `~/.workbuddy/settings.json` 的 `enabledPlugins` 中加入 `"codex-dsh-bridge-workbuddy@codex-dsh-bridge-local": true`。

如果 WorkBuddy 当前版本没有暴露本地插件安装入口或未加载第三方 hook，可以改用桌面应用 **AgentBridge** 的 WorkBuddy 会话列表切换，或直接运行：

```bash
codex-dsh-bridge switch-dsh --client workbuddy --project <项目目录> --session <WorkBuddy 会话 ID>
codex-dsh-bridge switch-codex --client workbuddy --project <项目目录> --session <WorkBuddy 会话 ID>
```

WorkBuddy 桌面端是否加载第三方插件的标准 `UserPromptSubmit` hook 需要在目标版本上实测；该插件只负责短语触发，不是桥接写入 WorkBuddy 历史的必要依赖。
