# Codex × DSH 桥接：三产物、Go + TypeScript、macOS/Windows 落地决策

> 早期摘要交接方案。当前个人版范围见 [CODEX_HANDOFF.md](../CODEX_HANDOFF.md)。
>
> 状态：设计决策，未开发。
>
> 关联调研：[research.md](research.md)。
>
> 本文件只定“做成什么、用什么语言、怎么打包、怎么跨平台”，不包含代码、不安装依赖、不改客户端配置。

---

## 1. 决策摘要

| 决策         | 结论                                                                                            |
| ------------ | ----------------------------------------------------------------------------------------------- |
| 产品形态     | **三个产物**：独立桥接器 + Codex 插件 + DSH 插件                                                |
| 桥接核心语言 | **Go**                                                                                          |
| Codex 侧     | **Codex 插件包**（本地 marketplace + `.codex-plugin/plugin.json` + hooks + 打包好的 Go 二进制） |
| DSH 侧       | **DSH Host 插件**，无构建的 ESM JavaScript（平台约束，不能用 Go/Rust 写）                       |
| 支持系统     | macOS（arm64 + amd64，建议 universal binary）、Windows（x64；arm64 后续）                       |
| 进程模型     | 文件 mailbox + 可选常驻 `bridge daemon`；不监听网络端口                                         |
| 数据位置     | `~/.codex-dsh-bridge/`（Windows 为 `%USERPROFILE%\.codex-dsh-bridge`）                          |
| 本轮         | 只做设计与打包规格；不写代码、不建仓库、不装依赖                                                |

一句话：**三个产物、两种语言（Go + JavaScript），Codex 侧以插件形态交付，DSH 侧以 Host 插件形态交付，桥接核心是独立 Go 单文件程序。**

---

## 2. 三个产物

### 2.1 产物 A：`codex-dsh-bridge`（独立 Go 程序）

职责：

- 读 Codex：`codex app-server` JSON-RPC；rollout 只读降级。
- 读 DSH：插件 mailbox 优先；`session.v4.jsonl.zstd` 只读降级。
- 生成 handoff pack（目标、决策、变更、验证、未完成、Git 状态）。
- 维护 SQLite 账本：projects / sessions / events / deliveries / cursors / leases。
- 做 Git 守卫、幂等、防循环、脱敏、对账。
- 可选常驻 `daemon`：watch 模式、自动增量、mailbox 投递。
- `hook` 子命令：供 Codex 插件调用；读 stdin JSON，输出 `additionalContext`。

形态：

- 单文件 Go 二进制，`CGO_ENABLED=0`。
- macOS universal（arm64 + amd64）或两个架构分发包。
- Windows `codex-dsh-bridge.exe`（x64）。
- 不带运行时依赖；SQLite/zstd/flock 全部纯 Go。

### 2.2 产物 B：`codex-dsh-bridge-codex-plugin`（Codex 插件包）

职责：

- 以 Codex 官方插件形态交付，避免让用户手工改 `~/.codex/hooks.json`。
- 内含：
  - `.codex-plugin/plugin.json`：插件元数据、hooks 入口、可选 skills。
  - `hooks/hooks.json`：`SessionStart`、`UserPromptSubmit`、`Stop` 三个事件。
  - `bin/`：打包好的 Go hook 二进制 + macOS/Windows 启动器。
  - 可选 `skills/codex-dsh-bridge/SKILL.md`：教 Codex 何时调用 bridge CLI。
- hooks 只做轻量工作：读 mailbox、输出摘要 + handoff 文件路径、写 outbox；不阻塞 Codex。
- 安装后仍需用户在 Codex 里 **Review hooks / trust**；这是 Codex 的安全设计，不能绕过。

### 2.3 产物 C：`dsh-bridge-host`（DSH Host 插件）

职责：

- 在 DSH Desktop 进程内运行，使用公开插件 API：
  - `ctx.sessionQuery`：读会话历史（可选，按实际挂载情况降级）。
  - `ctx.agents.get(id)`：拿活 Agent，`inject` / `followup` / `steer`。
  - `ctx.agents.create()`：新建会话。
  - `ctx.sessions`：必要时创建/查询 session。
- 监听 `~/.codex-dsh-bridge/inbox/dsh/`，把 handoff 注入指定会话；写 ack 到 `outbox/dsh/`。
- 订阅 `session/event`，更新 `state/live.json` 心跳（哪些 session 活着、cwd、状态）。
- 不监听网络端口、不执行 shell、不直接写会话文件/数据库。

形态：

- 无构建的 ESM JavaScript；只用 Node/Electron 内置模块（`fs`、`path`、`os`、`crypto`）。
- `package.json` 声明 `dsh.bundle.patch`；`cordis.patch.yml` 插入一行插件。
- 通过 DSH GUI「Plugins > Add plugin（本地目录）」或 `plugin_manager install_bundle` 安装。
- 提供 `locale/en.json`、`locale/zh.json`、`icon.svg`、`docs/DETAIL.md`（DSH 插件管理页展示要求）。

---

## 3. 语言选择：Go，不是 Rust

### 3.1 对比

| 维度                | Go                                                                       | Rust                                          | 本项目权重          |
| ------------------- | ------------------------------------------------------------------------ | --------------------------------------------- | ------------------- |
| 运行时性能          | 足够；IO 密集型几乎无差异                                                | 略优；无 GC                                   | 低（不是 CPU 密集） |
| 启动/常驻开销       | 单文件，毫秒级启动                                                       | 单文件，毫秒级启动                            | 低                  |
| 二进制体积          | 约 8–15 MB（含 SQLite）                                                  | 约 3–8 MB                                     | 中低；都可接受      |
| 交叉编译            | `GOOS/GOARCH` 一条命令；CGO 关闭即可                                     | 需要 target、linker（Windows 常要 mingw/CI）  | **高**              |
| Windows 支持        | 标准库 + `x/sys/windows` 成熟                                            | 成熟但生态选择更多、集成更费心                | **高**              |
| SQLite              | `modernc.org/sqlite` 纯 Go，无需 CGO                                     | `rusqlite` 常带 C，或纯 Rust 方案             | **高**              |
| zstd                | `klauspost/compress/zstd` 纯 Go；多帧行为实现时验证，必要时按 frame 切分 | `zstd` crate 成熟                             | 中                  |
| 文件锁              | `gofrs/flock` 跨平台                                                     | `fs2` 等成熟                                  | 中                  |
| 并发模型            | goroutine/channel，简单                                                  | async/tokio 强大但复杂                        | 中                  |
| 编译速度            | 快，迭代快                                                               | 慢，宏/泛型编译成本高                         | **高**              |
| AI 代码生成效率     | 语言面小、模式稳定、stdlib 强，LLM 一次通过率高                          | 类型系统强，但借用检查/async 生命周期容易反复 | **高**              |
| 代码可读性/维护     | 简单、显式错误处理                                                       | 更严谨，但认知负担高                          | 中                  |
| 跨平台 GUI/安装生态 | 一般（我们不需要 GUI）                                                   | 一般                                          | 低                  |

### 3.2 结论

**选 Go。**

理由按优先级：

1. **这是 IO 密集型桥接器，不是性能敏感型程序。** 主要工作是读 JSON、解 zstd、写 SQLite、spawn `codex app-server`、读写文件。Go 的性能余量很大，Rust 的零成本抽象用不上。
2. **macOS + Windows 双平台，Go 的交叉编译和纯 Go 依赖明显省事。** `CGO_ENABLED=0` + `modernc.org/sqlite` + `klauspost/compress/zstd`（多帧需验证）+ `gofrs/flock`，可以在 macOS 上直接产出 Windows exe；Rust 往往要配 target/linker 或依赖 CI。
3. **AI 开发效率 Go 更高。** 语法面小、标准库覆盖全、错误处理直白、编译快；LLM 生成 Go 代码的“一次通过率”通常高于 Rust，调试循环更短。这个项目要做的是“可靠的文件/进程/协议胶水”，不是高并发内核。
4. **二进制体积不是关键约束。** Go 大约 10 MB 级，Rust 可能小几 MB；对一个桌面桥接器，这点差异不重要。若未来非常在意体积，可以把热路径或解析器换成 Rust，但不建议一开始就上 Rust。
5. **团队/维护成本。** Go 代码更容易被非作者读懂和改动；Rust 的收益（极致性能、内存安全）在这个规模上不明显。

### 3.3 什么情况下会改选 Rust

- 桥接器要处理超大日志（GB 级）且解析成为瓶颈；
- 需要极致小的单文件（<5 MB）或嵌入式场景；
- 团队已经有成熟 Rust 基建和 CI 交叉编译链；
- 需要与现有 Rust 代码共享大量类型/库。

目前都不成立，所以 Go。

### 3.4 DSH 插件为什么不能用 Go/Rust

DSH 的 Host 插件是 Cordis 插件：一个 ESM 模块，导出 `apply(ctx, config)` / `Config` / service class，运行在 DSH 的 Electron/Node 进程里。DSH 没有“加载任意 native 二进制作为插件”的公开机制。因此：

- DSH 侧只能是 **JavaScript/TypeScript**；
- 为降低安装/构建复杂度，用**无构建的 ESM JavaScript**，不引入 npm 依赖；
- 复杂逻辑放 Go 桥接器，DSH 插件只做 mailbox 监听和 `ctx.agents` 调用。

所以最终是 **Go + JavaScript 两种语言**，这是平台约束下的最优组合，不是妥协。

---

## 4. Codex 插件封装规格

### 4.1 本地 marketplace 结构

Codex 支持本地 marketplace（实测 `~/.codex/config.toml` 中 `source_type = "local"`）。我们的插件包可以自带一个本地 marketplace：

```text
codex-dsh-bridge-codex-plugin/
├── .agents/
│   └── plugins/
│       └── marketplace.json          # marketplace 清单
├── plugins/
│   └── codex-dsh-bridge/
│       ├── .codex-plugin/
│       │   └── plugin.json           # 插件清单
│       ├── hooks/
│       │   └── hooks.json            # SessionStart / UserPromptSubmit / Stop
│       ├── bin/
│       │   ├── darwin-universal/
│       │   │   └── codex-dsh-hook
│       │   ├── windows-amd64/
│       │   │   └── codex-dsh-hook.exe
│       │   ├── run-hook.sh
│       │   └── run-hook.cmd
│       ├── skills/                   # 可选
│       └── README.md
└── install.md
```

`marketplace.json` 参考本机观测到的格式（`~/.codex/.tmp/bundled-marketplaces/openai-bundled/.agents/plugins/marketplace.json`）：

```json
{
  "name": "codex-dsh-bridge-local",
  "interface": { "displayName": "Codex × DSH Bridge" },
  "plugins": [
    {
      "name": "codex-dsh-bridge",
      "source": { "source": "local", "path": "./plugins/codex-dsh-bridge" },
      "policy": { "installation": "AVAILABLE", "authentication": "ON_INSTALL" },
      "category": "Developer Tools"
    }
  ]
}
```

> `authentication` 的具体取值按本地 marketplace 的 schema 校验；本机观测到的官方本地 marketplace 都用 `ON_INSTALL`。如果没有认证需求，实现时先确认是否可填 `NONE` 或省略。

### 4.2 `.codex-plugin/plugin.json`

参考本机插件样本（字段：`name`、`version`、`description`、`author`、`hooks`、`skills`、`interface`）：

```json
{
  "name": "codex-dsh-bridge",
  "version": "0.1.0",
  "description": "Bridge Codex sessions with DeepSeek Harness for handoff and continuation.",
  "author": { "name": "..." },
  "license": "MIT",
  "keywords": ["codex", "deepseek-harness", "handoff", "bridge"],
  "hooks": "./hooks/hooks.json",
  "skills": "./skills/",
  "interface": {
    "displayName": "Codex × DSH Bridge",
    "shortDescription": "Hand off context between Codex and DeepSeek Harness",
    "longDescription": "...",
    "category": "Developer Tools",
    "capabilities": ["Read", "Write"]
  }
}
```

`hooks` 也可以内联对象；用 `./hooks/hooks.json` 更清晰。

### 4.3 `hooks/hooks.json`

只挂三个事件：

```json
{
  "description": "Codex × DSH bridge hooks",
  "hooks": {
    "SessionStart": [
      {
        "matcher": "startup|resume|clear|compact|fork",
        "hooks": [
          {
            "type": "command",
            "command": "/bin/sh -c '\"$PLUGIN_ROOT/bin/run-hook.sh\"'",
            "commandWindows": "cmd /c \"\"%PLUGIN_ROOT%\\bin\\run-hook.cmd\"\"",
            "timeout": 5,
            "statusMessage": "Loading DSH handoff",
            "additionalContextLimit": 4000
          }
        ]
      }
    ],
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "/bin/sh -c '\"$PLUGIN_ROOT/bin/run-hook.sh\"'",
            "commandWindows": "cmd /c \"\"%PLUGIN_ROOT%\\bin\\run-hook.cmd\"\"",
            "timeout": 5,
            "additionalContextLimit": 4000
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "/bin/sh -c '\"$PLUGIN_ROOT/bin/run-hook.sh\"'",
            "commandWindows": "cmd /c \"\"%PLUGIN_ROOT%\\bin\\run-hook.cmd\"\"",
            "timeout": 5,
            "async": true
          }
        ]
      }
    ]
  }
}
```

说明：

- `PLUGIN_ROOT` 是 Codex 给插件 hook 注入的环境变量（官方 hooks 文档明确）；`PLUGIN_DATA` 是插件可写数据目录，可用于 hook 日志。
- hooks 以 session cwd 为工作目录运行；不要用相对路径，统一走 `PLUGIN_ROOT`。
- macOS 用 `sh -c` 显式展开 `$PLUGIN_ROOT`；Windows 用 `cmd /c` 显式展开 `%PLUGIN_ROOT%`。这样即使 Codex 用不同 shell 启动 hook，也能工作。
- `commandWindows` 支持 `command_windows` / `commandWindows` 两种拼写（官方文档）。
- `additionalContextLimit` 控制上下文注入上限；完整 handoff 放文件，只把摘要和路径注入。
- `Stop` 用 `async: true`，避免阻塞用户；它只写 outbox，不返回 `decision: "block"`，不改变 Codex 行为。
- 安装/更新后 hooks 需要 review/trust；这是 Codex 的安全机制，插件无法跳过。
- 上面的 `command` / `commandWindows` 按“Codex 通过平台 shell 执行 hook”编写；如果 POC 发现某个平台直接 exec、不展开环境变量，则改为安装器写入绝对路径的启动器。这是跨平台 POC 的第一项验证。

### 4.4 启动器

`run-hook.sh`：

```sh
#!/bin/sh
set -eu
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec "$DIR/darwin-universal/codex-dsh-hook" hook
```

`run-hook.cmd`：

```bat
@echo off
"%~dp0windows-amd64\codex-dsh-hook.exe" hook
```

- macOS 建议出 universal binary（`lipo -create` arm64 + amd64），避免判断架构；启动器可先 `chmod +x`，防止插件安装/解压后丢失可执行位。
- Windows x64 先出 `windows-amd64`；arm64 后续。
- 启动器不写 stdout 的杂讯（否则会污染 hook 输出）；日志写 `PLUGIN_DATA` 或 `~/.codex-dsh-bridge/logs`。

### 4.5 安装流程（设计）

macOS：

```bash
# 1. 解压插件包
# 2. 注册本地 marketplace
codex plugin marketplace add /path/to/codex-dsh-bridge-codex-plugin
# 3. 安装插件
codex plugin add codex-dsh-bridge@codex-dsh-bridge-local
# 4. 打开 Codex，Review hooks / trust
```

Windows（PowerShell）：

```powershell
codex plugin marketplace add "C:\path\to\codex-dsh-bridge-codex-plugin"
codex plugin add codex-dsh-bridge@codex-dsh-bridge-local
```

Desktop：

- 安装后到 Codex Desktop 的 Plugins 页面确认插件；
- 到 Settings > Hooks 或 composer 的 Review hooks 完成信任；
- 若 Desktop 的插件页不显示本地 marketplace，退回到 CLI 安装，再重启 Desktop。

> 待 POC 验证：Desktop 对本地 marketplace 的显示/安装入口、插件 hooks 的 trust 流程、Windows 下 `PLUGIN_ROOT` 的展开。设计上已按官方文档留了 `command` / `commandWindows` 双路径。

### 4.6 自包含 vs 依赖外部 CLI

推荐 **自包含**：Codex 插件包里直接带 Go 二进制。理由：

- 用户不需要额外安装/配置 PATH；
- Windows 上 PATH/引号问题最少；
- 插件版本与二进制版本天然一致；
- 卸载插件即卸载二进制。

代价：

- 插件包变大（~10–20 MB）；
- 升级插件会替换二进制；
- 独立 CLI 与插件二进制是同一份代码的两个副本，发布时需保证版本一致。

独立 CLI 仍然保留，供 `bridge doctor`、手动导出/导入、调试使用；它和插件内二进制由同一个 Go module 构建。

---

## 5. DSH 插件封装规格

### 5.1 包结构

```text
dsh-bridge-host/
├── package.json
├── cordis.patch.yml
├── index.js
├── locale/
│   ├── en.json
│   └── zh.json
├── icon.svg
├── docs/
│   └── DETAIL.md
└── README.md
```

`package.json`：

```json
{
  "name": "@local/dsh-bridge-host",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./index.js",
    "./locale/*.json": "./locale/*.json",
    "./icon": "./icon.svg"
  },
  "files": ["index.js", "cordis.patch.yml", "locale/*.json", "docs", "icon.svg"],
  "dsh": { "bundle": { "patch": "./cordis.patch.yml" } }
}
```

`cordis.patch.yml`：

```yaml
- insert:
    - id: dsh-bridge-host
      name: '@local/dsh-bridge-host'
      config:
        mailboxDir: '~/.codex-dsh-bridge'
        pollMs: 1000
```

`index.js` 要点：

- `export const inject = ['agents', 'sessions']`；`sessionQuery` 用 `ctx.get('sessionQuery')` 可选获取。
- `export function apply(ctx, config) { ... }`：
  - 创建 mailbox 目录（0700）。
  - 启动 watcher（`fs.watch` + 轮询兜底）。
  - 逐文件处理：校验 `deliveryId`、目标 session、mode、过期时间；原子 rename 到 `processing/`；执行；写 ack；失败写 `failed`。
  - `ctx.effect(() => () => watcher.close())` 清理。
- 只对 `ctx.agents.get(sessionId)` 存在的活会话执行 `inject` / `followup` / `steer`；MVP 不 `resume` 非活会话。
- `mode: "create"` 用 `ctx.agents.create({ sessionId, meta: { cwd }, agentOptions })`，再 `followup`。
- `agentOptions` 必须从插件配置或宿主默认模型服务取 provider/model，否则创建会失败。
- 所有消息带 `source.kind = 'codex-bridge'` 和 marker。
- 不监听 TCP、不执行 shell、不写会话文件。

### 5.2 安装流程（设计）

- 打开 DSH Desktop → Plugins → Add plugin（本地目录）→ 选择 `dsh-bridge-host`。
- 或用 `plugin_manager` 的 `install_bundle`（需要 full access/审批）。
- 安装后重启/新会话；用 `bridge doctor` 检查心跳文件 `state/live.json` 是否出现。
- Windows 同一流程；注意路径分隔符和本地目录选择。

### 5.3 显示元数据

DSH 插件管理页要求：

- `locale/en.json`、`locale/zh.json` 的 `meta.title` / `meta.description`；
- `icon.svg`（原创或可再分发）；
- `docs/DETAIL.md`（可选详情页，≤1 MiB）。

MVP 可以先用简单图标和两段说明，不阻塞功能。

---

## 6. macOS / Windows 差异矩阵

| 关注点          | macOS                                       | Windows                                                                         | 设计对策                                                                  |
| --------------- | ------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 用户目录        | `~/.codex`、`~/.dsh`、`~/.codex-dsh-bridge` | `%USERPROFILE%\.codex`、`%USERPROFILE%\.dsh`、`%USERPROFILE%\.codex-dsh-bridge` | 统一用 `os.UserHomeDir()` / `os.homedir()`；尊重 `CODEX_HOME`、`DSH_HOME` |
| 路径分隔符      | `/`                                         | `\`                                                                             | Go `filepath`；JS `path.join`；JSON 内统一用 `/` 或相对路径               |
| 文件锁          | `flock(2)`                                  | `LockFileEx`                                                                    | Go `gofrs/flock`；DSH 插件不抢会话锁，只用原子 rename/ack                 |
| 原子写          | `rename`                                    | `MoveFileEx`                                                                    | 写临时文件 + rename + 重试；避免打开句柄时 rename                         |
| Codex hook 启动 | `sh -c` + `$PLUGIN_ROOT`                    | `cmd /c` + `%PLUGIN_ROOT%`                                                      | `command` / `commandWindows` 双配置；启动器用 `%~dp0` 兜底                |
| Codex 插件安装  | `codex plugin marketplace add <path>`       | 同上（PowerShell 引号）                                                         | 文档给双平台命令                                                          |
| 二进制          | universal / arm64 / amd64                   | x64（arm64 后续）                                                               | Go 交叉编译；macOS `lipo`                                                 |
| 签名            | Developer ID + notarization                 | Authenticode                                                                    | MVP 可先不签；分发前必须签                                                |
| 常驻进程        | LaunchAgent                                 | Task Scheduler / Windows Service                                                | MVP 可选；先做手动/按需，再做服务安装                                     |
| 文件监视        | FSEvents via `fs.watch`                     | `ReadDirectoryChangesW` via `fs.watch`                                          | 轮询兜底；处理 rename/重复事件                                            |
| 终端/编码       | UTF-8                                       | UTF-8（脚本避免 BOM）                                                           | JSON 全部 UTF-8；日志 UTF-8                                               |
| 长路径          | 一般无问题                                  | 260 字符限制（可启用 long paths）                                               | 桥接目录短；插件路径用 `\\?\` 兜底（实现时）                              |
| 防病毒/信誉     | Gatekeeper                                  | SmartScreen/Defender                                                            | 签名 + 校验和；文档说明首次运行提示                                       |
| 权限            | 用户级                                      | 用户级（不要求管理员）                                                          | 安装到用户目录；服务安装才需要管理员                                      |

---

## 7. 构建与发布流水线

### 7.1 Go 依赖（建议）

| 用途         | 包                                     | 说明                                    |
| ------------ | -------------------------------------- | --------------------------------------- |
| SQLite       | `modernc.org/sqlite`                   | 纯 Go，无 CGO；体积略大但省心           |
| zstd         | `github.com/klauspost/compress/zstd`   | 纯 Go；DSH 多帧文件需验证/按 frame 切分 |
| 文件锁       | `github.com/gofrs/flock`               | 跨平台                                  |
| CLI          | 标准库 `flag` 或 `spf13/cobra`         | 子命令多时 Cobra 更省事                 |
| Windows 服务 | `golang.org/x/sys/windows/svc`（可选） | MVP 可先用 Task Scheduler               |

如果二进制体积是硬指标，可把 SQLite 换成 `bbolt` 或 JSONL+fsync；MVP 建议 SQLite，事务/对账更稳。

### 7.2 构建命令（示意）

```bash
# macOS universal
CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build -trimpath -ldflags "-s -w" -o dist/darwin-arm64/codex-dsh-bridge ./cmd/codex-dsh-bridge
CGO_ENABLED=0 GOOS=darwin GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o dist/darwin-amd64/codex-dsh-bridge ./cmd/codex-dsh-bridge
lipo -create -output dist/darwin-universal/codex-dsh-bridge dist/darwin-arm64/codex-dsh-bridge dist/darwin-amd64/codex-dsh-bridge

# Windows
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o dist/windows-amd64/codex-dsh-bridge.exe ./cmd/codex-dsh-bridge
```

### 7.3 发布物

| 产物                                             | 平台    | 内容                                   |
| ------------------------------------------------ | ------- | -------------------------------------- |
| `codex-dsh-bridge_<ver>_darwin-universal.tar.gz` | macOS   | CLI + README + 校验和                  |
| `codex-dsh-bridge_<ver>_windows_amd64.zip`       | Windows | CLI + README + 校验和                  |
| `codex-dsh-bridge-codex-plugin_<ver>.zip`        | 双平台  | 本地 marketplace + 插件 + 双平台二进制 |
| `dsh-bridge-host_<ver>.tgz`                      | 双平台  | DSH 插件目录                           |
| `SHA256SUMS`                                     | 全部    | 校验                                   |

### 7.4 签名

- macOS：`codesign --force --deep --options runtime --sign "Developer ID Application: ..."`；`xcrun notarytool submit ... --wait`；`stapler staple`。
- Windows：`signtool sign /fd SHA256 /tr ... /td SHA256 ...`。
- 没有证书时：MVP 可本地未签名使用，但必须在文档里说明 Gatekeeper/SmartScreen 提示；正式分发前补齐。

### 7.5 CI

- GitHub Actions：
  - `macos-14`（arm64）构建/测试；
  - `windows-2022` 构建/测试；
  - Go 单元测试 + DSH 插件 JS 语法检查（`node --check`）；
  - 产物打包、校验和、签名（ secrets 有则签，无则跳过）；
- 不建议只在 macOS 上交叉编译 Windows 就发布；至少跑一遍 Windows runner 的 smoke test。

---

## 8. 安装、升级、卸载（设计）

### 8.1 安装

1. 解压 `codex-dsh-bridge-codex-plugin`；
2. `codex plugin marketplace add <path>`；
3. `codex plugin add codex-dsh-bridge@codex-dsh-bridge-local`；
4. Codex Desktop → Settings > Hooks / Review hooks，信任；
5. DSH Desktop → Plugins → Add plugin → 选择 `dsh-bridge-host`；
6. 运行 `codex-dsh-bridge doctor`，确认：
   - Codex 插件已安装、hooks 已信任；
   - DSH 插件心跳文件存在；
   - mailbox 权限正确；
   - Git 仓库可读。

### 8.2 升级

- Codex 插件：重新 `marketplace upgrade` / `plugin add`（按 Codex 版本支持），或替换本地 marketplace 目录后重装；hooks 变更需重新 trust。
- DSH 插件：Plugins 页重新安装/更新；Host 插件可能需要重启 DSH。
- 桥接二进制：随插件替换；独立 CLI 手动替换。
- 升级不修改已有会话/账本；账本 schema 做向后兼容迁移。

### 8.3 卸载

- Codex：`codex plugin remove codex-dsh-bridge@...`（按 CLI 支持）；删除本地 marketplace。
- DSH：Plugins 页移除 `dsh-bridge-host`。
- **不删除** `~/.codex-dsh-bridge`、不删除任何 Codex/DSH 会话；卸载文档明确“数据保留，用户可手动清理”。
- 不触碰 Codex `hooks.json`（因为我们用插件，不手改用户 hooks），这是选插件形态的额外好处。

---

## 9. MVP 范围（仍未开发）

### 阶段 0：设计（本轮）

- 本文件 + 调研报告；
- 不建仓库、不写代码、不装依赖、不改配置。

### 阶段 1：只读骨架

- Go module + `doctor` + `export`；
- Codex app-server 读取；
- DSH v4 只读解析；
- handoff pack + Git 预检；
- 用真实会话 fixture 做回放测试。

### 阶段 2：双向投递

- Codex 插件（hooks + 二进制 + 本地 marketplace）；
- DSH 插件（mailbox + inject/followup）；
- 账本、幂等、防循环；
- 端到端：Codex → DSH → Codex。

### 阶段 3：跨平台打包

- macOS universal + 签名/notarize（有证书时）；
- Windows x64 + 签名（有证书时）；
- 安装/升级/卸载文档；
- Windows runner smoke test。

### 阶段 4：可选增强

- `bridge daemon` + LaunchAgent/Task Scheduler；
- DSH 插件 UI（按钮/状态）；
- Codex 插件加 skill/MCP 工具；
- 摘要/预算/多项目/worktree。

### MVP 验收

- 三个产物都能独立安装/卸载；
- Codex 插件 hooks 被信任后能注入 handoff；
- DSH 插件能对活会话 `inject` / `followup`；
- 重复投递不产生重复消息；
- Git HEAD/分支不一致拒绝自动投递；
- macOS 和 Windows 各跑通一次端到端；
- 原有 Codex hooks/DSH 插件/配置不受影响。

---

## 10. 风险与待验证

| 风险/未知                                                 | 影响                 | 下一步                                                       |
| --------------------------------------------------------- | -------------------- | ------------------------------------------------------------ |
| Codex Desktop 对本地 marketplace 的安装入口不明确         | 插件装不上           | POC：`codex plugin marketplace add` + Desktop Plugins 页确认 |
| Windows 下 `PLUGIN_ROOT` 在 `commandWindows` 中的展开方式 | hook 找不到二进制    | POC：在 Windows Codex 里跑一个打印 env 的 hook               |
| Codex 插件 hooks 的 trust 流程在 Desktop 的交互           | 用户不会开           | 文档 + POC 截图/步骤                                         |
| DSH 插件在 Windows 的安装与 `fs.watch` 行为               | 注入延迟/漏事件      | 轮询兜底 + Windows POC                                       |
| Go 纯 Go SQLite 体积                                      | 插件包偏大           | 可换 bbolt/JSONL；先量体积                                   |
| macOS 签名/公证证书                                       | 分发被 Gatekeeper 拦 | 确认证书；无证书先本地使用                                   |
| Windows 代码签名/SmartScreen                              | 首次运行警告         | 确认证书；文档说明                                           |
| Codex CLI/Desktop 版本差异                                | 协议/字段不兼容      | 版本探测 + 契约测试 + fail closed                            |
| DSH 插件 API 预发布                                       | 升级破坏             | 锁定版本 + 运行时能力探测                                    |
| 三个产物版本漂移                                          | 行为不一致           | 同一版本号、同一 CI、`doctor` 校验三者版本                   |

### 需要用户确认的事（下一轮开始前）

1. 是否有 Apple Developer ID / Windows 代码签名证书？没有的话，MVP 先按未签名本地安装设计。
2. Codex 插件是否接受“自包含二进制”（推荐），还是希望插件只做薄壳、依赖独立 CLI？
3. DSH 插件 MVP 是否只做 Host 侧（无 UI 按钮），还是要带一个“导入交接包”的界面入口？
4. Windows 目标架构：只 x64，还是也要 arm64？
5. 安装方式：MVP 手动解压/命令安装，还是第一版就做安装器（Homebrew/Scoop/MSI）？

---

## 11. 建议仓库结构

```text
codex-dsh-bridge/
├── cmd/
│   └── codex-dsh-bridge/          # Go main：daemon / hook / export / deliver / doctor
├── internal/
│   ├── codex/                     # app-server 客户端、rollout 降级
│   ├── dsh/                       # mailbox 协议、v4 解析降级
│   ├── handoff/                   # 交接包模型/生成
│   ├── ledger/                    # SQLite
│   ├── gitguard/                  # 项目/Git 预检
│   └── policy/                    # 幂等/防循环/脱敏
├── plugin/
│   ├── codex/                     # marketplace + .codex-plugin + hooks + launchers
│   └── dsh/                       # dsh-bridge-host JS 插件
├── testdata/                      # 脱敏后的 Codex/DSH fixture
├── scripts/                       # build/sign/package（macOS + Windows）
└── .github/workflows/             # 双平台 CI
```

---

## 12. 一句话

**三个产物、Go + JavaScript、Codex 插件自包含二进制、DSH 插件只做薄 Host 适配；macOS 用 universal + LaunchAgent 可选，Windows 用 x64 + Task Scheduler 可选；本轮只定方案，不写代码。**
