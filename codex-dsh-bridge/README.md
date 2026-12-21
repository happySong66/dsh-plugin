# AgentBridge — Codex × DSH × WorkBuddy 会话桥接

在 Codex、DeepSeek Harness（DSH）和 WorkBuddy 之间交接同一个项目的聊天，让三边可以接着对方的上下文继续工作。

- **Codex → DSH**：在 Codex 当前聊天发送「切到 DSH」或「切换到 DSH」，桥接会读取文字历史并打开配对的 DSH 会话。
- **DSH → Codex**：在 DSH 输入框旁点「切换 → 切到 Codex」，桥接会打开配对的 Codex 聊天；下一条正常消息自动带上 DSH 的文字历史。
- **Codex / DSH → WorkBuddy**：在 Codex 发「切到 WorkBuddy」、在 DSH 点「切换 → 切到 WorkBuddy」，或从桌面应用点「切换 → 切到 WorkBuddy」。桥接把文字历史直接写成 WorkBuddy 原生 message 行（复用 WorkBuddy 的导入会话格式），打开后是正常聊天记录，可以直接继续对话。
- **WorkBuddy → DSH / Codex**：在 WorkBuddy 发「切到 DSH」或「切回 Codex」（需安装 WorkBuddy 插件），或从桌面应用的 WorkBuddy 会话列表切换；桥接读取 WorkBuddy 本机转写并写入目标客户端。
- 每个 Codex 会话自动对应一个独立的 DSH 会话；同一个源会话对应同一个派生 WorkBuddy 会话。之后只补传双方缺的新消息，不重复导入，也不回传桥接自己导入的消息。
- **额度用完时**：桌面应用 **AgentBridge** 可以直接选一个 Codex 会话切到 DSH / WorkBuddy，或选 WorkBuddy 会话切到 DSH / Codex，不需要在原客户端发消息。

桥接只传 **用户和助手的文字**。工具调用与输出、模型推理、附件和原会话内部状态留在原会话。它不做 Git 同步，也不自动合并代码。

## 目录

- [组成与工作原理](#组成与工作原理)
- [环境与安装](#环境与安装)
- [日常切换](#日常切换)
- [桌面应用](#桌面应用)
- [数据与隐私](#数据与隐私)
- [命令行排障](#命令行排障)
- [常见问题](#常见问题)
- [开发与验证](#开发与验证)
- [已知限制](#已知限制)

## 组成与工作原理

这个目录包含命令行、三个客户端插件（WorkBuddy 插件可选）和桌面应用：

| 路径                                                   | 角色                                                                                                           |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |

| `cmd/`、`internal/`                                    | Go 编写的 `codex-dsh-bridge` CLI：读写本机 SQLite 账本、读取 Codex 历史、直接读写 WorkBuddy 会话转写、记录配对与待接收消息。 |
| `plugin/codex/`                                        | Codex 插件：`UserPromptSubmit` hook 和两个 skill；hook 负责识别切换指令，并在下一条消息中注入来自 DSH 的历史。 |
| `plugin/dsh/`                                          | DSH 插件：轮询账本、写入 DSH 会话历史、提供输入框旁的「切换」菜单按钮和会话导航。                                         |
| `plugin/workbuddy/`                                    | WorkBuddy 插件：识别「切到 DSH」「切回 Codex」口令并调用桥接（可选，不影响核心写入）。                                     |
| `main.go`、`app.go`、`internal/bridgeui/`、`frontend/` | Wails + Vue 桌面应用：浏览 Codex 与 WorkBuddy 会话、查看和搜索历史，并一键切换。                                           |

简化流程：

```text
Codex 当前聊天 ──「切到 DSH」──▶ Codex hook ──▶ Go CLI ──▶ 本机 SQLite 账本
                                                               │
                                                    DSH 插件轮询、写入文字历史
                                                               ▼
                                                         DSH 配对会话

Codex / DSH 当前会话 ──「切到 WorkBuddy」──▶ Go CLI ──▶ 写入 WorkBuddy 原生 message 行
                                                     ├─ ~/.workbuddy/projects/<slug>/<id>.jsonl
                                                     └─ ~/.workbuddy/workbuddy.db（sessions / spaces）
                                                                  │
                                                     workbuddy://chat/<派生 UUID> 打开会话

WorkBuddy 当前会话 ──「切到 DSH」──▶ Go CLI 读取 JSONL ──▶ 本机 SQLite 账本 ──▶ DSH / Codex

DSH 当前会话 ──「切换 → 切到 Codex」──▶ Go CLI 暂存 DSH 文字 ──▶ 打开配对的 Codex 聊天
                                                          │
                                      下一条 Codex 消息的 UserPromptSubmit hook
                                        读取待收历史并作为上下文注入
```

- **项目**按解析后的真实目录路径匹配（解析符号链接；Windows 下忽略大小写）。
- **每个 Codex 会话对应自己的 DSH 会话**：从 Codex 侧首次切换时生成 `session-bridge-<哈希>` 的派生会话；从 DSH 侧首次切回则配对当前 DSH 会话。同一个 Codex 会话再次切换仍回到原来的 DSH 会话；从桌面应用或 `switch-active` 选另一个 Codex 会话时，会改绑到该会话的派生 DSH 会话，不同 Codex 聊天不会混进同一个对话。
- **WorkBuddy 会话**：按项目和源会话派生一个 UUID 形状的会话 ID（`DerivedWorkBuddySession`），为它写入与 WorkBuddy「导入对话」同格式的 `session-meta`、`custom-title` 和原生 `message` 行，并在 `sessions` 表登记索引（必要时创建项目空间和 workspace）。写入的行带 `providerData.importedFrom = "codex-dsh-bridge"` 标记和 `codex-dsh-bridge-` 前缀 ID，导出回 DSH/Codex 时会跳过。
- **已有 WorkBuddy 会话**：只向 JSONL 末尾追加缺失的桥接消息，保留用户原生消息和标题，首次改写前生成 `.bridge-backup` 备份；目标会话状态为 `working` 时拒绝写入并保留待收消息。
- **首次从 DSH 切换**：找同目录下最近使用的 Codex 聊天，然后配对。
- 账本按源消息 ID 去重并记录回执。DSH 侧导入的消息使用 `codex-dsh-bridge-` 前缀的消息 ID，导出时会跳过，避免回声。
- DSH 侧需要写入历史时，只在目标会话**未被 DSH 运行进程加载**时通过 DSH 的持久化接口写入；如果目标会话仍活着，会先保留待收消息并等待。

## 环境与安装

### 让 AI 帮你安装

把下面的提示词发给能执行终端命令的 AI 编程助手（WorkBuddy、Codex 等）：

```text
请帮我在本机安装并配置当前仓库里的 AgentBridge 会话桥接：先阅读 codex-dsh-bridge/README.md 的「环境与安装」「日常切换」「常见问题」，检查我的系统（macOS 或 Windows）、DSH Desktop、Codex、WorkBuddy 和所需工具是否就绪，然后按 README 完成构建、命令行程序和插件的安装，并实际验证切换可用。需要我手动确认或重启客户端的步骤，单独列出来提醒我。
```

### 环境要求

- macOS 或 Windows 桌面端；需要已经安装 **DSH Desktop** 和 **Codex**（包含 CLI 与插件 hooks）。使用 WorkBuddy 交接还需要本机安装并登录 **WorkBuddy**。
- 桥接会用 WorkBuddy 自己的导入会话格式直接写入 `~/.workbuddy/projects/<slug>/<sessionId>.jsonl`（首次改写前生成 `.bridge-backup` 备份）并在 `~/.workbuddy/workbuddy.db` 的 `sessions` 表登记索引；不修改其他会话和表结构，遇到不认识的存储结构会拒绝写入。
- 本仓库不提交构建产物。从源码构建需要 **Go 1.26+**；macOS 打包脚本还需要 Python 3，桌面应用需要 Node 和 Wails CLI。
- 运行测试需要 Node.js 20+。DSH 插件本身是没有 npm 依赖的 ESM，DSH 自带运行时即可加载。
- 安装过程中需要允许 Codex 审核并信任桥接插件的 hook；修改 hook 后可能需要重新审核。

> 已在 Windows 验证过 Codex 会话读取、插件发现和 DSH 存储回读；在 macOS 验证过桌面应用、命令行程序和 DSH / WorkBuddy 三端切换。更细的历史验收记录见 [CODEX_HANDOFF.md](CODEX_HANDOFF.md)。
>
> DSH 集成测试覆盖 **DSH 0.3.0-rc.4** 的存储与回放链路（使用 `dsh-session` 的 `deriveEventMessage` 读取消息），测试本身只使用临时账本与临时会话。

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
4. 打印给 DSH 的本地插件路径（形如 `file:~/.local/share/codex-dsh-bridge/plugins/dsh`）以及可选的 WorkBuddy 插件路径（`plugins/workbuddy`，通过 WorkBuddy 插件管理或本地插件入口安装）。

然后：

1. 把安装器打印的 `file:…/dsh` 路径粘贴到 **DSH → 插件 → 添加插件**，或在插件页选择该目录，安装并启用「AgentBridge 交接」。
2. 重启 DSH。
3. 打开 Codex，按提示审核并信任 **AgentBridge** 的 hook；更新后再次出现审核提示时再确认一次。

### macOS 桌面应用

在 `codex-dsh-bridge` 目录运行 `wails3 task darwin:package:dmg`，会生成 `bin/AgentBridge.dmg` 安装包（`wails3 task darwin:package` 只生成 `bin/AgentBridge.app`）。打开 DMG 后把 **AgentBridge** 拖到 Applications 即可安装；需要 Go 1.26+、Node 和 Wails CLI（安装方式见「开发与验证」）。应用从 Finder 启动时也会在 `~/.local/share/codex-dsh-bridge/bin/codex` 和 `/Applications/ChatGPT.app` 自带的 `codex-cli` 中查找 Codex CLI，不依赖终端的 `PATH`。

### Windows 安装

- **安装桌面应用（推荐）。** 在 `codex-dsh-bridge` 目录运行 `powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1` 生成 `bin\AgentBridge-Setup.exe`（或使用已构建好的该文件）后双击安装。它会安装到 `%LOCALAPPDATA%\Programs\AgentBridge`，写入「设置 → 应用」的卸载项和 `CODEX_DSH_BRIDGE_COMMAND`，创建桌面/开始菜单快捷方式并注册 Win+R 快速唤起。全程不需要管理员权限。

以下命令在仓库的 `codex-dsh-bridge` 目录运行（PowerShell 中把反斜杠换成正斜杠也可）：

```powershell
go build -o bin\codex-dsh-bridge.exe .\cmd\codex-dsh-bridge
```

1. **让命令行找到桥接程序**：把 `<仓库路径>\codex-dsh-bridge\bin` 加入当前用户的 `Path`，然后重新打开终端和两个客户端。Codex hook 使用的是 `codex-dsh-bridge.exe hook`，因此必须在 `PATH` 中。
2. **安装 Codex 插件**：在 Codex 桌面端点「添加项目」，选择仓库内的 `codex-dsh-bridge` 目录（其中的 `.agents/plugins/marketplace.json` 提供本插件的本地来源）。打开「插件」，选择来源 **AgentBridge**，进入 `agent-bridge` 后点「安装」。
3. **安装 DSH 插件**：在 DSH 的 **插件 → 添加插件** 中选 `<仓库路径>\codex-dsh-bridge\plugin\dsh`；界面要安装来源时填 `file:<仓库路径>\codex-dsh-bridge\plugin\dsh`。
4. **重启两个客户端**，并在 Codex 里审核、信任桥接插件的 hook。

macOS 的安装器已经处理了以上步骤。Windows 的 `bin` 目录和 macOS 的 `dist` 目录都被 `.gitignore` 排除，不要依赖仓库里是否有预编译文件。

### 更新与卸载

- 更新：拉取代码 → 重新构建（macOS 重新打包并运行 `Install.command`，Windows 重新运行 `scripts\build-installer.ps1` 并安装）→ 重启相关客户端。若 Codex 提示，重新审核 hook。
- 升级后旧的历史与配对继续保存在 `~/.codex-dsh-bridge/ledger.sqlite`（Windows 在 `%USERPROFILE%\.codex-dsh-bridge\ledger.sqlite`）。
- 卸载：分别在 Codex 与 DSH 的插件管理里移除对应插件；Windows 的桌面应用在「设置 → 应用」里卸载，或运行安装目录里的卸载程序；macOS 还可删除 `~/.local/share/codex-dsh-bridge` 和 `~/.local/bin/codex-dsh-bridge`。账本目录默认保留，按需手动删除（删除后配对与未接收消息都会丢失）。

## 日常切换

前提是客户端打开的是**同一个项目目录**（按真实绝对路径判断）。

### 桌面应用

Windows 安装包装有 **AgentBridge** 桌面应用（Wails + Vue）；macOS 用上面的 `bin/AgentBridge.dmg` 拖入 Applications 后，从应用里打开。从桌面图标、开始菜单、`Win+R` 输入 `AgentBridge`（Windows），或在 macOS 打开 **AgentBridge** 之后：

- 左侧可以在 **Codex** 与 **WorkBuddy** 两个来源之间切换；点会话在右侧看文字历史；Codex 来源下顶部搜索框可查标题和消息正文。
- 选中会话后点右上角「切换」，在下拉菜单里选择目标客户端（Codex 来源可切到 DSH / WorkBuddy，WorkBuddy 来源可切到 DSH / Codex）。Codex 额度用完、输入框发不了消息时照样能用。
- 应用是单实例的；重复启动会恢复并聚焦已有窗口。Windows 上拉起的 `powershell.exe` / `codex.exe app-server` 子进程会隐藏控制台窗口。
- 界面左下角的「快速唤起」只写入当前用户的 App Paths（`Win+R` 唤起）；「设置 → 应用」的安装/卸载信息由 Setup 安装包写入。

旧的 `scripts\switch-to-dsh.cmd` 还保留兼容：它调用 `scripts\pick-chat.py`，在终端里列出会话并输入序号（需要 Python），批处理必须保持**纯 ASCII**。

命令行等价入口：`codex-dsh-bridge list-chats` 列出会话，`codex-dsh-bridge switch-active --index 2` 切第 2 个（`--index 0` 或省略为最近一个），`codex-dsh-bridge active-chat` 只读显示最近会话。

### Codex → DSH

1. 在 Codex 当前聊天发送「切到 DSH」或「切换到 DSH」（可以带空格，大小写不敏感；仅这两个短语，不包括额外文字）。
2. 已信任的 hook 会拦下这条指令，不调用模型。Go 桥接读取当前 Codex 聊天的文字历史，写入账本，并打开 DSH。
3. DSH 插件发现目标会话后，把新增的历史按原角色和顺序写入，并在界面中打开该会话。第一次会创建一个新的 DSH 会话；如果目标 DSH 会话已经有标题，会保留原标题，否则使用 Codex 聊天标题。
4. 接着在 DSH 里继续工作即可。之后再从同一个 Codex 会话切换，只传新增的消息。

### DSH → Codex

1. 在 DSH 当前会话的输入框右侧点 **切换 → 切到 Codex**。
2. 插件确认当前 DSH 会话属于哪个项目，并通过配对找到 Codex 聊天（没有配对时找同目录下最近使用的 Codex 聊天），把 DSH 中尚未导出的文字历史写入账本，然后打开对应的 Codex 聊天。
3. Codex 里**下一条正常消息**会触发 `UserPromptSubmit` hook；hook 把待收的 DSH 历史作为上下文注入，然后记录回执。
4. 注意：这些历史会进入模型上下文，但**不会逐条显示在 Codex 的聊天时间线里**。

### Codex / DSH → WorkBuddy

1. 在 Codex 发「切到 WorkBuddy」或「切换到 WorkBuddy」；或在 DSH 输入框旁点 **切换 → 切到 WorkBuddy**；或在桌面应用选 Codex 会话后点「切换 → 切到 WorkBuddy」。
2. 桥接读取源端文字历史并写入账本，然后直接写入配对的 WorkBuddy 会话：
   - 首次切换会生成一个派生 UUID 会话 ID，写入 `session-meta`、`custom-title` 和原生 `message` 行，登记 `sessions` 索引（必要时创建项目空间）并写 `.acp-session.json`；
   - 再次切换只向同一会话追加缺失的消息，不改动已有标题和用户消息；
   - 写完后打开 `workbuddy://chat/<会话 ID>`。
3. WorkBuddy 打开后就是原生的聊天气泡，可以直接继续对话。之后从同一个源会话再切到 WorkBuddy，只补新增的消息。
4. 如果目标 WorkBuddy 会话正在回复（`status = working`），本次切换会失败并保留待收消息，等这轮结束后再试。
5. WorkBuddy 导入的消息带桥接标记，之后切回 DSH / Codex 时不会回传。

### WorkBuddy → DSH / Codex

1. 方式一：在 WorkBuddy 里安装 `plugin/workbuddy` 后发送「切到 DSH」或「切回 Codex」；方式二：在桌面应用左侧切到 **WorkBuddy**，选会话后点「切换」选择 DSH 或 Codex；方式三：在终端运行 `codex-dsh-bridge switch-dsh --client workbuddy --project <目录> --session <WorkBuddy 会话 ID>` 或 `switch-codex --client workbuddy ...`。
2. 桥接读取 `~/.workbuddy/projects/<slug>/<sessionId>.jsonl`，提取用户消息的 `<user_query>` 正文和助手回复文字，跳过桥接写入的消息、工具调用与推理。
3. 写入 DSH 后打开 DSH 会话（走 DSH 插件导航）；写入 Codex 后打开配对的 Codex 聊天，下一条消息由 hook 注入历史。WorkBuddy 的会话 ID 会登记为项目的 WorkBuddy 绑定。

### 配对与重新绑定

每个 Codex 会话对应自己的 DSH 会话（从 DSH 侧首次切回时保留当前 DSH 会话，从 Codex 侧首次切换时为派生会话），配对记录指向当前选中的那一对。同一 Codex 会话再次切换仍回到原来的 DSH 会话；从桌面应用或 `switch-active` 切换到别的 Codex 会话会自动改绑到该会话的派生 DSH 会话：

- 如果项目已经绑定另一个 Codex 聊天，可以直接从桌面应用选择新的会话，或显式改绑。
- 查看当前配对：

  ```bash
  codex-dsh-bridge status --project .
  ```

- 明确改绑：

  ```bash
  codex-dsh-bridge pair --project . --codex '<Codex 会话 ID>' --dsh '<DSH 会话 ID>'
  ```

- 项目还维护一个 WorkBuddy 绑定（`workbuddy` 字段）。切换到另一个 Codex 会话时，DSH 与 WorkBuddy 都会改绑到该会话的派生会话；显式改绑可用 `codex-dsh-bridge pair --project . --codex '<Codex ID>' --dsh '<DSH ID>' --workbuddy '<WorkBuddy ID>'`。

DSH 的切换入口只允许在正常的本地桌面会话中使用。Codex 的「切到 DSH」是 hook 拦截的短语；在 Codex 输入框无法发送时，可以手动执行下面的命令（`CODEX_THREAD_ID` 通常提供当前 Codex 会话 ID）：

```bash
codex-dsh-bridge switch-dsh --project .
```

仓库内还提供了一个 Windows 快捷脚本 `scripts/switch-to-dsh.cmd`：它调用 `pick-chat.py` 列出最近的 Codex 会话并让你输入序号，再通过 `switch-active --index` 切换（需要 Python）。其他项目也可以直接在对应目录运行 `switch-dsh --project <项目目录>`。

## 数据与隐私

- 默认账本目录为 `~/.codex-dsh-bridge/`，数据库是其中的 `ledger.sqlite`。设置环境变量 `CODEX_DSH_BRIDGE_HOME` 可以换到别的目录（两端必须使用同一个值）。
- 账本保存项目路径、两端会话 ID、待接收/已接收的消息文字、回执和待执行的切换请求。会话标题也会随切换请求短暂保存在账本中，消费后清除。
- 所有数据只在本机；桥接不启动网络服务，不访问远程业务服务。它不使用和传输附件、工具内部数据或模型推理。
- WorkBuddy 交接会读写本机 `~/.workbuddy/`：读取 `projects/<slug>/<sessionId>.jsonl` 提取文字和标题；写入时生成/追加转写文件（首次改写已有会话前在同目录保存 `<sessionId>.jsonl.bridge-backup`），并在 `workbuddy.db` 中登记或更新桥接会话对应的 `sessions` 行（必要时创建项目 `spaces` 行和 `workspaces` 行）。设置 `WORKBUDDY_CONFIG_DIR` 可以改到别的 WorkBuddy 配置目录（需与 WorkBuddy 实际使用的目录一致）。
- DSH 插件通过环境变量 `CODEX_DSH_BRIDGE_COMMAND`（或插件配置 `bridgeCommand`）定位 Go 程序；没有设置时在 macOS 上优先用 `~/.local/bin/codex-dsh-bridge`，Windows 上优先用 `%LOCALAPPDATA%\Programs\AgentBridge\codex-dsh-bridge.exe`（旧安装目录 `Programs\CodexDSHBridge` 仍兼容），其他情况用 `PATH` 里的 `codex-dsh-bridge`。
- 如果不想留下文字历史，退出前可以在两个客户端停用插件并删除账本目录；删除账本会同时丢失配对，需要重新切换来建立。

## 命令行排障

安装器或构建产物提供可执行文件（macOS 为 `~/.local/bin/codex-dsh-bridge`，Windows 在 `%LOCALAPPDATA%\Programs\AgentBridge` 或源码 `bin` 目录）后，可以用这些命令检查状态：

| 命令                                                                                      | 用途                                                               |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `codex-dsh-bridge status --project .`                                                     | 输出当前项目的 Codex / DSH / WorkBuddy 配对。                      |
| `codex-dsh-bridge pair --project . --codex '<ID>' --dsh '<ID>'`                           | 显式建立或更改配对。                                               |
| `codex-dsh-bridge switch-dsh --project . [--session '<Codex ID>']`                        | 从 Codex 发起切换到 DSH。没有 `--session` 时读 `CODEX_THREAD_ID`。 |
| `codex-dsh-bridge switch-workbuddy --project . [--client codex] [--session '<ID>']`       | 从 Codex 发起切换到 WorkBuddy，直接写入并打开 WorkBuddy 会话。      |
| `codex-dsh-bridge switch-dsh --client workbuddy --project . --session '<WB ID>'`          | 从 WorkBuddy 会话切换到 DSH。                                      |
| `codex-dsh-bridge switch-codex --client workbuddy --project . --session '<WB ID>'`        | 从 WorkBuddy 会话切换到 Codex。                                    |
| `codex-dsh-bridge list-workbuddy-chats`                                                   | 列出本机最近的 WorkBuddy 会话（含项目、标题、更新时间）。           |
| `codex-dsh-bridge stage --project . --client dsh --session '<DSH ID>' --to workbuddy`     | 把 DSH 消息入队到 WorkBuddy（供 DSH 插件使用，标准输入为消息数组）。 |
| `codex-dsh-bridge list-chats`                                                             | 列出最近的 Codex 会话（含项目、标题、更新时间）。                  |
| `codex-dsh-bridge switch-active --index '<序号>'`                                         | 切换最近列表里的第 N 个 Codex 会话；`0` 或省略为最近一个。         |
| `codex-dsh-bridge active-chat`                                                            | 只读显示最近会选中的 Codex 会话与项目。                            |
| `codex-dsh-bridge open-codex --project . --session '<DSH ID>'`                            | 从已配对的 DSH 会话打开 Codex 聊天。                               |
| `codex-dsh-bridge pending --project . --client codex --session '<Codex ID>'`              | 查看 Codex 当前待接收的 DSH 文字消息。                             |
| `codex-dsh-bridge ack --project . --client codex --session '<Codex ID>' --id '<投递 ID>'` | 确认已读取某条待收消息；省略 `--id` 时从标准输入读取 JSON 数组。   |
| `codex-dsh-bridge inbox --client dsh`                                                     | 查看 DSH 侧还有哪些项目的待收消息。                                |

这些命令是诊断和手工恢复用的；日常切换不需要手动执行。其余子命令供插件和测试脚本使用，`hook` 由 Codex 的 `UserPromptSubmit` hook 调用。

## 常见问题

- **Codex 插件页看不到来源。** 确认 Codex 打开的是仓库的 `codex-dsh-bridge` 目录（不是上层 monorepo 根目录），该目录里有 `.agents/plugins/marketplace.json`；然后重启 Codex 并重新打开「插件」。
- **切到 DSH 没有反应。** 检查三件事：两端的插件都已启用；Codex hook 已审核；`codex-dsh-bridge` 能被找到。Windows 正式安装包会把它安装到 `%LOCALAPPDATA%\Programs\AgentBridge` 并写入 `CODEX_DSH_BRIDGE_COMMAND`，插件也会自动到这个目录查找；源码运行需要 `Path` 包含 `bin` 目录并已重启客户端。macOS 可检查 `~/.local/bin/codex-dsh-bridge`。
- **Codex 额度用完，输入框发不了消息。** 打开桌面应用（Windows 安装包，或 macOS 的 `AgentBridge.app`），选会话后点「切换」选择 DSH；或在终端运行 `codex-dsh-bridge switch-active`（`--index N` 可选）。如果提示找不到桥接程序，确认 `bin\codex-dsh-bridge.exe` 存在。
- **设置 → 应用里找不到本程序。** 用 `bin\AgentBridge-Setup.exe` 安装；从 `bin` 直接运行 exe 只是绿色运行，不会注册卸载信息。卸载到「设置 → 应用」点卸载，或在安装目录运行卸载程序。
- **启动时还看到黑窗。** 确认使用的是安装包生成的 **AgentBridge** 快捷方式，而不是旧的 **切到 DSH.cmd**（后者是批处理，自身会闪一次控制台）。应用拉起的 Codex 子进程已设置为无窗口。
- **DSH 打开了，但选中的对话没有带过去。** 确认 DSH 桌面端插件是 0.2.4+，并且已经完全退出并重新打开 DSH。插件会重新加载并重放待收消息。
- **Codex 聊天不同会话混在一起。** 本版本会为每个 Codex 会话保留独立的 DSH 会话；升级后请从桌面应用重新选一次会话，或运行 `switch-active`。
- **DSH 能打开会话但暂时看不到新增消息。** 目标会话被 DSH 运行进程加载时，插件会保留待收消息、等待会话关闭。等当前工作结束后退出并重新打开 DSH，插件会再补齐；待收状态不会丢失。
- **提示项目已经配对。** 每个项目当前保存一个配对；从桌面应用或 `switch-active` 选中其他 Codex 会话时会自动改绑到该会话专属的 DSH 会话。同一会话再次切换仍回到原会话。
- **在 Codex 发消息后没有带上 DSH 历史。** 先确认上一条切换已经触发，并检查 hook 是否被信任；`pending` 能看到待收消息时，说明还在等 Codex 的下一条正常消息触发 hook。
- **DSH 找不到桥接程序。** 设置 `CODEX_DSH_BRIDGE_COMMAND` 为可执行文件的绝对路径，然后重启 DSH。

## 开发与验证

### 源码结构

| 路径                          | 说明                                                             |
| ----------------------------- | ---------------------------------------------------------------- |
| `cmd/codex-dsh-bridge/`       | CLI 命令解析、hook、切换/配对动作。                              |
| `cmd/codex-dsh-bridge-setup/` | Windows 安装包。                                                 |
| `internal/ledger/`            | SQLite 账本和迁移（`001.sql`–`005.sql`）、消息入队、回执与导航。 |
| `internal/codex/`             | 读取 Codex 会话和历史，定位最新聊天。                            |
| `internal/workbuddy/`         | 读取 WorkBuddy 本机会话转写，按原生导入格式写入消息与 `sessions` 索引。 |
| `internal/bridgeui/`          | 桌面应用的业务服务：Codex/WorkBuddy 会话树、搜索、三端切换。      |
| `frontend/`                   | 桌面应用的 Vue 3 + TypeScript 前端。                             |
| `build/`、`Taskfile.yml`      | Wails 构建配置与跨平台打包任务。                                 |
| `plugin/codex/`               | Codex 插件 manifest、hook 与 skills。                            |
| `plugin/dsh/`                 | DSH Host 插件、Client 按钮、历史导入/导出与路由。                |
| `plugin/workbuddy/`           | WorkBuddy 插件：切换口令 hook（可选）。                          |
| `scripts/`                    | 打包安装脚本、图标生成、Codex 历史探查及 DSH 集成测试。          |
| `docs/`                       | 设计与调研；`CODEX_HANDOFF.md` 是开发交接记录。                  |

### 构建与测试

```bash
cd codex-dsh-bridge

go test ./...
go vet ./...
go build ./...

(cd frontend && npm ci && npm run build)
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
- macOS CLI 安装包：`python3 scripts/package-macos.py`；macOS 桌面应用：`wails3 task darwin:package:dmg`（产物 `bin/AgentBridge.dmg`，也可用 `wails3 task darwin:package` 只生成 `bin/AgentBridge.app`）。
- Windows 构建：`go build -o bin\codex-dsh-bridge.exe .\cmd\codex-dsh-bridge`。
- 桌面应用：需要 Go 1.26+、Node 和 `wails3`（`go install github.com/wailsapp/wails/v3/cmd/wails3@v3.0.0`）。前端单独构建用 `cd frontend && npm ci && npm run build`；完整构建 Windows 用 `wails3 task windows:build`，macOS 用 `wails3 task darwin:package:dmg`。
- Windows 安装包：`powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1` 生成 `bin\AgentBridge-Setup.exe`。图标由 `python scripts/make-icon.py` 生成。
- `node scripts/test-dsh-switch-ui.mjs` 通过；`codex-dsh-bridge active-chat` 可只读检查一键按钮会选中的会话。

`CODEX_HANDOFF.md`、`docs/plan.md` 和 `docs/research.md` 记录了开发期的设计、调研依据和历史接口结论，可能与当前实现有出入；如遇冲突，以 README 和源码为准。

## 已知限制

- 只传用户和助手的文字消息；附件、工具调用和输出、推理内容不传。
- 不自动同步、不后台守护；靠客户端里的插件轮询和 hook 驱动。
- DSH 的目标会话正在使用中时，要等它关闭后才能写入待收历史。
- DSH → Codex 的导入历史只进入模型上下文，不在 Codex 时间线逐条显示。
- WorkBuddy 没有 DSH 那样的进程内会话写入插件接口，桥接直接按 WorkBuddy「导入对话」格式写本机转写和 `sessions` 索引；如果 WorkBuddy 升级导致存储结构变化，写入会被拒绝并保留待收消息。目标 WorkBuddy 会话正在回复时需等本轮结束；若桌面端已打开该会话并缓存了旧内容，可能需要切走再切回或重新打开会话查看新增历史。
- 每个项目保存当前的一组配对；每个 Codex 会话有自己的 DSH 会话（`session-bridge-<哈希>`）和派生 WorkBuddy 会话（UUID 形状），切换其他聊天会改绑。不做 Git 分支/HEAD 检查、自动合并或冲突处理。
- Windows 与 macOS 的完整桌面往返验证程度不同，详见上文「环境要求」和 `CODEX_HANDOFF.md`。

## 许可证

本插件采用 [MIT 许可证](../LICENSE)。
