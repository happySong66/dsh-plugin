# CODEX_HANDOFF — AgentBridge（Codex × DSH × WorkBuddy）

这是开发交接和历史设计记录。安装、日常切换和使用排障见 [README](README.md)。

## 当前开发契约

0.2 版的日常入口是 Codex 中发送「切到 DSH」和 DSH 输入框旁的「切回 Codex」。两端从当前会话识别目录和会话 ID，首次自动建立配对。DSH 的 Client 插件在历史写入后打开目标会话。切回时使用 Codex 的聊天链接定位原会话，下一条正常消息由 hook 读取 DSH 历史。

0.3 版加入第三个客户端 **WorkBuddy**：

- 账本升级到 schema 5：`pairs` 增加 `workbuddy` 列；`messages` 显式记录 `target_client`，支持 `codex`、`dsh`、`workbuddy` 三端任意方向，按 `(project, source, source_session, target_client, target_session, source_message)` 去重。
- WorkBuddy 没有 DSH 那样的进程内 `sessionPersistence` 插件接口。桥接复用 WorkBuddy 自带的「导入对话」落盘格式：`~/.workbuddy/projects/<slug>/<sessionId>.jsonl` 里的 `session-meta`、`custom-title` 和原生 `message` 行（`providerData.importedFrom = "codex-dsh-bridge"`、ID 前缀 `codex-dsh-bridge-`），并在 `~/.workbuddy/workbuddy.db` 的 `sessions` 表登记或更新行（必要时创建项目 `spaces` / `workspaces` 行），再通过 `workbuddy://chat/<sessionId>` 打开。写入前对已有文件生成 `.bridge-backup`，写入时加锁、原子替换、写后回读校验；`sessions` 结构不认识时返回错误并保留待收消息；目标会话 `status = working` 时拒绝追加。
- 派生 WorkBuddy 会话 ID 为 UUID 形状（`DerivedWorkBuddySession(project, canonicalSession)`）；同一源会话再次切换仍写回同一 WorkBuddy 会话，只补缺失消息。切换 Codex 会话时 DSH 与 WorkBuddy 绑定一起改绑。
- 读取 WorkBuddy 历史时从用户消息的 `<user_query>` 提取正文，跳过系统提醒、工具调用/结果、推理和桥接自己写入的行。
- 入口：Codex 发「切到 WorkBuddy」；DSH 输入框「切到 WorkBuddy」按钮（插件先 `match-workbuddy` + `stage --to workbuddy`，Go 写入并打开）；桌面应用在 Codex / WorkBuddy 两个来源间切换并支持三个方向；WorkBuddy 可选插件 `plugin/workbuddy` 识别「切到 DSH」「切回 Codex」。
- 已知风险：WorkBuddy 转写和 `workbuddy.db` 属于客户端内部结构，`internal/workbuddy` 的测试使用真实 schema 的副本验证；桌面端实际 UI 往返仍需在目标 WorkBuddy 版本上人工验收。

- Codex 与 DSH 各有一个插件。用户在当前会话主动发起交接，两端按项目目录找到已配对的会话。每个项目先支持一对会话，用户可以显式改绑。
- 交接保留完整的用户和助手文字对话及其顺序。首次交接传已有对话，之后只补对端缺的消息。Codex → DSH 优先保证在原配对会话以原生消息逐条展示。DSH → Codex 先把文字历史送回原配对会话，逐条原生展示以 Codex 提供的接口为准。附件、工具内部数据和模型推理另行定义。
- Go 共用程序使用专属 SQLite 账本记录配对、待接收消息和回执。适配器必须以稳定的源消息 ID 入队，并保留导入来源或目标消息映射，供反向交接排除已传入的消息。收到成功回执前保留待接收记录。运行时通过客户端提供的接口读写会话。
- 用户共用一个工作目录，按解析后的目录关联项目。首版省去 Git 分支、HEAD 和脏文件拦截，以及自动同步、守护进程、租约和自动重试。客户端窗口定位以可用接口为准。

### 已实现和验证

- Go CLI 分页读取 Codex 的 `thread/items/list`，核对 `thread/read` 的会话 ID 和项目目录，再将用户和助手文字入队。Windows 用临时 Codex 会话和本地模拟模型验证了真实 RPC、两条消息的顺序和重复导出。
- Windows Codex CLI `0.173.0-alpha.4.1` 的独立临时会话接受了 `thread/inject_items` 提交的用户和助手消息，原始记录含两个测试文本。随后查询的 `thread/turns/list`、`thread/items/list`、`thread/timeline/list` 都返回空列表。这个接口可作为模型上下文路径，现有结果无法支持原会话中可见的原生聊天历史。
- 本机 DSH `0.2.2-rc.3` 的活 Agent 会缓存回合计数。DSH Host 插件等目标会话关闭后，使用 `sessionPersistence.open(id, 'write')` 写入原生回合，持久化后才确认。使用该版本的真实存储与回放模块测试角色顺序、回执中断去重、导出过滤和真实插件轮询。Codex 插件安装在独立临时配置中验证通过。实际桌面界面仍需验证。
- 回程由 DSH 的「切回 Codex」按钮触发。Host 插件读取持久化消息，过滤从 Codex 导入的消息，再打开已配对的 Codex 聊天。Codex 在下一条消息时由 hook 读取文字历史作为上下文。

### 实现验收

用同一目录下的两条测试会话演练 Codex → DSH → Codex。检查 DSH 原配对会话的界面可见性、继续对话后的上下文、重复交接及反向交接去重。Codex 反向取件验收以成功读取 DSH 文字并继续工作为准。

运行 `node scripts/probe-codex-history.mjs` 可复现 Codex 接口检查。脚本使用独立的临时 `CODEX_HOME`，无需调用模型。

---

## 旧版摘要交接方案

以下保留早期 v0.1 方案供历史参考。当前实现和验收以本文开头的个人版契约为准。

> 读者：Codex（实现者）。
> 本文件是开发交接的**单一事实来源**。先读本文件，再读 `docs/plan.md` 了解决策依据；`docs/research.md` 只在需要核对具体接口时查阅，不要重新做一遍调研。
>
> 状态：设计已定，进入实现。
> 本轮只要求按本文件开发 MVP，不要擅自扩大范围；遇到第 13 节的阻塞项，停下来报告，不要通过改客户端数据库/会话文件绕过。

---

## 0. 一句话任务

用 **Go** 写一个独立的桥接 CLI/守护进程，用 **无构建 ESM JavaScript** 写一个 DSH Host 插件，用 **Codex 插件包**（本地 marketplace + hooks + 打包好的 Go 二进制）接入 Codex 桌面端；在 macOS 和 Windows 上实现 Codex ↔ DSH 的**交接包（handoff pack）**双向传递，不镜像全量会话、不直接写客户端数据库、不自动合并代码。

三个产物：

1. `codex-dsh-bridge`：Go 单文件 CLI/守护进程（桥接核心）。
2. `codex-dsh-bridge-codex-plugin`：Codex 插件包（本地 marketplace + `.codex-plugin/plugin.json` + hooks + Go 二进制/启动器）。
3. `dsh-bridge-host`：DSH Host 插件（ESM JS，监听 mailbox，调用 `ctx.agents` 注入）。

---

## 1. 已确认决策（不要改）

| 决策         | 结论                                                                     |
| ------------ | ------------------------------------------------------------------------ |
| 桥接核心语言 | Go 1.24+（本机已装 1.27.1）；`CGO_ENABLED=0`                             |
| Codex 侧     | Codex 插件，hooks 调用打包的 Go 二进制；**MVP 不用 app-server 写 Codex** |
| DSH 侧       | DSH Host 插件，无构建 ESM JS，零 npm 依赖                                |
| 数据交换     | 文件 mailbox（`~/.codex-dsh-bridge/`），不监听 TCP 端口                  |
| 账本         | SQLite（纯 Go：`modernc.org/sqlite`）                                    |
| 支持系统     | macOS arm64/amd64（建议 universal）、Windows x64（arm64 后续）           |
| 写入策略     | Codex：hooks 注入；DSH：插件 `inject`/`followup`；都不跨进程抢活会话     |
| 同步内容     | 交接包（目标/决策/变更/验证/未完成/Git），不传全量消息流                 |
| 代码合并     | 不自动 merge/rebase/stash/checkout；冲突就拒绝并报告                     |
| 版本策略     | 探测版本；未知协议/格式 fail closed；不静默降级                          |

**不要**把桥接做成“一个 DSH 插件包打天下”：DSH 插件只在 DSH 进程内运行，Codex 侧仍必须有插件/hook 和独立桥接进程。

---

## 2. 硬约束（Must / Must not）

### Must

- 只通过官方接口读写：
  - Codex 读：`codex app-server` JSON-RPC。
  - Codex 写：Codex 插件 hooks 的 `additionalContext`（MVP）。
  - DSH 读：DSH 插件里 `ctx.sessionQuery`。
  - DSH 写：DSH 插件里 `ctx.agents`。
- 所有跨进程数据走 `~/.codex-dsh-bridge/`，目录 0700，文件 0600。
- 所有写入是原子的：临时文件 + rename；失败可重试。
- 所有消息带来源标记和 delivery ID；写入前查账本，防重复/回声。
- 所有 Git 操作只读；任何不一致先拒绝并给出可操作错误。
- 支持路径带空格/中文；Windows 路径用 `filepath`/`path.join` 处理。
- 测试不调用真实模型；用 fixture 和 fake app-server。

### Must not

- 不直接写 `~/.codex/state_5.sqlite`、`thread_history_1.sqlite`、rollout、`~/.dsh/sessions/*`、`workspace.json`。
- 不覆盖用户的 `~/.codex/hooks.json`；Codex 侧只用插件机制。
- 不手改 DSH 的 `cordis.patch.yml`；通过 GUI/`plugin_manager` 安装插件。
- 不 `resume`/接管 DSH 非活会话；MVP 只对 `ctx.agents.get(id)` 存在的活会话注入。
- 不通过 app-server `thread/resume` 去写用户正在用的 Codex 线程；MVP 写入只走 hooks。
- 不执行 `git merge/rebase/reset/checkout/stash`。
- 不把原始会话日志、密钥、token 写进 handoff 或日志。
- 不修改工作区根目录的 `AGENTS.md`、`chat-archive/` 等无关内容。
- 不新增网络监听；如果未来必须 IPC，只能 loopback + token，且要单独评审。

---

## 3. 架构

```text
┌─────────────────────────────┐          ┌─────────────────────────────┐
│ Codex Desktop / CLI         │          │ DSH Desktop (Electron)      │
│                             │          │                             │
│  codex-dsh-bridge 插件      │          │  dsh-bridge-host 插件       │
│  SessionStart /             │          │  ctx.sessionQuery (read)    │
│  UserPromptSubmit / Stop    │          │  ctx.agents (inject/follow) │
│  → Go hook binary           │          │  ctx.agents.create           │
└──────────┬──────────────────┘          └──────────┬──────────────────┘
           │ mailbox                                 │ mailbox
           ▼                                         ▼
  ┌──────────────────────────────────────────────────────────┐
  │              codex-dsh-bridge（Go，独立进程）             │
  │  Codex adapter: app-server 只读 + rollout 降级            │
  │  DSH adapter:  插件 mailbox 优先 + v4 只读解析降级        │
  │  Handoff builder / Git guard / Redact / Ledger            │
  └──────────────────────────────────────────────────────────┘
```

数据流：

1. **Codex → DSH**
   - Codex `Stop` hook 把 `session_id`、`transcript_path`、`last_assistant_message`、`turn_id` 写到 `outbox/codex/`。
   - 桥接 `export --from codex` 读 app-server，生成 handoff pack。
   - 桥接 `deliver --to dsh` 写 `inbox/dsh/<sessionId>/<deliveryId>.json`。
   - DSH 插件读取，调用 `agent.inject()` 或 `agent.followup()`，写 ack。
2. **DSH → Codex**
   - 桥接 `export --from dsh` 读插件/日志，生成 handoff pack。
   - 桥接 `deliver --to codex` 写 `inbox/codex/<threadId>/<deliveryId>.json`。
   - 用户下次在 Codex 发消息/恢复会话时，`SessionStart`/`UserPromptSubmit` hook 读取 inbox，输出 `additionalContext`，写 ack。

桥接不直接“推”进 Codex 活线程；Codex 在自己进程内、由 hook 在安全边界取件。DSH 同理由插件在自己的进程内取件。

MVP 不要求后台自动同步：先用手动 `export` + `deliver`（或带显式 source/target 的 `sync --once`）跑通；`daemon`/watch 是 v0.2。

---

## 4. 仓库结构

在 `codex-dsh-bridge/` 新建独立 Git 仓库（不要动工作区其他文件）：

```text
codex-dsh-bridge/
├── CODEX_HANDOFF.md                 # 本文件
├── docs/
│   ├── plan.md                      # 决策/打包/跨平台
│   └── research.md                  # 调研证据
├── go.mod                           # module 名可用 github.com/happySong66/dsh-plugin/codex-dsh-bridge
├── cmd/
│   └── codex-dsh-bridge/
│       └── main.go                  # 子命令：doctor/export/deliver/sync/hook/ledger
├── internal/
│   ├── appserver/                   # Codex app-server JSON-RPC 客户端
│   ├── codexread/                   # turn/item 归一化 + rollout 降级
│   ├── dshread/                     # v4 日志只读解析（降级用）
│   ├── handoff/                     # handoff pack 生成/读写
│   ├── ledger/                      # SQLite
│   ├── mailbox/                     # delivery/ack 原子读写
│   ├── gitguard/                    # 项目身份/Git 预检
│   ├── policy/                      # 幂等/防循环/租约
│   ├── redact/                      # 脱敏
│   └── version/                     # 版本/能力探测
├── plugin/
│   ├── codex/                       # 本地 marketplace + Codex 插件
│   │   ├── .agents/plugins/marketplace.json
│   │   └── plugins/codex-dsh-bridge/
│   │       ├── .codex-plugin/plugin.json
│   │       ├── hooks/hooks.json
│   │       ├── bin/                 # darwin-universal / windows-amd64 / launchers
│   │       └── skills/              # 可选
│   └── dsh/                         # dsh-bridge-host
│       ├── package.json
│       ├── cordis.patch.yml
│       ├── index.js
│       ├── locale/{en,zh}.json
│       ├── icon.svg
│       └── docs/DETAIL.md
├── scripts/
│   ├── build.sh
│   ├── build.ps1
│   └── package.sh
├── testdata/                        # 脱敏 fixture
└── .github/workflows/ci.yml
```

不要创建 `cmd/` 之外的第二个 main；Go 二进制通过子命令区分 `hook`/`deliver`/`doctor`。

---

## 5. 数据契约

### 5.1 Bridge home

默认 `~/.codex-dsh-bridge`（macOS/Linux）；Windows 为 `%USERPROFILE%\.codex-dsh-bridge`。允许环境变量 `CODEX_DSH_BRIDGE_HOME` 覆盖（测试用）。

```text
~/.codex-dsh-bridge/
├── config.json
├── ledger.db
├── inbox/
│   ├── codex/<threadId>/<deliveryId>.json
│   └── dsh/<sessionId>/<deliveryId>.json
├── outbox/
│   ├── codex/<sessionId>/<deliveryId>.ack.json
│   └── dsh/<sessionId>/<deliveryId>.ack.json
├── state/
│   ├── bridge.lock
│   ├── live.json
│   └── codex-hooks.json
├── packs/<handoffId>/{handoff.json,handoff.md,diff.patch,transcript.md}
└── logs/bridge.log
```

- 目录 0700；文件 0600。
- 写入：先写 `<name>.tmp.<rand>`，`fsync`，再 rename 到目标；Windows rename 失败时重试。
- `bridge.lock`：单实例；Unix `flock`，Windows `LockFileEx`。第二个进程 `doctor` 可只读，`sync/daemon` 必须退出码 4。

### 5.2 Delivery / Ack / Live JSON

`delivery`（写入 inbox）：

```json
{
  "schema": "codex-dsh-bridge/delivery/v1",
  "deliveryId": "dlv_7f3a2c9d1e4b6a80",
  "createdAt": "2026-12-04T10:00:00Z",
  "expiresAt": "2026-12-05T10:00:00Z",
  "source": {
    "client": "codex",
    "sessionId": "01a239cd-ec77-7e22-9950-d42e21a13f1c",
    "eventKey": "codex:01a239cd...:turn_123"
  },
  "target": {
    "client": "dsh",
    "sessionId": "session-9a074ff7-aae2-40fe-8530-8dc2b4077e8d",
    "mode": "inject"
  },
  "message": {
    "id": "msg-dlv_7f3a2c9d1e4b6a80",
    "role": "user",
    "content": [{ "type": "text", "text": "[Codex handoff ...]" }],
    "source": { "kind": "codex-bridge" }
  },
  "marker": "<!-- codex-dsh-bridge:v1 delivery=dlv_7f3a2c9d1e4b6a80 origin=codex:01a239cd... sha256=<hex> -->",
  "handoffPath": "/Users/.../.codex-dsh-bridge/packs/<handoffId>/handoff.md",
  "git": {
    "root": "/path/to/repo",
    "branch": "main",
    "head": "406f988b8b8ebfa689b3399ea5b160eae18c7549",
    "dirty": false
  }
}
```

`mode`：`inject`（被动上下文，不唤醒 DSH）、`followup`（主动继续，唤醒 DSH）、`steer`（运行中追加）、`create`（新建 DSH 会话）。MVP 至少实现 `inject` 与 `followup`；`create` 可选。

`ack`（写入 outbox）：

```json
{
  "schema": "codex-dsh-bridge/ack/v1",
  "deliveryId": "dlv_7f3a2c9d1e4b6a80",
  "status": "applied",
  "targetMessageId": "msg-dlv_7f3a2c9d1e4b6a80",
  "error": null,
  "at": "2026-12-04T10:00:05Z"
}
```

`status`：`applied` / `failed` / `expired` / `skipped`。错误码（字符串）：`SESSION_NOT_LIVE`、`INVALID_DELIVERY`、`EXPIRED`、`TARGET_MISMATCH`、`INTERNAL`。

`live.json`（DSH 插件心跳，桥接只读）：

```json
{
  "schema": "codex-dsh-bridge/live/v1",
  "pid": 12345,
  "updatedAt": "2026-12-04T10:00:00Z",
  "sessions": [{ "sessionId": "session-...", "status": "idle", "cwd": "/path/to/repo" }]
}
```

### 5.3 Handoff pack

`packs/<handoffId>/handoff.json`：

```json
{
  "schema": "codex-dsh-handoff/v1",
  "handoffId": "hdl_1730000000_ab12cd34",
  "createdAt": "2026-12-04T10:00:00Z",
  "source": {
    "client": "codex",
    "sessionId": "01a239cd-ec77-7e22-9950-d42e21a13f1c",
    "title": "…",
    "cwd": "/path/to/repo",
    "projectKey": "git:/path/to/repo|git@gitee.com:...",
    "git": {
      "root": "/path/to/repo",
      "origin": "git@...",
      "branch": "main",
      "head": "406f988",
      "dirty": true,
      "diffStat": "3 files changed"
    },
    "cursor": "item_123"
  },
  "target": { "client": "dsh", "sessionId": "session-...", "mode": "inject" },
  "goal": {
    "lastUserIntent": "…",
    "currentObjective": "…",
    "constraints": ["…"]
  },
  "state": {
    "decisions": ["…"],
    "openTasks": ["…"],
    "blockers": ["…"],
    "openQuestions": ["…"]
  },
  "changes": [{ "path": "app/foo.go", "status": "M", "summary": "…" }],
  "verification": [{ "command": "go test ./...", "exitCode": 0, "status": "passed", "outputTail": "ok ..." }],
  "recentTurns": [
    { "role": "user", "text": "…", "at": "2026-12-04T09:50:00Z", "ref": "turn_123" },
    { "role": "assistant", "text": "…", "at": "2026-12-04T09:55:00Z", "ref": "item_456" }
  ],
  "git": {
    "root": "/path/to/repo",
    "origin": "…",
    "branch": "main",
    "baseHead": "406f988",
    "head": "406f988",
    "dirty": true,
    "diffStat": "…",
    "diffRef": "diff.patch"
  },
  "provenance": { "sourceEventIds": ["item_456"], "hashes": ["sha256:..."], "bridgeVersion": "0.1.0" },
  "redactions": 3
}
```

同目录：

- `handoff.md`：人类可读摘要，给 Codex/DSH 模型按需读取。
- `diff.patch`：有界 `git diff`（超限截断并标注）。
- `transcript.md`：最近 N 轮的可读摘要（可选）。
- `source.git` 是源端快照；顶层 `git` 是目标端守卫用的基线（`baseHead` / `head` / `diffRef`），不要混用。

生成规则（MVP，不调用模型）：

- `goal.lastUserIntent`：最近一条真实用户消息（截断到 2 KB）。
- `goal.currentObjective`：最后一条 assistant 最终消息的第一段（截断到 2 KB）。
- `recentTurns`：最近 3 轮 user/assistant；不含工具原文。
- `verification`：最近 20 条命令中匹配测试/构建/lint 的；Codex 用 `exitCode`，DSH 用 `isError` + 文本推断，未知标 `unknown`。
- `changes`：Codex `fileChange` + `git diff --name-status`；DSH 用 Git 快照。
- `state.openTasks`：Codex `plan` item / 最后 turn 未完成；DSH `todo_write` 工具参数（如果有）。
- 所有文本经过 `redact`；`redactions` 计数。

### 5.4 Ledger SQL

```sql
CREATE TABLE IF NOT EXISTS projects (
  project_key TEXT PRIMARY KEY,
  repo_root TEXT,
  origin_url TEXT,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  client TEXT NOT NULL,
  session_id TEXT NOT NULL,
  project_key TEXT,
  cwd TEXT,
  title TEXT,
  git_head TEXT,
  git_branch TEXT,
  live INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT,
  PRIMARY KEY (client, session_id)
);

CREATE TABLE IF NOT EXISTS events (
  event_key TEXT PRIMARY KEY,
  client TEXT NOT NULL,
  session_id TEXT NOT NULL,
  seq INTEGER,
  kind TEXT NOT NULL,
  hash TEXT NOT NULL,
  origin TEXT NOT NULL,            -- human | agent | bridge
  time TEXT,
  payload_json TEXT
);

CREATE TABLE IF NOT EXISTS deliveries (
  delivery_id TEXT PRIMARY KEY,
  event_key TEXT NOT NULL,
  source_client TEXT NOT NULL,
  source_session TEXT NOT NULL,
  target_client TEXT NOT NULL,
  target_session TEXT NOT NULL,
  mode TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  state TEXT NOT NULL,             -- pending | applied | failed | expired | skipped
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  target_message_id TEXT,
  created_at TEXT NOT NULL,
  applied_at TEXT
);

CREATE TABLE IF NOT EXISTS cursors (
  source_client TEXT NOT NULL,
  source_session TEXT NOT NULL,
  target_client TEXT NOT NULL,
  target_session TEXT NOT NULL,
  last_event_key TEXT,
  last_seq INTEGER,
  last_hash TEXT,
  updated_at TEXT,
  PRIMARY KEY (source_client, source_session, target_client, target_session)
);

CREATE TABLE IF NOT EXISTS leases (
  project_key TEXT PRIMARY KEY,
  holder TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
```

- `delivery_id` 确定性生成：`dlv_` + `sha256(event_key|target_client|target_session|mode)` 的前 16 位十六进制（不含时间）。同一输入重复 `deliver` 复用同一条记录；`state=applied` 时直接返回 0。`createdAt` 单独记录时间。
- `events.hash` 是规范化 payload 的 SHA-256；用于防回声。
- 账本 schema 变更要写迁移；MVP 用 `PRAGMA user_version`。

### 5.5 CLI 合同

```text
codex-dsh-bridge doctor [--json]
codex-dsh-bridge export --from codex --thread <id> [--out <dir>] [--json]
codex-dsh-bridge export --from dsh --session <id> [--out <dir>] [--json]
codex-dsh-bridge deliver --to dsh --session <id> --pack <dir> --mode inject|followup [--json]
codex-dsh-bridge deliver --to codex --thread <id> --pack <dir> --mode hook [--json]
codex-dsh-bridge sync --project <path> --direction codex->dsh|dsh->codex --source <id> --target <id> --once
codex-dsh-bridge ledger verify|list [--json]
codex-dsh-bridge hook            # 读取 stdin JSON（Codex hook 输入）
codex-dsh-bridge version
```

退出码：

- `0` 成功；
- `2` 用法/参数错误；
- `3` 前置条件不满足（Git 不一致、目标会话不存在、未安装插件、版本不支持）；
- `4` 临时失败（锁占用、mailbox 忙、可重试）；
- `5` 内部错误/数据损坏。

`doctor` 必须报告：

- bridge 版本、Go 版本、OS/arch；
- `CODEX_HOME` / `DSH_HOME` / bridge home；
- Codex CLI 版本、`codex app-server` 能否启动（`initialize` 返回 `userAgent`/`codexHome`）；
- DSH 插件心跳（`live.json`）与 DSH 会话格式版本（抽样 header）；
- Codex 插件安装/信任状态（能读到就报，读不到标 `unknown`）；
- Git 状态；
- 账本 schema 版本；
- 单实例锁状态。

---

## 6. Codex adapter

### 6.1 连接

```text
spawn: codex app-server --listen stdio://
send:  {"id":1,"method":"initialize","params":{"clientInfo":{"name":"codex-dsh-bridge","version":"..."},"capabilities":{"experimentalApi":false}}}
send:  {"method":"initialized","params":{}}
```

- 一行一个 JSON-RPC；stdout 只读协议，日志写 stderr/文件。
- `initialize` 响应含 `userAgent`、`codexHome`、`platformFamily`、`platformOs`；记录到 `doctor`。
- 每次 `export` 可以起一个短生命周期 app-server；MVP 不做长连接。
- 任何请求超时 20s；app-server 退出则返回退出码 4。

### 6.2 读取

```text
thread/list       {limit, cwd, archived:false, sortKey:"updated_at", sortDirection:"desc", sourceKinds:["cli","vscode","exec","appServer"]}
thread/read       {threadId}                       # 不加载、不 resume
thread/turns/list {threadId, limit, sortDirection:"desc", itemsView:"summary"}
thread/items/list {threadId, turnId?, cursor?, limit, sortDirection:"asc"}
```

- 默认 `sourceKinds` 只有 `cli`/`vscode`；桥接自己创建的 thread 可能是 `appServer`/`exec`，枚举时显式带上。
- `thread/read` 只做元数据；paginated thread 不要用 `includeTurns:true`。
- 每个 turn 用 `thread/items/list` 拿 items；`nextCursor` 为 `null` 结束。
- 归一化 item：
  - `userMessage` → `kind=user`
  - `agentMessage` → `kind=assistant`
  - `reasoning` → `kind=reasoning`（只保留 `summary`；`encrypted_content` 丢弃）
  - `commandExecution` → `kind=tool_result` + `command`、`exitCode`、`aggregatedOutput`、`status`
  - `fileChange` → `kind=file_change` + `changes`
  - `mcpToolCall`/`dynamicToolCall` → `kind=tool_call`
  - `contextCompaction` → `kind=compaction`
- 降级：rollout JSONL 只读；`session_meta` 取 `session_id/cwd/git/cli_version`；`response_item` 取 call/output；`.zst` 用 `zstd` 解压。格式不稳定，`doctor` 标注“降级模式”。
- 如果 `thread/items/list` 返回 unsupported（legacy thread），降级：`thread/read {includeTurns:true}`（会发 `deprecationNotice`）或 rollout；MVP 不为此造新历史。

### 6.3 写入（MVP）

**只走 Codex 插件 hooks，不通过 app-server 写。**

- `Stop` hook 写 outbox 请求（不是直接写消息）。
- `SessionStart` / `UserPromptSubmit` hook 读 inbox，输出 `additionalContext`。
- 不实现 `thread/queue/add` / `thread/inject_items` 的 MVP 写入；它们是 v0.2 的快速路径，且需要处理线程锁。

### 6.4 Codex 插件包

本地 marketplace 根：

```text
plugin/codex/
├── .agents/plugins/marketplace.json
└── plugins/codex-dsh-bridge/
    ├── .codex-plugin/plugin.json
    ├── hooks/hooks.json
    ├── bin/
    │   ├── darwin-universal/codex-dsh-hook
    │   ├── windows-amd64/codex-dsh-hook.exe
    │   ├── run-hook.sh
    │   └── run-hook.cmd
    └── skills/ (可选)
```

`marketplace.json`：

```json
{
  "name": "codex-dsh-bridge-local",
  "interface": { "displayName": "AgentBridge" },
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

`plugin.json`：

```json
{
  "name": "codex-dsh-bridge",
  "version": "0.1.0",
  "description": "Hand off context between Codex and DeepSeek Harness.",
  "hooks": "./hooks/hooks.json",
  "interface": {
    "displayName": "AgentBridge",
    "shortDescription": "Hand off context between Codex and DeepSeek Harness",
    "longDescription": "…",
    "category": "Developer Tools",
    "capabilities": ["Read", "Write"]
  }
}
```

`hooks/hooks.json`：

```json
{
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

启动器：

```sh
#!/bin/sh
set -eu
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
chmod +x "$DIR/darwin-universal/codex-dsh-hook" 2>/dev/null || true
exec "$DIR/darwin-universal/codex-dsh-hook" hook
```

```bat
@echo off
"%~dp0windows-amd64\codex-dsh-hook.exe" hook
```

注意：

- `PLUGIN_ROOT` 由 Codex 注入；`PLUGIN_DATA` 可写日志。
- 如果 POC 发现平台不展开环境变量，改用安装器写绝对路径启动器；不要改用户 `hooks.json`。
- hooks 安装后必须由用户在 Codex 里 Review/trust；插件不能绕过。
- 不覆盖 `~/.codex/hooks.json`。

### 6.5 Hook 行为

输入（stdin，JSON）：

```json
{
  "session_id": "…",
  "transcript_path": "…",
  "cwd": "/path/to/repo",
  "hook_event_name": "SessionStart",
  "model": "…",
  "source": "resume",
  "turn_id": "…",
  "prompt": "…",
  "last_assistant_message": "…"
}
```

- `SessionStart` / `UserPromptSubmit`：
  1. 读 `inbox/codex/<session_id>/`；如果为空，按 `cwd` 查 `state/codex-hooks.json` 的映射兜底。
  2. 忽略过期/已应用的 delivery。
  3. 最多取 1 条（避免上下文爆炸）。
  4. stdout 输出：

     ```json
     {
       "hookSpecificOutput": {
         "hookEventName": "SessionStart",
         "additionalContext": "<摘要 + handoff.md 绝对路径 + marker>"
       }
     }
     ```

  5. 写 `outbox/codex/<session_id>/<deliveryId>.ack.json`（`applied`），并把 inbox 文件移到 `inbox/codex/_applied/`。
  6. 无待处理时输出 `{}`。

- `Stop`：
  1. 读 stdin，写 `outbox/codex/<session_id>/<turn_id>.json`，schema：

     ```json
     {
       "schema": "codex-dsh-bridge/codex-stop/v1",
       "sessionId": "…",
       "turnId": "…",
       "cwd": "…",
       "transcriptPath": "…",
       "lastAssistantMessage": "…",
       "at": "…"
     }
     ```

  2. stdout 输出 `{}`（`Stop` 期望 JSON；不要输出纯文本）。
  3. `async: true`，失败只写日志，不影响 Codex。

- 任何异常：输出 `{}`，退出 0（不要阻塞用户）；错误写 `PLUGIN_DATA` 或 bridge logs。

`additionalContext` 模板（不超过 4k token）：

```text
[Codex × DSH handoff <handoffId>]
Source: DSH session <id>, <time>
Project: <cwd> | branch <branch> | HEAD <short>
Goal: <one line>
Open tasks: <up to 3>
Changes: <up to 5>
Verification: <up to 3>
Full handoff: <absolute path to handoff.md>
<!-- codex-dsh-bridge:v1 delivery=<id> origin=dsh:<session> sha256=<hash> -->
```

---

## 7. DSH adapter

### 7.1 插件包

```text
plugin/dsh/
├── package.json
├── cordis.patch.yml
├── index.js
├── locale/en.json
├── locale/zh.json
├── icon.svg
└── docs/DETAIL.md
```

`package.json`：

```json
{
  "name": "dsh-bridge-host",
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
      name: 'dsh-bridge-host'
      config:
        mailboxDir: '~/.codex-dsh-bridge'
        pollMs: 1000
```

`locale/en.json` / `locale/zh.json` 至少包含 `{"meta":{"title":"…","description":"…"}}`，否则插件管理页没有可读元数据。

`index.js` 必须：

- `export const inject = ['agents', 'sessions']`；`sessionQuery` 用 `ctx.get('sessionQuery')` 可选获取。
- `export function apply(ctx, config)`：
  - 创建/校验 mailbox 目录。
  - 用 `fs.watch` + 轮询兜底监听 `inbox/dsh/`。
  - 逐文件处理；原子移动到 `processing/`；执行后写 ack 到 `outbox/dsh/<sessionId>/`。
  - `ctx.effect(() => () => watcher.close())` 清理。
  - 心跳：每 5s 写 `state/live.json`（`ctx.agents.list()`，用 `agent.session.id`、`agent.status`；cwd 能从 `ctx.sessionQuery` 取就取，取不到省略）。
- 不要引入 npm 依赖；只用 `fs`、`path`、`os`、`crypto`。
- 不要监听网络端口、不要执行 shell、不要写会话文件。

### 7.2 读取

```ts
const list = await ctx.sessionQuery.listSessions();
const snapshot = await ctx.sessionQuery.readSession(sessionId);
const surface = await ctx.sessionQuery.readSurface(sessionId);
```

- `readSession` 返回 `{ session, inheritedEventCount, events }`；按 `seq` 排序。
- 读不到 `sessionQuery` 时，MVP 允许降级读 `~/.dsh/sessions/.../session.v4.jsonl.zstd`（桥接侧实现，不在插件里）。
- 不写会话文件；不调用 `session.append` 作为导入手段（MVP 不需要）。

### 7.3 写入

```ts
const agent = ctx.agents.get(sessionId); // 只返回 live agent
if (!agent) throw new Error('SESSION_NOT_LIVE');

agent.inject({
  id: message.id,
  role: 'user',
  content: message.content,
  source: { kind: 'codex-bridge' },
});

agent.followup({
  id: message.id,
  role: 'user',
  content: message.content,
  source: { kind: 'codex-bridge' },
});
```

- `inject`：被动上下文，不唤醒；可能挂到下一次 followup/steer。
- `followup`：主动继续，唤醒并单独开 turn。
- `steer`：运行中追加；MVP 可选。
- `message.id` 用 `msg-<deliveryId>`；若 DSH 拒绝重复 ID，查账本/ack 后再决定，不要盲目重试。
- `source.kind` 用 `codex-bridge`；消息文本带 marker。
- 非活会话：MVP 直接 ack `SESSION_NOT_LIVE`，不要 `resume`。
- `create` 模式（可选）：`ctx.agents.create({ sessionId, meta: { cwd }, agentOptions })`，再 `followup`；`agentOptions` 从插件配置/宿主默认模型取，否则报错。

### 7.4 安装

- DSH Desktop → Plugins → Add plugin（本地目录）→ 选 `plugin/dsh`。
- 或 `plugin_manager` 的 `install_bundle`。
- 安装后新会话/重启；`bridge doctor` 应能看到 `live.json`。
- 不手改 `~/.dsh/profiles/desktop/cordis.patch.yml`。

---

## 8. 同步策略

### 8.1 项目身份

```text
project_key =
  git:<realpath(repo_root)>|<normalize(origin_url)>
  dir:<realpath(cwd)>            # 非 Git
```

- 不要只用 `cwd` 字符串；同一仓库可能在多个路径（本机实测有 `Documents/Project/personal-flow` 与 `Documents/ChatGPT/personal-flow`）。
- 旧路径/旧 thread 没有 git 元数据时标记 `unmapped`，不自动同步；`config.json` 允许显式 alias。
- 目标端项目必须与源端 `project_key` 一致；不一致退出码 3。

### 8.2 Git 守卫

每次 `deliver` 前：

```bash
git -C <root> rev-parse --show-toplevel
git -C <root> remote get-url origin
git -C <root> rev-parse --abbrev-ref HEAD
git -C <root> rev-parse HEAD
git -C <root> status --porcelain=v1
git -C <root> diff --name-status
```

- 目标 HEAD 必须等于 pack 的 `git.head`（同基线）或 `git.baseHead`（目标落后，允许但提示“先同步”）；否则退出码 3。
- 两边 changed files 有交集且都 dirty → 退出码 3，生成 `conflict.json`。
- 允许 dirty，但必须把 diff 放进 pack；绝不自动 stash/checkout/merge。
- 可选：`thread/metadata/update` 写回 Codex `gitInfo`（不放在 MVP）。

### 8.3 游标与增量

- DSH：`lastSeq`；`seq > lastSeq` 的事件才进入新 pack。
- Codex：`lastItemId` + `lastTurnId`；MVP 可以每次全量读 items，用账本 `event_key` 去重，再更新游标；v0.2 再用 `thread/items/list` 的 cursor 做真正分页增量。
- 压缩：Codex `contextCompaction`、DSH surface replace 只更新基线，不重放历史。
- 每次 `export` 生成 `handoffId`；同源同游标重复 export 复用（幂等）。

### 8.4 幂等与防循环

- `deliveryId` 确定性；`state=applied` 时 `deliver` 返回 0，不重复写。
- Codex 侧 marker + `inbox/_applied/`；DSH 侧 `source.kind=codex-bridge` + marker。
- 账本 `events.origin=bridge`；同步时跳过 `origin=bridge` 且文本含 marker/hash 的事件。
- 反向同步前检查 `deliveries` 是否有未 ack 的同源 delivery；有则等待/退出码 4。
- 项目级 `leases` 表：同一项目同一时间只允许一个方向的 `sync`；TTL 60s，崩溃自动过期。

### 8.5 脱敏

在写 pack 前：

- 匹配并替换：`sk-[A-Za-z0-9]{16,}`、`ghp_[A-Za-z0-9]{20,}`、`AKIA[0-9A-Z]{16}`、`Bearer\s+[A-Za-z0-9._-]+`、`password\s*=\s*\S+`、私钥块 `-----BEGIN .* PRIVATE KEY-----`。
- 环境变量值：只对名称含 `TOKEN/SECRET/KEY/PASSWORD` 的变量做替换。
- 替换为 `[REDACTED:<kind>]`；`handoff.json.redactions` 计数。
- 日志不打印原始消息；只打印 ID/长度/状态。

---

## 9. macOS / Windows 要求

- Go 交叉编译：`CGO_ENABLED=0`；macOS universal（`lipo`），Windows x64。
- 路径：`os.UserHomeDir()`；尊重 `CODEX_HOME`、`DSH_HOME`；Windows 用 `%USERPROFILE%` 兜底。
- 文件锁：`gofrs/flock`；Windows 用 `LockFileEx`；DSH 插件不抢会话锁。
- 原子写：临时文件 + rename；Windows rename 失败重试；不要长时间持有打开句柄。
- Codex hook：`command`（macOS `/bin/sh -c` + `$PLUGIN_ROOT`）/ `commandWindows`（`cmd /c` + `%PLUGIN_ROOT%`）；启动器 `%~dp0` 兜底；macOS 启动器 `chmod +x`。
- 常驻：MVP 不做服务；文档写清 LaunchAgent / Task Scheduler 的后续方案。
- 签名：MVP 可先不签；发布前 macOS `codesign`+`notarytool`，Windows `signtool`；文档标注 Gatekeeper/SmartScreen 提示。
- 编码：全部 UTF-8；Windows 脚本不含 BOM；JSON 不用 CRLF 特殊处理。
- 长路径：桥接目录短；插件路径如遇 260 限制，Windows 用 `\\?\` 兜底。
- CI：macOS + Windows 两个 runner 至少跑 `go test ./...` 和 `go build`；JS 用 `node --check`。

---

## 10. 里程碑

前置：Go 1.24+、Node 20+（只用于 `node --check` / `node --test`）、Git、Codex CLI、DSH Desktop；DSH 插件不需要 npm 依赖，不要引入构建链。Windows 验证需要 Windows 机器/runner。

### M0 — 仓库骨架（0.5 天）

- `git init`；`go.mod`；复制 `docs/`；`.gitignore`；CI 骨架。
- `cmd/codex-dsh-bridge` 子命令解析（`doctor/export/deliver/sync/hook/version` 占位）。
- `doctor --json` 输出版本/OS/路径。
- **验收**：`go build ./...`、`go test ./...` 通过；`bridge doctor --json` 有结构化输出。

### M1 — 只读（2–3 天）

- `internal/appserver`：spawn、initialize、读 `thread/*`。
- `internal/codexread`：turn/item 归一化；rollout 降级。
- `internal/dshread`：v4 zstd 解析（多帧；先验证 `klauspost` 行为，不行就按 frame 切分或调用 `zstd` CLI）。
- `internal/handoff`、`gitguard`、`redact`。
- `export --from codex/dsh` 输出 pack。
- **验收**：对真实会话导出 `handoff.json/md`；`handoff.json` 通过内置 schema 校验；不写任何客户端数据。

### M2 — 双向投递（3–4 天）

- `internal/mailbox`：delivery/ack 原子读写。
- `internal/ledger`：SQLite 表 + 迁移。
- `plugin/codex`：marketplace/plugin/hooks/launchers；`hook` 子命令。
- `plugin/dsh`：watcher + `inject`/`followup` + ack + heartbeat。
- `deliver --to codex --mode hook` / `--to dsh --mode inject|followup`。
- **验收**：Codex `Stop` → DSH 插件注入；DSH 导出 → Codex `SessionStart` 注入；ack 可见；无重复。

### M3 — 加固（3–4 天）

- 幂等/防循环/租约/冲突；`sync --once`；`ledger verify`。
- Git 守卫；过期 delivery；重试退避。
- 测试：重复投递、回声、HEAD 不一致、脏工作区、路径带空格。
- **验收**：重复 `deliver` 不产生第二条消息；反向同步不回传；Git 不一致退出码 3。

### M4 — 打包（2–3 天）

- `scripts/build.sh` / `build.ps1` / `package.sh`；本地 marketplace 打包；DSH 插件打包。
- macOS universal + Windows x64；CI 双平台。
- 安装/升级/卸载文档。
- **验收**：macOS/Windows 各一次端到端；卸载不删会话；`doctor` 全绿。

总计约 2–3 周（单人）。

---

## 11. 测试计划

- Go 单测：
  - app-server JSON-RPC 编解码 + fake server；
  - Codex item 归一化（每个类型至少 1 个 fixture）；
  - DSH v4 解析（多帧、torn tail、版本不符拒绝）；
  - handoff 生成/脱敏/Git key；
  - mailbox 原子写、过期、重复；
  - ledger 幂等/游标/租约；
  - 退出码。
- JS 单测（`node --test`，mock ctx）：
  - delivery 校验、ack、heartbeat；
  - live/非 live；
  - 重复 delivery；
  - Windows 路径（`path.win32` 模拟）。
- 集成：
  - fake app-server + 临时 bridge home；
  - fake DSH 插件（Node）读 inbox 写 ack；
  - 不调用真实模型。
- 手工：
  - 真实 Codex/DSH 各一次；记录版本、路径、结果。
- CI：macOS + Windows；`go vet`；`gofmt -l`；`node --check`。

---

## 12. Definition of Done（MVP）

- 三个产物可独立安装/卸载。
- `bridge doctor` 在 macOS 和 Windows 都能给出可用结论。
- Codex 插件安装后 hooks 被信任，`SessionStart`/`UserPromptSubmit` 能注入 handoff 摘要。
- DSH 插件能对活会话 `inject`/`followup`，ack 正确。
- 重复投递不重复；反向不回声。
- Git HEAD/分支不一致时拒绝自动投递，不修改工作区。
- 不写 Codex/DSH 数据库/会话文件；不覆盖 `hooks.json`；不改 DSH profile。
- 原有 Codex hooks、DSH 插件、配置不受影响。
- 文档包含安装、升级、卸载、排障、POC 结论。

---

## 13. 阻塞项与待验证（先做 POC，再全面开发）

按顺序验证；任何一项失败，先报告，不要用改数据库/改会话文件绕过：

1. **Codex 本地 marketplace 安装**：`codex plugin marketplace add <path>` + `codex plugin add codex-dsh-bridge@...` 在 macOS 和 Windows 可用；Desktop 插件页能显示；hooks 能 review/trust。
2. **Windows `PLUGIN_ROOT`**：`commandWindows` 中 `%PLUGIN_ROOT%` 是否展开；不展开则改用安装器写绝对路径启动器。
3. **DSH 插件安装**：macOS/Windows 的 Plugins > Add plugin 能装本地目录；`apply` 能收到 `ctx.agents`；`fs.watch` 在 Windows 可靠（不行就轮询）。
4. **Codex app-server**：`initialize` + `thread/read` + `thread/turns/list` + `thread/items/list` 在目标版本可用；版本不符时 `doctor` 报错。
5. **Go zstd 多帧**：`klauspost/compress/zstd` 对 DSH 文件是否一次解出全部帧；不行就按 frame 切分或调用系统 `zstd`（Windows 需自带/内置方案）。
6. **签名证书**：macOS Developer ID / Windows Authenticode 是否有；没有则 MVP 先未签名本地使用。

如果 Codex 发现某个公开接口的实际行为与 `docs/plan.md` 不一致：以实测为准，更新文档，不要静默改架构；能降级就降级并标注，不能降级就停下来报告。

---

## 14. 常用命令

```bash
# 构建
go build -o dist/codex-dsh-bridge ./cmd/codex-dsh-bridge
go test ./...

# 生成 Codex app-server schema（版本相关）
codex app-server generate-json-schema --out ./internal/appserver/schema --experimental

# 安装 Codex 插件（macOS/Linux）
codex plugin marketplace add ./plugin/codex
codex plugin add codex-dsh-bridge@codex-dsh-bridge-local

# 安装 Codex 插件（Windows PowerShell）
codex plugin marketplace add .\plugin\codex
codex plugin add codex-dsh-bridge@codex-dsh-bridge-local

# 诊断
./dist/codex-dsh-bridge doctor --json

# 导出/投递
./dist/codex-dsh-bridge export --from codex --thread <id>
./dist/codex-dsh-bridge deliver --to dsh --session <session-id> --pack <pack-dir> --mode inject
```

参考：

- `docs/plan.md`：三产物、Go vs Rust、Codex 插件封装、跨平台矩阵、发布流水线。
- `docs/research.md`：本机版本、Codex app-server 方法、DSH 会话格式、实测证据。
- Codex App Server: <https://learn.chatgpt.com/docs/app-server>
- Codex Hooks: <https://learn.chatgpt.com/docs/hooks>
- Codex CLI: <https://learn.chatgpt.com/docs/codex/cli>
- DSH 源码/文档：`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/` 内的包 README。

---

## 15. 最后提醒

- 本任务与工作区根目录的 `AGENTS.md`（国企职场内容）无关；不要修改它，也不要把它的规则套到本任务。
- 不要重新调研“要不要用 Go / 要不要插件”；这些已定。
- 先做 POC，再铺量；每个里程碑结束跑一次 `doctor` 和单测。
- 任何涉及删除、覆盖用户配置、改写会话的操作，一律不做；宁可停下来报告。
