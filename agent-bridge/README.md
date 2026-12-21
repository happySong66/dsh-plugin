# AgentBridge

在 Codex、DSH 或 WorkBuddy 里切换客户端，接着同一项目的对话往下做。桥接只传用户和助手的文字。文件仍在原工作区，正在运行的命令、附件和工具调用不会转过去。

## 日常切换

先确认两边打开的是同一个项目目录。即使是同一仓库，两个独立的工作副本也会分开配对。

| 从哪里切换           | 怎么操作                                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Codex                | 单独发送 `切到 DSH` 或 `切到 WorkBuddy`。加上任务说明后，Codex 会按普通消息处理。                                 |
| DSH                  | 在本地桌面会话的输入框旁打开「切换」，选择 Codex 或 WorkBuddy。                                                   |
| WorkBuddy            | 装好[口令插件](plugin/workbuddy/README.md)后，单独发送 `切到 DSH` 或 `切回 Codex`。                               |
| AgentBridge 桌面应用 | 左侧选 Codex 或 WorkBuddy，点会话核对右侧的文字记录，再从右上角「切换」选择目标。Codex 额度用完时也可以这样操作。 |

**切回 Codex 后，再发一条正常消息。** 例如「接着刚才的测试结果排查」。Codex 的 hook 会在这时把待收的对话交给模型。聊天窗口里不会逐条补出旧消息。

切到 DSH 或 WorkBuddy 时，桥接会把文字写进目标会话。如果 DSH 还在使用该会话，先等任务结束，再完全退出并重开 DSH。WorkBuddy 会话忙时，请等它结束后再切一次。

### 配对与重新绑定

首次从 Codex 切到 DSH 时，桥接会为这条聊天分配独立的 DSH 会话。从 DSH 首次切回 Codex 时，先检查同目录下最近使用的 Codex 聊天是否是你要接着用的那条。

每个项目保存一组当前配对。在桌面应用里改选另一条 Codex 聊天会更新配对。需要指定已有会话时，在项目目录查看并修改绑定，下面的 ID 要换成实际值。

```bash
codex-dsh-bridge status --project .
codex-dsh-bridge pair --project . --codex '<Codex ID>' --dsh '<DSH ID>' --workbuddy '<WorkBuddy ID>'
```

## 环境与安装

安装要用的客户端。Codex 侧需要 CLI 和插件 hook，DSH 侧需要桌面端。使用 WorkBuddy 前先登录。源码构建需要 Go 1.26 或更高版本。下面的构建命令都在 `agent-bridge` 目录执行。

### macOS 安装

已有压缩包可以直接解压。从源码打包时运行 `python3 scripts/package-macos.py`，在 `dist/` 里选对应的包。Apple Silicon 用 `arm64`，Intel 用 `amd64`。

1. 双击解压目录中的 `Install.command`。如果提示找不到 `codex`，在能运行 Codex CLI 的终端进入解压目录，执行 `sh ./install.sh`。
2. 安装脚本会安装命令行程序和 Codex 插件。复制终端打印的 `file:…/dsh` 路径，在 DSH 的「插件 → 添加插件」里安装并启用，然后重启 DSH。
3. 在 Codex 中查看并信任 AgentBridge 的 hook。要从 WorkBuddy 发口令，再安装脚本打印的 WorkBuddy 插件目录。

### macOS 桌面应用

需要图形界面时，装好下文的 Wails CLI 和 Node.js，运行 `wails3 task darwin:package:dmg`。打开 `bin/AgentBridge.dmg`，把应用拖入「应用程序」。只需要生成 `.app` 时运行 `wails3 task darwin:package`。

### Windows 安装

双击 `bin\AgentBridge-Setup.exe` 安装桌面应用和命令行程序。默认安装目录是 `%LOCALAPPDATA%\Programs\AgentBridge`。从源码生成安装包需要 Wails CLI 和 Node.js。

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1
```

只需要命令行程序时，运行 `go build -o bin\codex-dsh-bridge.exe .\cmd\codex-dsh-bridge`，把生成的 `bin` 目录加入用户的 `Path`。

Windows 上，Codex hook 优先使用 `CODEX_DSH_BRIDGE_COMMAND` 指定的程序，其次检查默认安装目录，最后从 `Path` 查找。更新插件后重启 Codex，按提示重新审核 hook。

接下来配置客户端插件。

1. 在 Codex 添加项目时选择仓库中的 `agent-bridge` 目录。打开「插件」，从 AgentBridge 来源安装 `agent-bridge`。
2. 在 DSH 的「插件 → 添加插件」中选择 `agent-bridge\plugin\dsh`。
3. 重启两个客户端，在 Codex 中审核并信任 hook。

### 更新与卸载

更新时重新构建并安装，重启客户端。Codex 可能要求重新审核 hook。

卸载时，在各客户端移除插件。Windows 在「设置 → 应用」中卸载 AgentBridge。macOS 可移除应用、`~/.local/share/codex-dsh-bridge` 和 `~/.local/bin/codex-dsh-bridge`。

## 数据与隐私

默认账本 `~/.codex-dsh-bridge/ledger.sqlite` 保存项目路径、会话 ID、消息正文、回执和切换请求。各客户端要使用同一个 `CODEX_DSH_BRIDGE_HOME`。删除账本会丢失配对和待收消息，已经写入客户端的聊天仍会保留。

桥接在本机运行。交接前请检查文字中是否含有密钥或其他不适合发给目标模型的内容。

WorkBuddy 的聊天文件在 `~/.workbuddy/projects/<slug>/<sessionId>.jsonl`。桥接首次修改已有文件前会在同目录保存 `.bridge-backup`，并在 `workbuddy.db` 登记会话和所需的项目空间。自定义配置目录时，`WORKBUDDY_CONFIG_DIR` 要指向 WorkBuddy 实际使用的位置。

## 常见问题

- **Codex 看不到插件来源**。检查打开的项目根目录里有没有 `.agents/plugins/marketplace.json`，然后重启 Codex。
- **口令变成了普通聊天**。检查口令是否单独发送、插件是否启用，以及 Codex 是否已信任 hook。
- **DSH 找不到程序**。将插件配置 `bridgeCommand` 或环境变量 `CODEX_DSH_BRIDGE_COMMAND` 设为可执行文件的绝对路径，再重启 DSH。macOS 默认启动器在 `~/.local/bin/codex-dsh-bridge`。
- **切换后没看到新内容**。先用下表的 `status` 核对会话，再用 `inbox` 或 `pending` 查看待收记录。不要为了重试而清空账本。
- **DSH 提示 `stored session … is corrupt: system/message requires a protected first surface head`**。旧版桥接导入的会话缺少受保护的系统消息头。先运行 `node scripts/repair-dsh-session-head.mjs` 查看待修复会话，再加 `--apply` 写入（会保存 `.before-repair` 备份），然后重启 DSH。新导入的会话已经自动带上占位系统头。

## 命令行排障

在项目目录运行。方括号表示可选参数。

| 命令                                                                                      | 用途                                                                 |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `codex-dsh-bridge status --project .`                                                     | 输出当前项目的 Codex / DSH / WorkBuddy 配对。                        |
| `codex-dsh-bridge pair --project . --codex '<ID>' --dsh '<ID>'`                           | 显式建立或更改配对。                                                 |
| `codex-dsh-bridge switch-dsh --project . [--session '<Codex ID>']`                        | 从 Codex 发起切换到 DSH。没有 `--session` 时读 `CODEX_THREAD_ID`。   |
| `codex-dsh-bridge switch-workbuddy --project . [--client codex] [--session '<ID>']`       | 从 Codex 发起切换到 WorkBuddy，直接写入并打开 WorkBuddy 会话。       |
| `codex-dsh-bridge switch-dsh --client workbuddy --project . --session '<WB ID>'`          | 从 WorkBuddy 会话切换到 DSH。                                        |
| `codex-dsh-bridge switch-codex --client workbuddy --project . --session '<WB ID>'`        | 从 WorkBuddy 会话切换到 Codex。                                      |
| `codex-dsh-bridge list-workbuddy-chats`                                                   | 列出本机最近的 WorkBuddy 会话（含项目、标题、更新时间）。            |
| `codex-dsh-bridge stage --project . --client dsh --session '<DSH ID>' --to workbuddy`     | 把 DSH 消息入队到 WorkBuddy（供 DSH 插件使用，标准输入为消息数组）。 |
| `codex-dsh-bridge list-chats`                                                             | 列出最近的 Codex 会话（含项目、标题、更新时间）。                    |
| `codex-dsh-bridge switch-active --index '<序号>'`                                         | 切换最近列表里的第 N 个 Codex 会话；`0` 或省略为最近一个。           |
| `codex-dsh-bridge active-chat`                                                            | 只读显示最近会选中的 Codex 会话与项目。                              |
| `codex-dsh-bridge open-codex --project . --session '<DSH ID>'`                            | 从已配对的 DSH 会话打开 Codex 聊天。                                 |
| `codex-dsh-bridge pending --project . --client codex --session '<Codex ID>'`              | 查看 Codex 当前待接收的文字消息。                                    |
| `codex-dsh-bridge ack --project . --client codex --session '<Codex ID>' --id '<投递 ID>'` | 确认已读取某条待收消息；省略 `--id` 时从标准输入读取 JSON 数组。     |
| `codex-dsh-bridge inbox --client dsh`                                                     | 查看 DSH 侧还有哪些项目的待收消息。                                  |

## 开发与验证

先构建前端，Go 会将生成的静态文件嵌入桌面应用。

```bash
(cd frontend && npm ci && npm run build)
go test ./...
go vet ./...
go build ./...
node scripts/test-dsh-switch-ui.mjs
```

打包桌面应用前运行 `go install github.com/wailsapp/wails/v3/cmd/wails3@v3.0.0`，确认终端能找到 `wails3`。

[维护说明](CODEX_HANDOFF.md)列出了代码入口和集成测试方法。另见[发布前检查](docs/plan.md)、[客户端存储记录](docs/research.md)和 [MIT 许可证](../LICENSE)。
