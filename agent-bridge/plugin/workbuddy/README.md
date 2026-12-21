# WorkBuddy 插件：切换口令

从 Codex 或 DSH 往 WorkBuddy 传消息时，无需安装这个插件。要在 WorkBuddy 里发起切换，请单独发送以下口令。

- `切到 DSH` / `切换到 DSH`：写入配对的 DSH 会话并打开 DSH。
- `切回 Codex` / `切到 Codex` / `切换到 Codex`：写入配对的 Codex 会话并打开 Codex。

## 安装

在 WorkBuddy 的插件管理里选择本目录，确认目录内有 `.codebuddy-plugin/`。

手动安装 0.3.0 时，按下面的步骤复制文件，然后重启 WorkBuddy。

1. 把插件复制到 `~/.workbuddy/plugins/marketplaces/codex-dsh-bridge-local/plugin/`，并写入 `marketplaces/codex-dsh-bridge-local/.codebuddy-plugin/marketplace.json`（`plugins[].name` 为 `codex-dsh-bridge-workbuddy`，`source` 为 `./plugin`）。
2. 复制到 `~/.workbuddy/plugins/cache/codex-dsh-bridge-local/codex-dsh-bridge-workbuddy/0.3.0/`。
3. 在 `~/.workbuddy/settings.json` 的 `enabledPlugins` 中加入 `"codex-dsh-bridge-workbuddy@codex-dsh-bridge-local": true`。

## 口令没有生效

如果 WorkBuddy 当前版本没有暴露本地插件安装入口或未加载第三方 hook，可以改用桌面应用 **AgentBridge** 的 WorkBuddy 会话列表切换，或直接运行：

```bash
codex-dsh-bridge switch-dsh --client workbuddy --project <项目目录> --session <WorkBuddy 会话 ID>
codex-dsh-bridge switch-codex --client workbuddy --project <项目目录> --session <WorkBuddy 会话 ID>
```

不同版本对第三方 `UserPromptSubmit` hook 的支持可能不同。桌面应用和命令行都不依赖这个 hook。
