# Codex × DSH Bridge

在 Codex 和 DeepSeek Harness（DSH）之间交接同一个项目的聊天，让两边可以接着对方的上下文继续工作。

- **Codex → DSH**：在 Codex 当前聊天发送「切到 DSH」或「切换到 DSH」，桥接会读取文字历史并打开配对的 DSH 会话。
- **DSH → Codex**：在 DSH 输入框旁点「切回 Codex」，桥接会打开配对的 Codex 聊天；下一条正常消息自动带上 DSH 的文字历史。
- 每个项目自动绑定一对会话；之后只补传对方缺的新消息，不重复导入，也不回传桥接自己导入的消息。

桥接只传 **用户和助手的文字**。工具调用与输出、模型推理、附件和原会话内部状态留在原会话。它不做 Git 同步，也不自动合并代码。

## 目录

- [组成与工作原理](#组成与工作原理)
- [环境与安装](#环境与安装)
- [日常切换](#日常切换)
- [数据与隐私](#数据与隐私)
- [命令行排障](#命令行排障)
- [常见问题](#常见问题)
- [开发与验证](#开发与验证)
- [已知限制](#已知限制)

## 组成与工作原理

这个目录包含三个部分：

| 路径                | 角色                                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------------- |
| `cmd/`、`internal/` | Go 编写的 `codex-dsh-bridge` CLI：读写本机 SQLite 账本、读取 Codex 历史、记录配对与待接收消息。                |
| `plugin/codex/`     | Codex 插件：`UserPromptSubmit` hook 和两个 skill；hook 负责识别切换指令，并在下一条消息中注入来自 DSH 的历史。 |
| `plugin/dsh/`       | DSH 插件：轮询账本、写入 DSH 会话历史、提供输入框旁的「切回 Codex」按钮和会话导航。                            |

简化流程：

```text
Codex 当前聊天 ──「切到 DSH」──▶ Codex hook ──▶ Go CLI ──▶ 本机 SQLite 账本
                                                               │
                                                    DSH 插件轮询、写入文字历史
                                                               ▼
                                                         DSH 配对会话

DSH 当前会话 ──「切回 Codex」──▶ Go CLI 暂存 DSH 文字 ──▶ 打开配对的 Codex 聊天
                                                          │
                                      下一条 Codex 消息的 UserPromptSubmit hook
                                        读取待收历史并作为上下文注入
```

- **项目**按解析后的真实目录路径匹配（解析符号链接；Windows 下忽略大小写）。同一个项目目录只有一对 Codex / DSH 会话。
- **首次从 Codex 切换**：自动选取当前 Codex 会话，并生成一个 `session-bridge-<哈希>` 的 DSH 会话 ID；DSH 插件会创建并打开这个会话。
- **首次从 DSH 切换**：找同目录下最近使用的 Codex 聊天，然后配对。之后两端都必须从已配对的会话发起切换。
- 账本按源消息 ID 去重并记录回执。DSH 侧导入的消息使用 `codex-dsh-bridge-` 前缀的消息 ID，导出时会跳过，避免回声。
- DSH 侧需要写入历史时，只在目标会话**未被 DSH 运行进程加载**时通过 DSH 的持久化接口写入；如果目标会话仍活着，会先保留待收消息并等待。

## 环境与安装

### 环境要求

- macOS 或 Windows 桌面端；需要已经安装 **DSH Desktop** 和 **Codex**（包含 CLI 与插件 hooks）。
- 本仓库不提交构建产物。从源码构建需要 **Go 1.24+**；macOS 打包脚本还需要 Python 3。
- 运行测试需要 Node.js 20+。DSH 插件本身是没有 npm 依赖的 ESM，DSH 自带运行时即可加载。
- 安装过程中需要允许 Codex 审核并信任桥接插件的 hook；修改 hook 后可能需要重新审核。

> 当前仓库已在 Windows 验证过 Codex 会话读取、插件发现和 DSH 存储回读，并检查过 macOS 包格式；实际 macOS 桌面端的完整往返仍待实测。更细的历史验收记录见 [CODEX_HANDOFF.md](CODEX_HANDOFF.md)。
>
> DSH 集成测试已验证 **DSH 0.3.0-rc.4** 的存储与回放链路（改用 `dsh-session` 的 `deriveEventMessage` 读取消息）。这只覆盖测试脚本中的临时账本与临时会话，不等同于 macOS 桌面端完整界面的往返验收。

### macOS 安装

在仓库的 `codex-dsh-bridge` 目录执行：

```bash
python3 scripts/package-macos.py
```

它会交叉构建并生成两个安装包：

- `dist/codex-dsh-bridge-macos-arm64.tar.gz`（Apple Silicon）
- `dist/codex-dsh-bridge-macos-amd64.tar.gz`（Intel）

选择一个与当前终端架构一致的包，解压后双击 `Install.command`；或者在该解压目录执行 `sh ./install.sh`。如果从双击启动的终端找不到 `codex` 命令，请在能够运行 Codex CLI 的终端里执行。

安装器会：

1. 把桥接程序安装到 `~/.local/share/codex-dsh-bridge/bin/codex-dsh-bridge`；
2. 把插件文件复制到 `~/.local/share/codex-dsh-bridge/plugins/`，并在 `~/.local/bin/codex-dsh-bridge` 放置启动器；
3. 通过 `codex plugin marketplace add` / `codex plugin add` 安装 Codex 插件；
4. 打印给 DSH 的本地插件路径（形如 `file:~/.local/share/codex-dsh-bridge/plugins/dsh`）。

然后：

1. 把安装器打印的 `file:…/dsh` 路径粘贴到 **DSH → 插件 → 添加插件**，或在插件页选择该目录，安装并启用「Codex DSH 交接」。
2. 重启 DSH。
3. 打开 Codex，按提示审核并信任 **Codex × DSH Bridge** 的 hook；更新后再次出现审核提示时再确认一次。

### Windows 安装

以下命令在仓库的 `codex-dsh-bridge` 目录运行（PowerShell 中把反斜杠换成正斜杠也可）：

```powershell
go build -o bin\codex-dsh-bridge.exe .\cmd\codex-dsh-bridge
```

1. **让命令行找到桥接程序**：把 `<仓库路径>\codex-dsh-bridge\bin` 加入当前用户的 `Path`，然后重新打开终端和两个客户端。Codex hook 使用的是 `codex-dsh-bridge.exe hook`，因此必须在 `PATH` 中。
2. **安装 Codex 插件**：在 Codex 桌面端点「添加项目」，选择仓库内的 `codex-dsh-bridge` 目录（其中的 `.agents/plugins/marketplace.json` 提供本插件的本地来源）。打开「插件」，选择来源 **Codex × DSH Bridge**，进入 `codex-dsh-bridge` 后点「安装」。
3. **安装 DSH 插件**：在 DSH 的 **插件 → 添加插件** 中选 `<仓库路径>\codex-dsh-bridge\plugin\dsh`；界面要安装来源时填 `file:<仓库路径>\codex-dsh-bridge\plugin\dsh`。
4. **重启两个客户端**，并在 Codex 里审核、信任桥接插件的 hook。

macOS 的安装器已经处理了以上步骤。Windows 的 `bin` 目录和 macOS 的 `dist` 目录都被 `.gitignore` 排除，不要依赖仓库里是否有预编译文件。

### 更新与卸载

- 更新：拉取代码 → 重新构建（macOS 重新打包并运行 `Install.command`，Windows 重新 `go build`）→ 重启两个客户端。若 Codex 提示，重新审核 hook。
- 升级后旧的历史与配对继续保存在 `~/.codex-dsh-bridge/ledger.sqlite`（Windows 在 `%USERPROFILE%\.codex-dsh-bridge\ledger.sqlite`）。
- 卸载：分别在 Codex 与 DSH 的插件管理里移除对应插件；macOS 还可删除 `~/.local/share/codex-dsh-bridge` 和 `~/.local/bin/codex-dsh-bridge`，Windows 从 `Path` 移除 `bin` 目录。账本目录默认保留，按需手动删除（删除后配对与未接收消息都会丢失）。

## 日常切换

前提是两个客户端打开的是**同一个项目目录**（按真实绝对路径判断）。

### Codex → DSH

1. 在 Codex 当前聊天发送「切到 DSH」或「切换到 DSH」（可以带空格，大小写不敏感；仅这两个短语，不包括额外文字）。
2. 已信任的 hook 会拦下这条指令，不调用模型。Go 桥接读取当前 Codex 聊天的文字历史，写入账本，并打开 DSH。
3. DSH 插件发现目标会话后，把新增的历史按原角色和顺序写入，并在界面中打开该会话。第一次会创建一个新的 DSH 会话；如果目标 DSH 会话已经有标题，会保留原标题，否则使用 Codex 聊天标题。
4. 接着在 DSH 里继续工作即可。之后再从同一个 Codex 会话切换，只传新增的消息。

### DSH → Codex

1. 在 DSH 当前会话的输入框右侧点 **切回 Codex**。
2. 插件确认当前 DSH 会话属于哪个项目，并通过配对找到 Codex 聊天（没有配对时找同目录下最近使用的 Codex 聊天），把 DSH 中尚未导出的文字历史写入账本，然后打开对应的 Codex 聊天。
3. Codex 里**下一条正常消息**会触发 `UserPromptSubmit` hook；hook 把待收的 DSH 历史作为上下文注入，然后记录回执。
4. 注意：这些历史会进入模型上下文，但**不会逐条显示在 Codex 的聊天时间线里**。

### 配对与重新绑定

第一次切换会自动建立配对。之后同一项目只能使用这对会话：

- 如果项目已经绑定另一个 Codex 聊天，从已配对的聊天切换，或显式改绑。
- 查看当前配对：

  ```bash
  codex-dsh-bridge status --project .
  ```

- 明确改绑：

  ```bash
  codex-dsh-bridge pair --project . --codex '<Codex 会话 ID>' --dsh '<DSH 会话 ID>'
  ```

DSH 的切换入口只允许在正常的本地桌面会话中使用。Codex 的「切到 DSH」是 hook 拦截的短语；在 Codex 输入框无法发送时，可以手动执行下面的命令（`CODEX_THREAD_ID` 通常提供当前 Codex 会话 ID）：

```bash
codex-dsh-bridge switch-dsh --project .
```

仓库内还提供了一个 Windows 快捷脚本 `scripts/switch-to-dsh.cmd`：它默认把 `codex-dsh-bridge` 目录本身当作项目，适合在桥接仓库里试用；其他项目请直接在对应目录运行 `switch-dsh --project <项目目录>` 或复制后改路径。

## 数据与隐私

- 默认账本目录为 `~/.codex-dsh-bridge/`，数据库是其中的 `ledger.sqlite`。设置环境变量 `CODEX_DSH_BRIDGE_HOME` 可以换到别的目录（两端必须使用同一个值）。
- 账本保存项目路径、两端会话 ID、待接收/已接收的消息文字、回执和待执行的切换请求。会话标题也会随切换请求短暂保存在账本中，消费后清除。
- 所有数据只在本机；桥接不启动网络服务，不访问远程业务服务。它不使用和传输附件、工具内部数据或模型推理。
- DSH 插件通过环境变量 `CODEX_DSH_BRIDGE_COMMAND`（或插件配置 `bridgeCommand`）定位 Go 程序；没有设置时在 macOS 上优先用 `~/.local/bin/codex-dsh-bridge`，其他情况用 `PATH` 里的 `codex-dsh-bridge`。
- 如果不想留下文字历史，退出前可以在两个客户端停用插件并删除账本目录；删除账本会同时丢失配对，需要重新切换来建立。

## 命令行排障

安装器把可执行文件（macOS 为 `~/.local/bin/codex-dsh-bridge`，Windows 在 `bin` 目录）加入可用路径后，可以用这些命令检查状态：

| 命令                                                                                      | 用途                                                               |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `codex-dsh-bridge status --project .`                                                     | 输出当前项目的 Codex / DSH 配对。                                  |
| `codex-dsh-bridge pair --project . --codex '<ID>' --dsh '<ID>'`                           | 显式建立或更改配对。                                               |
| `codex-dsh-bridge switch-dsh --project . [--session '<Codex ID>']`                        | 从 Codex 发起切换到 DSH。没有 `--session` 时读 `CODEX_THREAD_ID`。 |
| `codex-dsh-bridge open-codex --project . --session '<DSH ID>'`                            | 从已配对的 DSH 会话打开 Codex 聊天。                               |
| `codex-dsh-bridge pending --project . --client codex --session '<Codex ID>'`              | 查看 Codex 当前待接收的 DSH 文字消息。                             |
| `codex-dsh-bridge ack --project . --client codex --session '<Codex ID>' --id '<投递 ID>'` | 确认已读取某条待收消息；省略 `--id` 时从标准输入读取 JSON 数组。   |
| `codex-dsh-bridge inbox --client dsh`                                                     | 查看 DSH 侧还有哪些项目的待收消息。                                |

这些命令是诊断和手工恢复用的；日常切换不需要手动执行。其余子命令供插件和测试脚本使用，`hook` 由 Codex 的 `UserPromptSubmit` hook 调用。

## 常见问题

- **Codex 插件页看不到来源。** 确认 Codex 打开的是仓库的 `codex-dsh-bridge` 目录（不是上层 monorepo 根目录），该目录里有 `.agents/plugins/marketplace.json`；然后重启 Codex 并重新打开「插件」。
- **切到 DSH 没有反应。** 检查三件事：两端的插件都已启用；Codex hook 已审核；`codex-dsh-bridge` 在 PATH 里且能执行。Windows 特别要确认用户 `Path` 包含 `bin` 目录并已重启客户端。macOS 可检查 `~/.local/bin/codex-dsh-bridge`。
- **DSH 能打开会话但暂时看不到新增消息。** 目标会话被 DSH 运行进程加载时，插件会保留待收消息、等待会话关闭。等当前工作结束后退出并重新打开 DSH，插件会再补齐；待收状态不会丢失。
- **提示项目已经配对。** 每个项目只保存一对会话；从已配对的会话切换。确实需要改绑时使用上面的 `pair` 命令。
- **在 Codex 发消息后没有带上 DSH 历史。** 先确认上一条切换已经触发，并检查 hook 是否被信任；`pending` 能看到待收消息时，说明还在等 Codex 的下一条正常消息触发 hook。
- **DSH 找不到桥接程序。** 设置 `CODEX_DSH_BRIDGE_COMMAND` 为可执行文件的绝对路径，然后重启 DSH。

## 开发与验证

### 源码结构

| 路径                    | 说明                                                             |
| ----------------------- | ---------------------------------------------------------------- |
| `cmd/codex-dsh-bridge/` | CLI 命令解析、hook、切换/配对动作。                              |
| `internal/ledger/`      | SQLite 账本和迁移（`001.sql`–`004.sql`）、消息入队、回执与导航。 |
| `internal/codex/`       | 读取 Codex 会话和历史，定位最新聊天。                            |
| `plugin/codex/`         | Codex 插件 manifest、hook 与 skills。                            |
| `plugin/dsh/`           | DSH Host 插件、Client 按钮、历史导入/导出与路由。                |
| `scripts/`              | macOS 打包安装脚本、Codex 历史探查及 DSH 集成测试。              |
| `docs/`                 | 设计与调研；`CODEX_HANDOFF.md` 是开发交接记录。                  |

### 构建与测试

```bash
cd codex-dsh-bridge

go test ./...
go vet ./...
go build ./...

node scripts/test-dsh-switch-ui.mjs
node scripts/test-dsh-handoff.mjs '<DSH 的 @deepseek-ai 包目录>' './bin/codex-dsh-bridge'
node scripts/probe-codex-history.mjs  # 需要 codex 命令，会使用临时 CODEX_HOME
```

- DSH 集成测试的第一个参数是包含 `cordis`、`dsh-session`、`dsh-session-persistence-jsonl`、`dsh-session-title` 等包的目录。在 macOS 的 DSH Desktop 中通常是：

  ```text
  /Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai
  ```

  第二个参数是 `go build` 产出的桥接二进制；测试会使用临时 SQLite 和临时 DSH 会话。

- macOS 的 DSH 包位于 `app.asar` 内，普通 Node 读不到这个目录；在 DSH 会话中可用 `ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" scripts/test-dsh-handoff.mjs …` 运行（其中 `DSH_NODE_EXECUTABLE` 和 `DSH_INSTALL_DIR` 是 DSH 会话提供的环境变量）。
- `node scripts/probe-codex-history.mjs` 使用独立的临时 `CODEX_HOME` 探测 Codex app-server 接口，不需要调用模型。
- macOS 重新打包：`python3 scripts/package-macos.py`。
- Windows 构建：`go build -o bin\codex-dsh-bridge.exe .\cmd\codex-dsh-bridge`。

`CODEX_HANDOFF.md`、`docs/plan.md` 和 `docs/research.md` 记录了开发期的设计、调研依据和历史接口结论，可能与当前实现有出入；如遇冲突，以 README 和源码为准。

## 已知限制

- 只传用户和助手的文字消息；附件、工具调用和输出、推理内容不传。
- 不自动同步、不后台守护；靠两个客户端里的插件轮询和 hook 驱动。
- DSH 的目标会话正在使用中时，要等它关闭后才能写入待收历史。
- DSH → Codex 的导入历史只进入模型上下文，不在 Codex 时间线逐条显示。
- 每个项目仅一对会话；不做 Git 分支/HEAD 检查、自动合并或冲突处理。
- Windows 与 macOS 的完整桌面往返验证程度不同，详见上文「环境要求」和 `CODEX_HANDOFF.md`。

## 许可证

本插件采用 [MIT 许可证](../LICENSE)。
