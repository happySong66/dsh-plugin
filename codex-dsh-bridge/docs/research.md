# Codex × DeepSeek Harness 双向上下文桥接：技术调研与架构方案

> 此处保留早期 macOS 调研。当前个人版范围和 Windows 探针结果见 [CODEX_HANDOFF.md](../CODEX_HANDOFF.md)。
>
> 调研时间：2026-12-03
>
> 调研对象：本机实际安装的 Codex（CLI + Desktop）与 DeepSeek Harness（DSH 0.2.2-rc.5）
>
> 调研范围：只读检查、公开接口验证、会话格式分析；未修改代码、未安装依赖、未迁移数据、未改动任何会话或配置。

---

## 0. 结论先行

1. **两边都没有“跨客户端会话导入/同步”的现成功能。** Codex 有 `externalAgentConfig/import`，支持从部分外部 agent 迁移配置、技能、hooks、会话等，但迁移目标是 Codex，公开资料未提供 DSH 来源；DSH 有 DeepSeek 网页聊天导出导入，但只认 `deepseek_data-*.zip`。两个格式互不兼容，不能靠“复制会话文件”打通。
2. **Codex 侧的公开程序化接口最完整。** `codex app-server` 是官方 JSON-RPC 协议，能按 thread/turn/item 读取历史，能 `thread/inject_items` 向模型可见历史注入上下文，能 `thread/queue/add` 加用户消息，能 `turn/start` 起新回合。`thread/read` 不 resume、不订阅，适合桥接读取；写入则受“会话是否已被另一个进程加载”的锁约束。
3. **DSH 侧没有一个“外部进程向桌面端活会话追加消息”的公开接口。** 它的 SDK/headless/ACP 都能 resume + prompt，但会明确拒绝“occupied”的会话，而且持久化后端对每个会话有 `flock` 单写者约束。真正安全、官方的追加方式，是在 DSH Host 进程内安装一个插件，用 `ctx.agents.get(id)` 拿到活 Agent，再调用 `agent.inject()` / `agent.followup()`。这属于 DSH 公开插件 API，不是改数据库。
4. **因此推荐“读用公开协议/只读解析，写用两边各自的进程内扩展点”**：
   - Codex 读：`codex app-server` 的 `thread/read` + `thread/turns/list` + `thread/items/list`；rollout JSONL 只做降级。
   - Codex 写：优先用 Codex Hooks 的 `SessionStart` / `UserPromptSubmit` 返回 `additionalContext`（在 Codex 进程内，无锁冲突）；需要立即推送时再用 app-server 的 `thread/queue/add`。
   - DSH 读：DSH 插件内用 `ctx.sessionQuery.readSession()`；外部只读用 `session.v4.jsonl.zstd` 解析。
   - DSH 写：DSH 插件内用 `ctx.agents` 的 `inject` / `followup`；新建会话用 `ctx.agents.create()`。
5. **不要做“全量消息镜像”。** 两边的事件模型、reasoning 加密、工具结果结构、压缩策略都不同，镜像会带来循环同步、token 爆炸和上下文污染。推荐以“交接包（handoff pack）+ 增量游标 + 投递账本”为核心：只传用户意图、决策、变更、验证结果、未完成任务和 Git 状态，原始事件保留引用。
6. **同一项目的工作目录/Git 一致性必须单独做一层。** 本机实测就有同一仓库两个路径的历史（`Documents/Project/personal-flow` 14 个 thread，`Documents/ChatGPT/personal-flow` 12 个 thread，后者已不是 Git 仓库），不能只按 `cwd` 相等来配对。项目身份应以“Git 仓库根 + origin + 分支/HEAD”为主键，`cwd` 只是线索。

---

## 1. 实测环境与版本

### 1.1 Codex

| 项目                       | 实测值                                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| CLI 路径                   | `~/.nvm/versions/node/v24.21.0/bin/codex` → npm `@openai/codex`                                                   |
| CLI 版本                   | `codex-cli 0.172.0`                                                                                               |
| Desktop                    | `/Applications/ChatGPT.app`，版本 `26.1123.92249`                                                                 |
| Desktop 实际写入的线程版本 | 最新 rollout 的 `session_meta.cli_version` 为 `0.173.0-alpha.4.1`，`originator` 为 `Codex Desktop`                |
| CODEX_HOME                 | `~/.codex`（未设置 `CODEX_HOME` 环境变量）                                                                        |
| 活跃 rollout               | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`，本机 12 个，约 24 MB                                              |
| 归档 rollout               | `~/.codex/archived_sessions/*.jsonl[.zst]`，本机 16 个，约 25 MB                                                  |
| 线程元数据                 | `~/.codex/state_5.sqlite` 的 `threads` 表，本机 29 个 thread，全部 `history_mode = paginated`                     |
| 分页历史                   | `~/.codex/thread_history_1.sqlite`，约 18 MB，含 `thread_turns`、`thread_items` 等表                              |
| 轻量索引                   | `~/.codex/session_index.jsonl`（`id`、`thread_name`、`updated_at`）                                               |
| 线程写锁                   | `~/.codex/thread-writer-locks/`，观察到 `thread-id.lock` 与 `.coordination.lock`；Desktop 活跃时会持有/更新对应锁 |
| IPC socket                 | `~/.codex/ipc/ipc.sock`（存在，但本次未连接/未探测其协议）                                                        |

关键发现：

- **CLI 与 Desktop 版本不一致**：CLI 是稳定版 0.172.0，Desktop 内部写入版本是 0.173.0-alpha.4.1。桥接工具如果自己启动 `codex app-server`，用的是 0.172.0 的协议；Desktop 可能已经写入了 0.173 的新字段。必须把“版本探测 + 协议能力探测”做进设计。
- 29 个 thread 全部是 `paginated` 历史模式。官方文档明确：对 paginated thread，`thread/read` 的 `includeTurns: true` 已弃用，应该用 `thread/turns/list` + `thread/items/list` 分页读取。
- `state_5.sqlite` 的 `threads` 表本身保存了 `rollout_path`、`cwd`、`git_sha`、`git_branch`、`git_origin_url`、`history_mode`、`title`、`source` 等字段。它是很好的“发现/对照”来源，但桥接工具不应依赖它做写入。

### 1.2 DeepSeek Harness（DSH）

| 项目         | 实测值                                                                   |
| ------------ | ------------------------------------------------------------------------ |
| 安装形态     | `/Applications/DeepSeek Harness.app`（Electron，资源在 `app.asar`）      |
| DSH 版本     | `@deepseek-ai/dsh` `0.2.2-rc.5`                                          |
| CLI 入口     | `app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js`；`dsh` 不在 PATH |
| DSH_HOME     | `~/.dsh`                                                                 |
| 当前 profile | `desktop`（由 Electron 独占管理，CLI 直接 `--profile desktop` 会被拒绝） |
| 会话目录     | `~/.dsh/sessions/<编码后的 cwd>/<session-id>/`                           |
| 会话文件     | `session.v4.jsonl.zstd`，本机 27 个会话，全部 v4，约 20 MB               |
| 单写者锁     | 每个会话目录下 `session.lock`（`flock`）                                 |
| 工作区注册表 | `~/.dsh/storages/workspace.json`（内部存储文件，只读可参考，不应写）     |
| Python SDK   | 未安装（`deepseek_harness` 导入失败）                                    |
| 已装 profile | 只有 `desktop`；`acp`、`headless`、`sdk` 等模板未初始化                  |

关键发现：

- DSH 的桌面 profile 由 Electron 管理，CLI 不能再 `--profile desktop --dump-config`（实测报 `profile "desktop" is managed exclusively by the Electron application`）。所以“改 DSH 配置”的正规路径是 GUI 插件管理或 `plugin_manager` 工具，不是手改 profile。
- 会话是**事件溯源日志**：一行 header + 每行一个事件，事件有单调 `seq`。文件是**多个独立 zstd frame 拼接**（header 一帧，之后每个写入批次一帧）。
- 27 个会话全部 `version: 4`，但 DSH 自带 v0→v4 迁移链；外部解析器必须检查 `version`，不能假设永远是 4。
- DSH 的活会话写入有 `flock` 单写者约束；SDK 的 `session/resume` 文档也明确“occupied sessions reject”。这意味着外部进程不能安全地向桌面端正在使用的会话追加消息。

### 1.3 两边能力总览

| 能力                   | Codex                                                                                             | DSH                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 读取历史               | `codex app-server`：`thread/read`、`thread/turns/list`、`thread/items/list`；rollout JSONL 可降级 | 插件 `ctx.sessionQuery`；外部只读解析 `session.v4.jsonl.zstd`                           |
| 读取工具调用/结果      | item：`commandExecution`、`fileChange`、`mcpToolCall`、`functionCallOutput` 等                    | 事件：`tool/call` + `tool/result`（`isError`）                                          |
| 会话 ID                | `thread.id`（UUIDv7）；`sessionId` 表示同一 session tree                                          | `session-<uuid>`；header 内 `id`                                                        |
| 新建会话               | `thread/start`；`thread/fork`；`codex exec`                                                       | `ctx.agents.create` / `ctx.sessions.create`；SDK/ACP/headless 也可                      |
| 向现有会话追加用户消息 | `thread/queue/add`（有 `clientUserMessageId`）、`turn/start`；CLI 对应 `codex queue`              | 插件 `agent.followup` / `steer`；SDK `session/resume` + `session/query`（活会话会被拒） |
| 被动注入上下文         | `thread/inject_items`（需已加载 thread）                                                          | 插件 `agent.inject`（不唤醒 driver）                                                    |
| 实时事件               | app-server notifications：`item/*`、`turn/*` 等                                                   | 插件事件 `session/event`；SDK `session.event`                                           |
| 外部进程写活会话       | 受 thread 写锁影响；`queue/add` 相对安全                                                          | 明确不允许；必须进程内插件                                                              |
| 通用会话导入           | `externalAgentConfig/import`（来源由 Codex 支持列表决定，未见 DSH）                               | 仅 DeepSeek 网页 ZIP；通用导入需自建插件                                                |
| 本地文件只读解析       | 可以，但 rollout 格式官方明确“不是稳定接口”                                                       | 可以，v4 格式有文档和迁移包                                                             |

---

## 2. 双方会话机制的实际分析

### 2.1 Codex：thread / turn / item 三层模型

Codex 的核心抽象是：

- **Thread**：一段对话，ID 为 `thread.id`（UUIDv7）。`sessionId` 表示同一 session tree 的根；fork 出来的 thread 保留根的 `sessionId`。
- **Turn**：一次用户请求及其后续 agent 工作，含 items 和状态（`completed` / `interrupted` / `failed` / `inProgress`）。
- **Item**：最小单位，20 种类型，包括：
  `userMessage`、`hookPrompt`、`agentMessage`、`plan`、`reasoning`、`commandExecution`、`fileChange`、`mcpToolCall`、`functionCallOutput`、`dynamicToolCall`、`collabAgentToolCall`、`subAgentActivity`、`webSearch`、`imageView`、`sleep`、`imageGeneration`、`enteredReviewMode`、`exitedReviewMode`、`contextCompaction` 等。

官方文档给出的读取姿势：

- `thread/read`：只读存储的 thread 元数据，**不 resume、不订阅事件**。返回 `thread`（含 `cwd`、`gitInfo`、`status`、`historyMode`、`source`、`preview` 等）。
- `thread/turns/list`：分页读 turn，`itemsView` 可选 `notLoaded` / `summary` / `full`，默认 `summary`。
- `thread/items/list`：分页读 item，可按 `turnId` 过滤；结果含 `turnId`、`item`、`startedAtMs` / `completedAtMs`。
- 对 paginated thread，`thread/read` 的 `includeTurns: true` 已弃用，并会发 `deprecationNotice`。

tool call / 执行结果的字段（从本机生成的 v2 JSON Schema 确认）：

- `commandExecution`：`command`、`cwd`、`status`、`exitCode`、`aggregatedOutput`、`durationMs`、`commandActions`。
- `fileChange`：`changes`、`status`（`inProgress` / `completed` / `failed` / `declined`）。
- `mcpToolCall` / `dynamicToolCall`：工具名、参数、结果。
- `reasoning`：`summary` + `encrypted_content`。**加密 reasoning 不能跨客户端传输**，只能丢或只传 summary。
- `contextCompaction`：压缩事件。

### 2.2 Codex 的持久化布局

本机实际结构：

```text
~/.codex/
├── sessions/2026/12/03/rollout-2026-12-03T10-48-46-<uuid>.jsonl   # 活跃线程
├── archived_sessions/rollout-*.jsonl[.zst]                         # 归档线程
├── session_index.jsonl                                            # 轻量索引
├── state_5.sqlite                                                 # threads 元数据
├── thread_history_1.sqlite                                        # 分页历史（thread_turns/thread_items）
├── thread-writer-locks/                                           # 线程写锁
├── hooks.json                                                     # 用户级 hooks
└── config.toml
```

rollout JSONL 的每条记录是：

```json
{"timestamp":"...","ordinal":210,"type":"session_meta","payload":{...}}
```

本机最新 rollout 的记录类型分布：

| type                 | 说明                                                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `session_meta`       | 会话头：`session_id`、`cwd`、`cli_version`、`originator`、`git`（branch/sha/repository_url）、`history_mode`、`base_instructions` |
| `event_msg`          | 事件：`item_completed`、`task_started`、`task_complete`、`token_count`、`thread_settings_applied` 等                              |
| `response_item`      | Responses API 项：`message`、`reasoning`、`function_call`、`custom_tool_call`、`function_call_output`、`custom_tool_call_output`  |
| `token_usage_record` | token 用量                                                                                                                        |
| `turn_context`       | 每 turn 的 cwd、model、approval、sandbox 等                                                                                       |
| `world_state`        | AGENTS.md、environments、filesystem roots 等                                                                                      |
| `compacted`          | 压缩结果：`replacement_history` 等                                                                                                |

**重要限制**：Codex 官方 hooks 文档明确说 `transcript_path` 指向的聊天记录“格式不是稳定接口，可能变化”。所以 rollout 只适合做**只读降级/诊断**，正式读取用 app-server。

另外，`state_5.sqlite` 的 `threads` 表可以只读查询，用于项目发现和对照；但桥接工具不应写它。实测本机：

- 29 个 thread 全部 `paginated`。
- `Documents/Project/personal-flow` 14 个，`git_origin_url = git@gitee.com:<owner>/personal-flow.git`。
- `Documents/ChatGPT/personal-flow` 12 个，`git_origin_url` 为空，且该目录现在已不是 Git 仓库。
- 这说明：**历史 thread 可能没有 git 元数据，且 cwd 可能已失效**；项目配对必须有“显式映射/兜底”策略，不能自动按路径合并。

### 2.3 DSH：事件溯源 Session 日志

DSH 的会话是一个 append-only 事件日志：

```text
~/.dsh/sessions/<workspace 路径编码>/
  session-9a074ff7-aae2-40fe-8530-8dc2b4077e8d/
    session.lock
    session.v4.jsonl.zstd
```

文件第一行是 header（在第一个 zstd frame 内）：

```json
{
  "type": "session",
  "version": 4,
  "id": "session-2e3dcb10-...",
  "createdAt": 1796282626223,
  "cwd": "~/Documents/deepseek-harness/default-workspace",
  "isSeeded": false,
  "delegationDepth": 0,
  "agentPreset": "standard"
}
```

之后每行是一个事件：

```json
{
  "type": "user/message",
  "seq": 16,
  "time": 1796276138051,
  "data": {
    "content": [{ "type": "text", "text": "..." }],
    "source": { "kind": "user" },
    "role": "user",
    "id": "898b3ff0-..."
  },
  "surfaceOp": "append"
}
```

本机一个 7 turn 的会话中观察到的类型（节选）：

| 事件                                 | 含义                                                             |
| ------------------------------------ | ---------------------------------------------------------------- |
| `turn/start` / `turn/end`            | 回合边界；`turn/end.reason.kind` 表示 `completed` / 失败等       |
| `step/start` / `step/end`            | 一次模型调用 + 工具执行                                          |
| `user/message`                       | 用户消息；`source.kind` 区分 `user`、`user-approval`、插件注入等 |
| `assistant/message`                  | 助手消息（含 reasoning/text/tool call 块）                       |
| `tool/call` / `tool/result`          | 工具调用与结果；`tool/result.message.isError` 表示失败           |
| `session/title`                      | 标题                                                             |
| `agent/inbox/spliced`                | inbox 变更（排队/注入消息）                                      |
| `request/header` / `request/context` | 请求信封与路由                                                   |
| `workspace/changes`                  | 只是 `{turn}` 的变更标记，不含 diff                              |
| `command/run` / `command/done`       | 人类命令（如 `/permission`）                                     |
| `job/registered` / `job/settled`     | 后台任务生命周期                                                 |

几个关键事实：

- `seq` 单调递增且连续；可以做增量游标。
- `workspace/changes` **不是文件变更记录**，只是 turn 级标记。DSH 没有像 Codex `fileChange` 那样的结构化 diff；代码改动要通过 Git 快照对比获得。
- DSH 的 reasoning 是 content block 文本，不是加密内容（但会有模型侧 private reasoning 的处理差异）。
- 文件是多个 zstd frame 拼接：**Node 24 的 `zlib.zstdDecompressSync` / `createZstdDecompress` 只解第一帧**（实测只得到 header 一行）；Python 3.14 的 `compression.zstd.decompress` 能解多帧（实测 30 行全部解出）；`zstd -dc` 也能解多帧。自己写解析器时必须注意这一点，或者直接用 `zstd -dc` / 官方读取包。
- 持久化后端是唯一的单写者：`session.lock` 的 `flock(2)` 排除其他进程；`session/resume` 对 occupied 会话直接拒绝。**外部进程不能安全写活会话。**

### 2.4 两边数据模型对照

| 语义      | Codex                                                               | DSH                                      | 桥接处理                                          |
| --------- | ------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------- |
| 用户消息  | `userMessage` item                                                  | `user/message` 事件                      | 原样保留，附来源/哈希                             |
| 助手消息  | `agentMessage` item                                                 | `assistant/message` 事件                 | 保留最终文本；reasoning 只保留可公开 summary      |
| reasoning | `reasoning` item（`encrypted_content`）                             | `assistant/message` 内的 reasoning block | Codex 加密内容丢弃；DSH 文本可作为可选摘要        |
| 工具调用  | `commandExecution` / `mcpToolCall` / `dynamicToolCall`              | `tool/call`                              | 统一为 `tool_call{name,args,callId}`              |
| 工具结果  | `functionCallOutput` / `commandExecution.exitCode/aggregatedOutput` | `tool/result`（`isError`）               | 统一为 `tool_result{status,exitCode?,outputTail}` |
| 文件变更  | `fileChange.changes`                                                | 无结构化事件                             | 用 Git `diff --name-status` + patch 生成          |
| 回合结束  | `turn/completed` + `status`                                         | `turn/end.reason`                        | 统一为 `turn_end{status,reason}`                  |
| 压缩      | `contextCompaction` / `compacted`                                   | surface `replace` + `compacted` 类事件   | 不做全量镜像，只记录基线                          |
| 会话 ID   | `thread.id` / `sessionId`                                           | `session-<uuid>`                         | 各自保留，不互相转换                              |
| 事件 ID   | `item.id` / turn id                                                 | `seq` + message id                       | 统一 `event_key`                                  |

---

## 3. 可行的读取与写入方案

### 3.1 Codex 读取

**首选：`codex app-server`（官方 JSON-RPC）。**

连接方式：

- 默认 stdio：`codex app-server`，一行一个 JSON-RPC 消息。
- 也可以 `--listen unix://` 或 `--listen ws://127.0.0.1:PORT`；本地桥接推荐 stdio 或 Unix socket，避免端口暴露。
- 必须先 `initialize`，再发 `initialized` 通知，之后才能调用其他方法。

读取顺序建议：

```json
{"id":1,"method":"initialize","params":{"clientInfo":{"name":"codex-dsh-bridge","version":"0.1.0"},"capabilities":{"experimentalApi":false}}}
{"method":"initialized","params":{}}

{"id":2,"method":"thread/list","params":{"limit":20,"cwd":"/path/to/project","sortKey":"updated_at","sortDirection":"desc"}}
{"id":3,"method":"thread/read","params":{"threadId":"<thread-id>"}}
{"id":4,"method":"thread/turns/list","params":{"threadId":"<thread-id>","limit":50,"sortDirection":"desc","itemsView":"summary"}}
{"id":5,"method":"thread/items/list","params":{"threadId":"<thread-id>","limit":100,"sortDirection":"asc"}}
```

要点：

- `thread/list` 支持 `cwd` 精确过滤、`sortKey`、`sourceKinds`、`archived`。用 `cwd` 找项目时要做 realpath 归一化。
- `thread/list` 的默认 `sourceKinds` 只含交互式来源 `cli` / `vscode`；桥接如果自己用 app-server 创建 thread（source 可能是 `appServer` / `exec`），枚举时要显式传入 `["cli", "vscode", "exec", "appServer"]`，否则会“看不见自己创建的会话”。
- `thread/read` 不会加载 thread，适合在 Desktop 正在使用该 thread 时并发读取。
- 对每个 turn 调 `thread/items/list?turnId=...` 可以稳定分页；`nextCursor` 为 `null` 表示读完。
- `thread/items/list` 依赖“active thread store 支持 item pagination”；paginated thread 支持，legacy thread 可能不支持，需要降级到 rollout。
- `codex exec --json` 也能输出 `thread.started` / `turn.started` / `item.*` / `turn.completed` 的 JSONL，但它会**真正执行一个 turn**（消耗模型、可能改代码），不适合纯读取。

**降级：只读解析 rollout。**

- `~/.codex/sessions/.../rollout-*.jsonl` 是明文 JSONL；归档可能是 `.zst`，用 `zstd -dc`。
- `session_meta` 提供 `session_id`、`cwd`、`git`、`cli_version`、`history_mode`。
- `response_item` 提供 `function_call` / `custom_tool_call` / `*_output`；`event_msg.item_completed` 提供 UI 侧 item。
- 风险：paginated thread 的完整历史在 `thread_history_1.sqlite`，rollout 不保证完整；格式官方明确不稳定。所以只做降级。

**“当前会话”怎么确定：**

Codex 没有全局“当前会话”指针。可靠顺序：

1. Codex Hook 的输入 JSON：`session_id`、`cwd`、`transcript_path`、`model`。这是最准确的“用户正在这个会话里”的信号。
2. `thread/list` + `cwd` + `sortKey: updated_at`：取该项目最近更新的 thread。
3. `~/.codex/state_5.sqlite` 的 `threads.recency_at` / `updated_at`：只读发现兜底。

### 3.2 Codex 写入

按侵入性从低到高：

#### A. Hooks（推荐用于“被动注入”）

Codex 官方支持 `SessionStart`、`UserPromptSubmit`、`Stop`、`PreToolUse`、`PostToolUse` 等事件。命令 hook 从 stdin 收到一个 JSON，包含：

```json
{
  "session_id": "...",
  "transcript_path": "...",
  "cwd": "/path/to/project",
  "hook_event_name": "SessionStart",
  "model": "...",
  "source": "resume",
  "turn_id": "...",
  "prompt": "...",
  "last_assistant_message": "..."
}
```

输出：

```json
{
  "hookSpecificOutput": {
    "hookEventName": "SessionStart",
    "additionalContext": "Load the workspace conventions before editing."
  }
}
```

`additionalContext` 会作为额外 developer context 进入模型请求。默认上限约 2500 token；可在 handler 上设 `additionalContextLimit`，超限会“spill”到临时文件，模型只看到头尾预览和文件路径。

**最佳用法**：hook 不直接塞完整交接包，而是返回“一句摘要 + 交接包路径”，让 Codex 用文件读取工具按需读取。这样既不超过 token 上限，也不污染上下文。

`Stop` hook 还能拿到 `last_assistant_message`，适合把本轮结果写回桥接的 outbox；但 `Stop` 的 `decision: "block"` 会强制 Codex 继续一轮，必须谨慎，默认不要用。

**安装风险**：`~/.codex/hooks.json` 已经存在，且已有 Agent Studio、Orca 等 hook。桥接安装器必须**读取-合并-备份**，不能覆盖；新增 hook 需要用户在 Codex 里 review/trust（Desktop 是 Settings > Hooks，CLI 是 `/hooks`）。

#### B. `thread/queue/add`（适合“排队一条用户消息”）

schema：

```json
{
  "method": "thread/queue/add",
  "params": {
    "threadId": "<thread-id>",
    "clientUserMessageId": "<stable-id>",
    "input": [{ "type": "text", "text": "..." }]
  }
}
```

- 必填 `clientUserMessageId`：这是天然的幂等键。
- CLI 对应 `codex queue --thread <id> --message "..."`；加 `--resume` 才会尝试加载会话。
- 官方 app-server 文档没有把它列在稳定 API 表里，属于“CLI 已公开、schema 存在、文档未详述”的灰色地带。要用的话必须做版本探测和失败降级。
- 它只入队，不保证立刻执行；如果会话没被任何进程加载，消息会等到下次 resume。

#### C. `thread/inject_items`（适合“静默追加模型可见上下文”）

```json
{
  "method": "thread/inject_items",
  "params": {
    "threadId": "<thread-id>",
    "items": [
      {
        "type": "message",
        "role": "assistant",
        "content": [{ "type": "output_text", "text": "Previously computed context." }]
      }
    ]
  }
}
```

- 官方文档：追加到已加载 thread 的 prompt history，**不启动用户 turn**，会持久化到 rollout，并进入后续模型请求。
- 前提是 thread 已加载；通常要先 `thread/resume`。这就会和 Desktop 的线程写锁竞争。
- 适合“桥接工具自己拥有这个 thread”的场景，比如新 fork 出来的线程，而不是用户正在 Desktop 里开着的线程。

#### D. `turn/start` / `turn/steer`

- `turn/start`：向 thread 加用户输入并开始生成；可覆盖 `cwd`、`model`、`sandboxPolicy`、`outputSchema` 等。
- `turn/steer`：向正在进行的 turn 追加输入，不新建 turn。
- 适合“明确让 Codex 开始干活”的场景；同样受 thread 加载/写锁约束。

#### E. CLI `codex exec resume`

```bash
codex exec resume <SESSION_ID> "继续完成任务" --json -C /path/to/project
```

- 官方非交互入口，`--json` 输出 `thread.started`、`item.completed`、`turn.completed` 等。
- 会真正执行一个 turn，适合“桥接守护进程自己驱动 Codex”而不是“给用户正在用的会话塞消息”。
- `--output-schema` 可约束最终 JSON，适合让 Codex 输出结构化交接结果。

### 3.3 DSH 读取

#### A. 插件内：`ctx.sessionQuery`（推荐）

DSH 的 `session-query` 是官方 Host 服务，GUI 的会话列表、Markdown 导出、全文搜索都建立在它上面。能力包括：

- `listSessions()`：所有逻辑会话，带 `live` / `persisted` / `formatStatus`。
- `readSession(id)`：完整 replay 校验后的原始事件日志。
- `readSurface(id)`：当前模型可见的 surface。
- `listEvents(id)` / `filterEvents(id, filters)`：轻量事件记录。
- `readEvent(request)`：单事件 + 前后窗口。
- `traceSession(id)` / `traceEvent(request)`：父子会话、事件替换关系。

返回结构（类型定义）：

```ts
interface SessionLogSnapshot {
  session: SessionHeader;
  inheritedEventCount: number;
  events: SessionEvent[];
}

interface SessionRecord {
  header: SessionHeader;
  live: boolean;
  persisted: boolean;
  formatStatus?: 'current' | 'migration-required';
}
```

在插件里：

```ts
const snapshot = await ctx.sessionQuery.readSession(sessionId);
const current = await ctx.sessionQuery.readSurface(sessionId);
```

这比外部解析文件可靠：它处理 live/persisted 优先级、格式迁移、torn tail 恢复、surface 替换。

#### B. 外部只读：解析 `session.v4.jsonl.zstd`

- 读取 `<DSH_HOME>/sessions/--<cwd>--/<session-id>/session.v4.jsonl.zstd`。
- 用 `zstd -dc`（或 Python 3.14 `compression.zstd.decompress`）解多帧。
- 第一行校验 `type === 'session'` 且 `version === 4`；不是 4 就拒绝或走迁移包。
- 事件按 `seq` 排序；忽略无法解析的尾部残行（torn tail）。
- 只读不会破坏 `flock`；`flock` 只排除写者。
- 缺点：格式升级（v5）、未知 `ignorable` 事件、surface 替换语义都要自己处理；长期不如插件。

#### C. 其他读取路径

- `dsh-session-log-export`：Web 端 `/export`、Markdown 复制，Host 路由 `api/session.markdown` / `api/session.export`。它依赖登录态/owner peer，不适合外部桥接直接调用。
- `dsh headless --json`：能输出 `session` / `status` / `text` / `tool_call` / `tool_result` / `final` 事件流，但它会执行一个任务并退出，不是纯读取。
- ACP：没有 `session/load`，不能回放历史；只能 `session/list` + `session/resume` 后接收新 update。

### 3.4 DSH 写入

#### A. 插件内：`ctx.agents`（唯一可靠的“追加到活会话”方式）

DSH 的 `@deepseek-ai/dsh-agent` 暴露：

```ts
const handle = await ctx.agents.create({ sessionId, meta: { cwd } })
const handle2 = await ctx.agents.resume({ resumeSessionId: sessionId })
const agent = ctx.agents.get(sessionId) // 只返回 live agent

agent.followup({
  id: messageId,
  role: 'user',
  content: [{ type: 'text', text: '...' }],
  source: { kind: 'codex-bridge' },
})

agent.inject({
  id: messageId,
  role: 'user',
  content: [{ type: 'text', text: '...' }],
  source: { kind: 'codex-bridge' },
})

agent.steer({ ... })
```

语义：

- `followup(message)`：排队一个普通下一轮 prompt，并唤醒 driver；这条消息单独成为一个 turn 的唯一天然消息。
- `steer(message)`：向最近 step 提交输入；agent 空闲时会开新 turn，运行中则在下一个 step 边界消费。
- `inject(message)`：排入下一 step 的模型可见上下文，**不唤醒** driver；空闲时会一直挂着，直到 followup/steer 唤醒。
- `message.id` 由调用方提供，可用于幂等/去重。
- `source.kind` 是可扩展的 union；插件可以声明自己的 kind（如 `codex-bridge`），消费方对未知 kind 向下兼容。

这是 DSH 官方公开的 Agent API，不是改数据库，也不违反单写者约束，因为插件就在 Host 进程里。

#### B. 新建会话

- `ctx.agents.create({ sessionId, meta: { cwd }, agentOptions })`：创建一个全新 agent + session。
- `ctx.sessions.create(...)`：只创建 session；随后需要自己 `append` 事件，适合“导入历史”而不是“马上跑”。
- 官方导入范式（`dsh-deepseek-chat-import`）：`Session.create()` 做 seed 校验 → `sessionPersistence.create()` 写 header/events → `workspaceRegistry.attachSession()` 挂到工作区。它甚至能把外部聊天记录转成 `turn/start`、`user/message`、`assistant/message`、`tool/call` 等事件。**这是“Codex 历史 → DSH 新会话”的最佳蓝本**。
- 注意：seed 写入必须满足 DSH 的事件顺序/校验，不能随便拼 JSON；应复用 `Session.create` 和 `sessionPersistence`，不要直接写 `session.v4.jsonl.zstd`。

#### C. 外部进程：SDK / headless / ACP

- **Python SDK**：`DeepSeekHarness(...).run(prompt, session_id=...)`；底层是 `dsh --profile sdk` 的 stdio JSON-RPC，支持 `session/query`、`session/resume`、`session/wait`、`session/working-directory/get|set`。
  - `session/resume` 会拒绝 occupied 会话，错误信息语义是“不创建替代会话”。
  - `session/working-directory/set` 可以在不启动模型 turn 的情况下创建一个 unknown Session（官方 README 明确），这是一个“外部创建空会话”的入口。
- **headless**：`dsh --profile headless --session-id <id> --json "<task>"`。
  - 会 adopt 已持久化会话，并执行一个任务；要求同 cwd、同 agent preset、不是 subagent 会话。
  - 不读 GUI 保存的登录凭据（默认禁用 managed credential store），需要 `DEEPSEEK_API_KEY` 或显式恢复凭据；对“用户已登录桌面端”的场景不友好。
  - 一次调用一个任务，没有交互式后续。
- **ACP**：`dsh --profile acp`，标准 ACP v1，支持 `session/new`、`session/list`、`session/resume`、`session/prompt`、`session/close`。
  - 不支持 `session/load`、fork、删除、额外目录、终端、计划、elicit 等。
  - 适合“另一个 agent 框架驱动 DSH”，不适合“把历史导入桌面 DSH”。

**结论**：跨进程写活会话不可行/不安全；桌面端场景必须用插件。

### 3.5 本地会话文件只读解析的可行性

| 侧                              | 可行性             | 注意事项                                                                                |
| ------------------------------- | ------------------ | --------------------------------------------------------------------------------------- |
| Codex rollout                   | 可行，但只建议降级 | 格式非稳定接口；paginated thread 的完整历史在 SQLite，不一定全在 rollout；`.zst` 需解压 |
| Codex `thread_history_1.sqlite` | 技术可读           | 明文 SQLite，但属于内部数据库；约束明确不直接改，读也只建议诊断，不作为产品依赖         |
| DSH `session.v4.jsonl.zstd`     | 可行，且格式有文档 | 多 zstd frame；必须校验版本；torn tail；surface 替换/压缩语义；v0–v4 迁移               |
| DSH `workspace.json`            | 可读               | 内部存储，只用于发现/对照，不写                                                         |

---

## 4. 双向增量同步设计

### 4.1 不做“消息镜像”，做“交接包 + 事件引用”

两个客户端的模型可见历史不同，直接镜像会遇到：

- Codex reasoning 加密，DSH 无法理解；
- DSH 的 tool/result 结构和 Codex 的 `commandExecution` 不同；
- 两边压缩策略不同，镜像会重复传输；
- 工具输出里可能含密钥、网页内容、prompt injection；
- 全量注入会迅速吃满上下文并破坏 KV cache。

推荐的数据单元：

```text
HandoffPack {
  schema: "codex-dsh-handoff/v1"
  id, createdAt, direction
  source: { client, sessionId, title, cwd, projectKey, git, cursor }
  target: { client, sessionId?, mode: "inject" | "followup" | "new-session" }
  goal: { lastUserIntent, currentObjective, constraints[] }
  state: { decisions[], openTasks[], blockers[], openQuestions[] }
  changes: [{ path, status, summary, patchRef? }]
  verification: [{ command, exitCode, status, outputTail, logRef? }]
  recentTurns: [{ role, text, at, ref }]   // 有界，不超 token 预算
  git: { root, origin, branch, head, dirty, diffStat, diffRef? }
  provenance: { sourceEventIds[], hashes[], bridgeVersion }
}
```

`recentTurns` 只放最近 N 轮的用户意图 + 最终助手结论 + 关键工具结果，完整内容放 `patchRef` / `diffRef` / `logRef` 指向桥接仓库里的文件，让接收方按需读取。

### 4.2 增量游标

| 侧    | 游标                                                              | 备注                                                                                              |
| ----- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Codex | `threadId + turnId + itemId`（或 `completedAtMs` + item id 集合） | `thread/items/list` 的 `nextCursor` 是不透明字符串；跨进程重启后不要假设它稳定，改用 item id 锚点 |
| DSH   | `sessionId + seq`                                                 | seq 单调连续；用 `readSession` 后过滤 `seq > lastSeq`                                             |

每个方向维护：

```text
cursor(source_client, source_session, target_client, target_session)
  = last_source_event_key, last_source_seq, last_hash, updated_at
```

### 4.3 投递账本（SQLite）

放在桥接自己的目录，不放进任何客户端数据库：

```sql
CREATE TABLE projects (
  project_key TEXT PRIMARY KEY,     -- git root + origin 归一化；无 git 时用 realpath
  repo_root TEXT, origin_url TEXT, created_at TEXT
);

CREATE TABLE sessions (
  client TEXT, session_id TEXT, project_key TEXT,
  cwd TEXT, title TEXT, git_head TEXT, git_branch TEXT,
  live INTEGER, updated_at TEXT,
  PRIMARY KEY (client, session_id)
);

CREATE TABLE events (
  event_key TEXT PRIMARY KEY,       -- codex:<thread>:<item> / dsh:<session>:<seq>
  client TEXT, session_id TEXT, seq INTEGER,
  kind TEXT, hash TEXT, time TEXT, payload_json TEXT
);

CREATE TABLE deliveries (
  delivery_id TEXT PRIMARY KEY,
  event_key TEXT, target_client TEXT, target_session TEXT,
  target_message_id TEXT, idempotency_key TEXT,
  state TEXT,                       -- pending | applied | failed | expired
  attempts INTEGER, last_error TEXT,
  created_at TEXT, applied_at TEXT
);

CREATE TABLE cursors (
  source_client TEXT, source_session TEXT,
  target_client TEXT, target_session TEXT,
  last_event_key TEXT, last_seq INTEGER, last_hash TEXT,
  PRIMARY KEY (source_client, source_session, target_client, target_session)
);

CREATE TABLE leases (
  project_key TEXT PRIMARY KEY,
  holder TEXT, expires_at TEXT
);
```

### 4.4 幂等

- Codex：`thread/queue/add` 必须带 `clientUserMessageId`；同一 delivery 重试复用同一个 ID。
- Codex：`thread/inject_items` 没有显式幂等键，只能靠“注入前先查 `thread/items/list` 是否已有 marker/hash”或“每 delivery 只注入一次 + 账本状态机”。
- DSH：`agent.followup/inject` 的 `UserMessage.id` 由调用方提供；用 `bridge-<deliveryId>` 作为稳定 ID。若 inbox 拒绝重复 ID，重试会失败而不是重复插入，账本据此判定。
- 目标端写入成功后，立即把 `delivery.state = applied` 并记录 `target_message_id`；重试只处理 `pending` / 明确失败。

**不要承诺 exactly-once**：两个独立存储 + 可能崩溃的桥接进程，只能做到“至少一次投递 + 幂等写入 + 对账”。在文档里明确这一点。

### 4.5 防循环

四层：

1. **来源标记**：所有桥接写入的文本末尾带不可见/可见 marker：

   ```text
   <!-- codex-dsh-bridge:v1 delivery=<id> origin=<client>:<session> sha256=<hash> -->
   ```

   DSH 侧同时用 `source.kind = "codex-bridge"`；Codex 侧没有自定义 source，只能靠 marker + 账本。

2. **哈希黑名单**：账本里保存所有“由桥接写入”的内容 hash；扫描源事件时，hash 命中则跳过。
3. **方向锁**：一次同步只允许一个方向；`delivery` 未 ack 前不启动反向同步。项目级 `leases` 防止两个桥接进程同时跑。
4. **只传交接包，不传原始工具输出**：桥接写入的是“摘要 + 引用”，不是源会话的每条消息；从根上减少回声。

### 4.6 压缩/替换处理

- Codex `contextCompaction` / `compacted`：不要重放压缩前历史；把压缩后的基线作为新的 `cursor`，交接包只带最近 turn。
- DSH surface `replace`（compaction）：`readSurface` 返回当前 surface；`readSession` 是原始日志。桥接以 surface 为准做“模型可见”同步，以 raw log 做审计引用。
- 两边都可能“旧事件被 shadow”，所以增量算法要以“目标端已应用的 delivery”而不是“源端所有事件”为准。

### 4.7 冲突

如果源端自上次同步后又有新事件，而目标端也有未确认的本地变更：

- 不自动合并代码；
- 生成 `conflict` 交接包：列出双方 HEAD、变更文件交集、最近意图；
- 由用户选择“以哪边为基线”，桥接只负责记录和重投。

---

## 5. 工作目录与 Git 状态一致性

### 5.1 项目身份

不要用 `cwd` 字符串相等当项目身份。推荐：

```text
project_key =
  git: <realpath(repo_root)> + "|" + normalize(origin_url)
  non-git: "dir:" + realpath(cwd)
```

理由（本机实测）：

- 同一仓库出现在两个路径：`Documents/Project/personal-flow`（14 thread，git origin 正常）和 `Documents/ChatGPT/personal-flow`（12 thread，git origin 为空，目录已不是 Git 仓库）。
- 13 个 thread 没有 git 元数据。
- DSH 的 10 个 personal-flow 会话都在新路径；Codex 的历史会话跨两个路径。

所以：

- 能用 Git 就按 Git 仓库配对；
- 不能用的旧路径/旧 thread 标记为 `unmapped`，不自动同步，要求用户显式映射；
- 项目注册表保存 `aliases[]`（历史路径），人工确认后合并。

### 5.2 每次交接的 Git 预检

```text
git -C <root> rev-parse --show-toplevel
git -C <root> remote get-url origin
git -C <root> rev-parse --abbrev-ref HEAD
git -C <root> rev-parse HEAD
git -C <root> status --porcelain=v1
git -C <root> diff --stat
git -C <root> diff --name-status
```

写入交接包：

- `base_head`：上次同步时目标端确认的 HEAD；
- `source_head`：当前 HEAD；
- `dirty`：是否有未提交改动；
- `diff_ref`：桥接目录里的 patch 文件（有界）；
- `changed_files`：与上次同步的差集。

### 5.3 一致性规则

1. **同仓库、同分支**：目标端 `repo_root` 必须与源端一致；分支不同则拒绝自动同步，除非用户显式允许。
2. **HEAD 不一致**：如果目标端 HEAD ≠ `base_head`，说明目标端在桥接之外动过代码；不要自动 rebase/merge，生成冲突包，让用户处理。
3. **脏工作区**：允许同步“上下文”，但不允许桥接自动 `git stash` / `checkout` / `reset`。交接包里带 `dirty` 和 diff；接收方模型应先读 diff 再动手。
4. **未提交改动交集**：如果两边都改了同一文件，标记冲突；只同步“意图/待办”，不直接覆盖。
5. **单写者租约**：同一 `project_key` 同时只允许一个客户端处于“正在执行任务”的状态；另一个客户端收到交接包后只能读/规划，直到租约释放。
6. **并行实验用 worktree**：需要两边同时改代码时，用 `git worktree add` 各开一个分支/worktree，桥接记录 `worktree_path + branch`，通过 commit/patch 交换，不共享工作区。
7. **Codex gitInfo**：可用 `thread/metadata/update` 把桥接确认的 `gitInfo{branch, sha, originUrl}` 写回 Codex thread（官方 API），方便用户在 Codex 里看到关联。
8. **DSH 无 git 字段**：每次读取时用 cwd 现场计算；不要试图写 DSH 会话 header。

### 5.4 变更记录

- Codex：`fileChange` item 直接给出变更文件；`commandExecution` 给出命令、exitCode、输出。
- DSH：没有结构化 fileChange；用“turn 前/后 git 快照”计算：
  - 桥接在收到 DSH turn 结束事件时，对 cwd 做 `git status` + `git diff`；
  - 如果两次快照之间 HEAD 变了，记录 commit；
  - 如果没有 commit，记录 dirty diff。
- 测试结果：
  - Codex：`commandExecution` 中匹配 `go test` / `pnpm test` / `pytest` / `npm test` / `cargo test` 等，记录 exitCode 和输出尾部。
  - DSH：`tool/call` 的 `arguments.command` 匹配同类命令，`tool/result.isError` + 文本判断；没有 exitCode，需在结果文本里解析或标记 `unknown`。
  - 交接包里明确区分 `verified` / `failed` / `not_run`，不要把“命令跑过”当成“测试通过”。

---

## 6. 技术限制与风险

| #   | 风险                             | 等级 | 说明与缓解                                                                                                                                                               |
| --- | -------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | DSH 活会话跨进程写入被拒         | 高   | `session.lock` + `session/resume` 拒绝 occupied。必须用 Host 插件；外部进程只写非活会话或新建会话。                                                                      |
| 2   | Codex 活线程写入锁冲突           | 高   | Desktop 可能已加载 thread；`thread/resume`/`inject_items` 可能失败。读用 `thread/read`；写优先 hooks / `queue/add`；失败降级为“下次 SessionStart 注入”。                 |
| 3   | Codex CLI 与 Desktop 版本不一致  | 高   | 实测 0.172.0 vs 0.173.0-alpha.4.1。桥接必须探测 `userAgent`/schema，未知字段 fail closed；锁定支持的版本范围。                                                           |
| 4   | Codex app-server 协议部分实验性  | 高   | 官方说 app-server primarily for development and debugging，may change without notice；`thread/queue/add` 未在稳定 API 文档中。用生成 schema 做契约测试，避免硬编码字段。 |
| 5   | DSH 格式/插件 API 预发布         | 高   | SDK 协议明确“no protocol-version negotiation, pre-release stance”；会话 v4 可能升级。做版本探测 + 迁移；优先用 `sessionQuery` 而不是自解析。                             |
| 6   | reasoning 不可移植               | 中   | Codex `encrypted_content` 只能丢；DSH reasoning 文本可选择性摘要。不要把 reasoning 当成交接内容。                                                                        |
| 7   | 工具结果/文件变更结构不同        | 中   | 统一为 canonical event；DSH 用 Git 快照补 fileChange；无法映射的字段保留 `rawRef`。                                                                                      |
| 8   | Hooks 需要信任/审查              | 中   | 新 hook 默认不运行；需要用户在 Desktop Settings > Hooks 或 CLI `/hooks` 里 review。安装器要合并而非覆盖 `hooks.json`，并备份。                                           |
| 9   | 插件是进程内全权限代码           | 中高 | DSH 插件没有沙箱；桥接插件必须小、可审计、无网络监听、只读写桥接目录和官方服务。                                                                                         |
| 10  | Prompt injection / 上下文污染    | 高   | 源会话里的网页内容、工具输出可能含指令。交接包按“不可信数据”包裹，明确 `trust="untrusted"`，不自动执行其中的命令。                                                       |
| 11  | 密钥/隐私泄漏                    | 高   | 会话日志可能含 token、密码、内部 URL。交接前做 redaction（正则 + 环境变量值匹配）；桥接目录 0700；不把原始日志复制到共享位置。                                           |
| 12  | Token 成本 / KV cache            | 中   | 交接包只放摘要 + 引用；单次 `additionalContext` 控制在 2–4k token；完整包落文件按需读。                                                                                  |
| 13  | 重复/循环同步                    | 中   | 账本 + hash + marker + 方向锁；只传 handoff，不传原始消息流。                                                                                                            |
| 14  | 无 exactly-once                  | 固有 | 两个独立存储 + 崩溃窗口；做 at-least-once + 幂等 + 对账，产品文案不要承诺“绝不重复”。                                                                                    |
| 15  | Desktop profile 由 Electron 独占 | 中   | CLI 不能管理 desktop profile；插件通过 GUI/plugin_manager 安装；不要手改 `cordis.patch.yml`。                                                                            |
| 16  | 沙箱/权限                        | 中   | 桥接进程如果从 DSH 沙箱内启动，可能无法写 `~/.codex`（本次实测 app-server 因 `~/.codex` SQLite WAL 被沙箱拒绝而启动失败）。桥接应作为独立用户进程运行。                  |
| 17  | 用户认知负担                     | 中   | 两个客户端显示不同历史；需要明确的“handoff 已注入/已回传”状态和 UI 提示，避免用户以为消息丢了。                                                                          |

---

## 7. 推荐架构

### 7.1 总体思路

**“双进程内扩展点 + 一个外部桥接账本”**：

```text
┌─────────────────────────────┐        ┌─────────────────────────────┐
│ Codex Desktop / CLI         │        │ DSH Desktop (Electron)      │
│                             │        │                             │
│  ┌───────────────────────┐  │        │  ┌───────────────────────┐  │
│  │ Codex Hooks           │  │        │  │ dsh-bridge-host 插件  │  │
│  │ SessionStart /        │  │        │  │ ctx.sessionQuery      │  │
│  │ UserPromptSubmit /    │  │        │  │ ctx.agents            │  │
│  │ Stop                  │  │        │  │ ctx.sessions          │  │
│  └──────────┬────────────┘  │        │  └──────────┬────────────┘  │
│             │ mailbox       │        │             │ mailbox       │
└─────────────┼───────────────┘        └─────────────┼───────────────┘
              │                                      │
              ▼                                      ▼
     ┌─────────────────────────────────────────────────────┐
     │              codex-dsh-bridge（独立 CLI/守护进程）   │
     │  - Codex adapter: app-server JSON-RPC / rollout 降级 │
     │  - DSH adapter: 插件 mailbox / 只读 v4 解析降级      │
     │  - Handoff builder: 目标/决策/变更/验证/待办/git     │
     │  - Ledger: SQLite（projects/sessions/events/deliveries/cursors）│
     │  - Policy: 幂等/防循环/Git 守卫/单写者租约/脱敏      │
     └─────────────────────────────────────────────────────┘
```

关键点：

- **不新增网络端口**。桥接与两个客户端之间用文件 mailbox（`~/.codex-dsh-bridge/inbox` / `outbox`），目录 0700，原子 rename 写入。
- Codex 侧用 hook 在进程内注入；DSH 侧用插件在进程内注入。这样绕开两边的活会话写锁。
- 桥接守护进程只做“读源 + 生成 handoff + 投递 mailbox + 记账”，不直接写客户端数据库/会话文件。
- Codex 读取用 app-server；DSH 读取优先插件 `sessionQuery`，插件不在线时用 v4 文件解析降级。

### 7.2 目录布局

```text
~/.codex-dsh-bridge/                  # 0700
├── ledger.db                         # SQLite
├── config.json                       # 项目映射、策略、脱敏规则
├── inbox/
│   ├── codex/<threadId>/<deliveryId>.json
│   └── dsh/<sessionId>/<deliveryId>.json
├── outbox/
│   ├── codex/<sessionId>/<deliveryId>.ack.json
│   └── dsh/<sessionId>/<deliveryId>.ack.json
├── state/
│   ├── live.json                     # DSH 插件心跳：live 会话 + cwd
│   └── codex-hooks.json              # hook 最近事件（session_id/cwd/transcript）
├── packs/
│   └── <handoffId>/{handoff.json, handoff.md, diff.patch, transcript.md}
└── logs/
```

### 7.3 Codex 侧组件

**`codex-bridge-hook`（用户级 hook，脚本或小二进制）**

- `SessionStart`（`matcher: "startup|resume|clear|compact|fork"`）：
  - 读 stdin JSON 拿 `session_id`、`cwd`、`source`。
  - 查 `inbox/codex/<session_id>/`；按 cwd 兜底查项目。
  - 输出 `hookSpecificOutput.additionalContext`：一句摘要 + `packs/<id>/handoff.md` 绝对路径；完整包让 Codex 自己读。
  - 写 ack。
- `UserPromptSubmit`：
  - 如果用户刚切回 Codex 且有待处理的 DSH handoff，同样注入。
  - 可以按 `prompt` 做关键词/项目匹配，避免无关注入。
- `Stop`：
  - 读 `last_assistant_message`、`transcript_path`、`session_id`，写 `outbox/codex/<sessionId>/<turnId>.json`，供桥接增量导出。
  - 不返回 `decision: "block"`，不改变 Codex 行为。

**安装**：合并 `~/.codex/hooks.json`（保留已有 Agent Studio/Orca hooks），备份原文件；提示用户在 Desktop Settings > Hooks 中 review/trust。

### 7.4 DSH 侧组件

**`dsh-bridge-host`（Host-only bundle）**

- `package.json` 声明 `dsh.bundle.patch`，`cordis.patch.yml` 插入一行：

  ```yaml
  - insert:
      - id: dsh-bridge-host
        name: '@local/dsh-bridge-host'
        config:
          mailboxDir: '~/.codex-dsh-bridge'
  ```

- `apply(ctx, config)`：
  - `inject = ['agents', 'sessions', 'sessionQuery', 'workspaceRegistry']`（按实际存在性降级）。
  - `fs.watch` / 轮询 `inbox/dsh/`；对每个文件：
    - `mode: "inject"`：`ctx.agents.get(sessionId)?.agent.inject(message)`
    - `mode: "followup"`：`ctx.agents.get(sessionId)?.agent.followup(message)`
    - `mode: "steer"`：`agent.steer(message)`
    - `mode: "create"`：`ctx.agents.create({sessionId, meta:{cwd}, agentOptions})`，再 `followup(handoff)`；`agentOptions` 必须显式给 provider/model（或从宿主的默认模型服务取），否则创建可能因无路由失败
  - 不在 `get()` 到活 Agent 时，默认**不 resume**（MVP）；写 `failed` ack，让桥接提示用户“请先打开该会话或选择新建会话”。
  - 订阅 `session/event`，更新 `state/live.json` 心跳（sessionId、cwd、status）。
  - 所有监听用 `ctx.effect` 注册，插件卸载时清理。
- 安全：不监听网络端口；只读写 mailbox；不做任意命令执行；消息内容只作为 agent 输入。

**为什么 MVP 不 resume 非活会话**：`ctx.agents.resume()` 会把会话加载成 live Agent，并需要管理 handle/TTL；如果 GUI 随后打开同一会话，可能产生所有权/展示上的歧义。MVP 用“活会话才注入，否则新建会话”更稳。

### 7.5 桥接 CLI/守护进程

子命令建议：

```bash
bridge doctor                         # 版本、路径、能力、hooks/插件、锁、Git
bridge projects list                  # Codex threads + DSH sessions → 项目配对
bridge projects map <codex-thread> <dsh-session> --confirm
bridge export --from codex --thread <id> --out packs/<id>
bridge export --from dsh   --session <id> --out packs/<id>
bridge deliver --to dsh   --session <id> --pack packs/<id> --mode inject
bridge deliver --to codex --thread <id> --pack packs/<id> --mode hook
bridge sync --project <path> --once --direction codex->dsh
bridge sync --project <path> --watch
bridge ledger verify / prune
```

`bridge doctor` 至少检查：

- `codex --version`、`codex app-server` 能否启动、`initialize` 返回的 `userAgent`/`codexHome`；
- `~/.codex` 是否可读写（WAL 需要写权限）；
- `~/.dsh/sessions` 是否存在、最新版本号；
- DSH 插件心跳是否存在；
- `hooks.json` 是否已合并、是否被 trust；
- Git 仓库状态、分支、HEAD；
- mailbox 权限、账本完整性。

**语言决策（已定）**：

- 桥接核心、Codex 侧 hook 二进制：**Go**；
- DSH Host 插件：**无构建的 ESM JavaScript**（DSH 插件 API 的平台约束，不能用 Go/Rust）；
- Codex 插件包：manifest + hooks + 打包好的 Go 二进制/启动器，不引入第三种语言。

选择 Go 而不是 Rust 的核心理由：这个桥接器是 IO 密集型（JSON、文件、SQLite、子进程），Go 的运行时性能足够；Go 的交叉编译、纯 Go SQLite/zstd/flock、单文件分发和 AI 代码生成效率明显更适合本项目。完整对比、三产物打包规格、macOS/Windows 差异和发布流水线见：[plan.md](plan.md)。

### 7.6 读取适配器细节

#### Codex adapter

```text
spawn codex app-server --listen stdio://
initialize + initialized
thread/list(cwd, archived=false, sortKey=updated_at) → 选 thread
thread/read(threadId) → 元数据/status/gitInfo
thread/turns/list(threadId, desc, limit=N, itemsView=summary)
for each turn: thread/items/list(threadId, turnId, asc)
normalize → BridgeEvent[]
```

降级：读 `~/.codex/sessions/.../rollout-*.jsonl`，只取 `session_meta` + `response_item` + `event_msg.item_completed`；遇到 `.zst` 用 `zstd -dc`。

#### DSH adapter

优先：

```text
plugin mailbox read request
→ ctx.sessionQuery.listSessions() / readSession(id) / readSurface(id)
→ plugin 写 outbox JSON
```

降级：

```text
scan ~/.dsh/sessions/*/*/session.v4.jsonl.zstd
→ zstd -dc
→ header version check
→ parse events, filter seq > cursor
```

### 7.7 投递语义

- 每个 delivery 有 `deliveryId`、`idempotencyKey`、`state`。
- 目标端应用后写 ack；桥接收到 ack 才推进 cursor。
- 超时/失败：指数退避，最多 N 次；仍失败则标记 `failed`，在 `bridge doctor` / UI 中显示。
- 过期：delivery 超过 TTL（如 24h）不自动投递，避免用户在另一个客户端看到过时上下文。
- 对账：`bridge ledger verify` 对比源 cursor、目标 message id、hash，发现漂移则生成 `repair` 包（不自动重写历史）。

### 7.8 安全与隐私

- mailbox 目录 0700，文件 0600；桥接进程与用户同权限，不使用 root。
- 不监听 TCP；如需 IPC，用 Unix socket + 文件权限，不暴露网络。
- 交接前 redaction：
  - 环境变量值、`auth.json` 中的 token、常见 `sk-...` / `Bearer ...` / `password=` 模式；
  - 用户配置的敏感路径/关键词；
  - 保留 `rawRef` 但不把原文放进 handoff。
- 交接包标注 `trust: "untrusted"`，接收方模型只当资料，不执行其中命令。
- 不自动执行源端建议的命令；所有工具调用仍由目标端自己的审批/沙箱决定。

---

## 8. MVP 实现范围

### 8.1 MVP 目标

在一个真实项目（如 `personal-flow`）上完成一次可重复的接力：

1. 在 Codex 里做一段工作；
2. 桥接导出 Codex handoff；
3. 切到 DSH，把 handoff 注入一个**已打开**的 DSH 会话（或新建会话）；
4. DSH 继续工作；
5. 切回 Codex，下一次 `SessionStart` / `UserPromptSubmit` 时自动看到 DSH 的 handoff；
6. 全程不重复、不回声、不破坏 Git。

### 8.2 MVP 范围（做）

| 模块            | 范围                                                                                               |
| --------------- | -------------------------------------------------------------------------------------------------- |
| `bridge doctor` | 版本、路径、hooks/插件状态、Git 状态、能力探测                                                     |
| Codex 读取      | app-server `thread/list` / `thread/read` / `thread/turns/list` / `thread/items/list`；rollout 降级 |
| DSH 读取        | 插件 `sessionQuery` 优先；v4 文件解析降级                                                          |
| Handoff         | 目标、最近用户意图、最终助手结论、关键命令/exitCode、变更文件、Git 状态、未完成 turn/plan          |
| Codex 投递      | `SessionStart` / `UserPromptSubmit` hook 输出 `additionalContext`（摘要 + 包路径）                 |
| DSH 投递        | 插件 `agent.inject`（被动）/ `agent.followup`（主动）；仅活会话；新建会话可选                      |
| 账本            | SQLite：projects/sessions/events/deliveries/cursors；幂等 + 方向锁                                 |
| 防循环          | marker + hash 黑名单 + 只传 handoff                                                                |
| Git 守卫        | repo root/origin/HEAD/status 预检；不一致拒绝自动投递                                              |
| 安装            | 合并 `hooks.json`（备份）；DSH bundle 通过 GUI/plugin_manager 安装                                 |
| 测试            | 用真实会话 fixture 回放；不调用模型；golden handoff；幂等/重试/冲突单测                            |

### 8.3 MVP 明确不做

- 不做全量消息镜像；
- 不做后台自动双向同步（只做手动/一次性 + 可选 watch）；
- 不做 Codex 活线程的 `inject_items`（锁风险）；
- 不做 DSH 非活会话的 resume；
- 不做代码自动合并/自动 rebase；
- 不做图片/附件传输；
- 不做加密 reasoning 迁移；
- 不做多用户/远程共享；
- 不做 DSH 会话文件写入。

### 8.4 验收标准

1. `bridge doctor` 能正确报告两边版本、hooks/插件、Git 状态；无副作用。
2. 从 Codex thread 导出的 handoff 包含：会话 ID、项目、Git HEAD、最近 3 轮意图、最后一条 assistant 结论、至少 1 条带 exitCode 的命令、变更文件列表。
3. 注入 DSH 活会话后，DSH 的下一次模型请求能看到 handoff（`inject`）或新 turn（`followup`），且消息带 `source.kind=codex-bridge` 和 marker。
4. 从 DSH 导出的 handoff 在 Codex 下一次 `SessionStart`/`UserPromptSubmit` 时进入 `additionalContext`，且不超过配置的 token 上限。
5. 重复执行同一 delivery：不产生第二条消息（或明确报“已应用”）。
6. 反向同步不会把桥接注入的内容再传回去（hash/marker 验证）。
7. Git HEAD/分支不一致时，`bridge deliver` 拒绝并给出明确原因；不修改工作区。
8. 原有 Codex hooks（Agent Studio/Orca）和 DSH 插件/配置不受影响；备份文件存在。

### 8.5 工作量估算（参考）

- 只读 CLI + handoff + Git 预检：3–5 人日；
- Codex hook + DSH 插件 + mailbox + 账本：5–8 人日；
- 增量/幂等/冲突/测试：5–8 人日；
- 合计 MVP：约 2–3 周（单人），取决于对两边 API 变化的适配。

---

## 9. 后续迭代计划

### v0.2 — 实时增量

- Codex app-server 长连接，订阅 `item/completed`、`turn/completed`；
- DSH 插件订阅 `session/event`，实时写 outbox；
- 桥接守护进程 `watch` 模式；
- 以 turn 边界自动生成 handoff（可配置“每轮/每 N 轮/手动”）。

### v0.3 — 历史导入与 fork

- Codex → DSH：用 `Session.create()` + `sessionPersistence.create()` + `workspaceRegistry.attachSession()` 写一个**新的** DSH 会话，完整呈现 Codex 历史（类似 `deepseek-chat-import`），而不是只注入一条 handoff。
- DSH → Codex：`thread/start` + `thread/inject_items` 创建一个新 Codex thread（或 `thread/fork`），保留 handoff 作为初始上下文。
- 支持“以某轮为基线 fork”，避免污染原会话。

### v0.4 — 摘要与预算

- 可选 LLM 摘要：把 handoff 压到固定 token 预算；保留 deterministic 版本作为 fallback；
- 分层上下文：`must`（目标/约束/未完成）/ `should`（决策/变更）/ `nice`（历史）；
- 根据目标模型上下文窗口动态调整。

### v0.5 — 多项目 / worktree / 冲突

- 项目注册表 + 历史路径别名；
- `git worktree` 感知；
- 变更文件交集冲突检测；
- 交接包签名/校验，防篡改；
- 桥接 UI（DSH 插件按钮 + Codex hook 状态）。

### v1.0 — 稳定化

- 版本矩阵：Codex CLI/Desktop、DSH 版本；
- 契约测试：用两边生成的 schema/fixtures 做 CI；
- 可观测性：投递延迟、重复率、失败原因、token 开销；
- 文档/安装器/卸载器（卸载不删会话）；
- 安全审计：redaction、prompt injection、权限。

### 可选方向

- **MCP 桥接**：把 DSH 的会话查询/追加包装成 MCP server，供 Codex 作为工具调用；反过来也可把 Codex 的读取包装成 MCP 给 DSH。适合“agent 主动查询对方历史”，但不是自动上下文同步。
- **ACP 集成**：DSH ACP 作为外部 agent 被编排；适合自动化流水线，不适合桌面接力。
- **多客户端**：同一 handoff 广播到多个 DSH/Codex 会话；需要更强的冲突/租约模型。

---

## 10. 本次验证记录与未验证项

### 已直接验证

- Codex CLI 0.172.0、Desktop 26.1123.92249 / 内部 0.173.0-alpha.4.1；
- `codex --help`、`codex exec --help`、`codex queue --help`、`codex app-server --help`、`codex app-server generate-json-schema`；
- 生成的 app-server JSON Schema：189 个 client request 方法、20 种 ThreadItem、`thread/inject_items` / `thread/queue/add` / `thread/metadata/update` 等参数；
- 读取 Codex rollout：记录类型、`session_meta` 的 git/cwd/cli_version、29 个 thread 全部 paginated；
- 读取 Codex `state_5.sqlite` 的 `threads` 表（只读）；
- 读取 `~/.codex/hooks.json` 结构，确认已有 SessionStart/UserPromptSubmit/Stop 等 hook；
- 读取 DSH 会话文件并解压：27 个 v4 会话、header 字段、事件类型、tool/result `isError`、`workspace/changes` 只是 turn 标记；
- 验证 Node 24 内置 zstd 只解第一帧、Python 3.14 可解多帧、`zstd -dc` 可解多帧；
- 验证 DSH CLI 不能管理 desktop profile；
- 在本调研环境的文件策略下，Codex app-server 启动时无法打开 `~/.codex/goals_1.sqlite`（SQLite WAL 需要写权限），因此未完成真实 RPC 往返；这不能当作 Codex 本身不可用，但说明桥接必须作为独立用户进程运行，不能从受限沙箱里驱动。

### 未直接验证（实现前必须补）

- `codex app-server` 的实际 `initialize` / `thread/read` / `thread/items/list` 往返（沙箱限制；schema 和官方文档已验证，但没有做真实 RPC 往返）；
- Codex Desktop 正在使用的 thread 上并发 `thread/read` 的实际行为（官方文档说 read 不 resume；仍建议实现时验证）；
- `thread/queue/add` 在 Desktop 活线程上的消费时机；
- `thread/inject_items` 注入后的 Desktop UI 呈现（是否显示、是否只在模型上下文）；
- DSH 插件在 desktop profile 中实际挂载 `sessionQuery` / `workspaceRegistry`（实现时用 `cordis_inspect` 或运行时检查）；
- DSH 插件 `agent.inject` / `followup` 在 GUI 中的展示效果；
- DSH `ctx.agents.resume` 与 GUI 已打开会话的所有权交互；
- 两边版本升级后的 schema/格式兼容性；
- 脱敏规则对真实日志的覆盖率。

---

## 11. 参考资料

### 本地安装与源码（只读）

- Codex CLI 包：`~/.nvm/versions/node/v24.21.0/lib/node_modules/@openai/codex/package.json`
- Codex 数据目录：`~/.codex/`（`sessions/`、`archived_sessions/`、`state_5.sqlite`、`thread_history_1.sqlite`、`session_index.jsonl`、`hooks.json`）
- DSH 安装：`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/`
- DSH 会话：`~/.dsh/sessions/<encoded-cwd>/<session-id>/session.v4.jsonl.zstd`
- DSH 官方包 README（在 app.asar 内，可用 Host read 工具读取）：
  - `@deepseek-ai/dsh-sdk-protocol/README.md`
  - `@deepseek-ai/dsh-sdk-jsonrpc-server/README.md`
  - `@deepseek-ai/dsh-agent/README.md`
  - `@deepseek-ai/dsh-session/README.md`
  - `@deepseek-ai/dsh-session-query/README.md`
  - `@deepseek-ai/dsh-session-persistence-jsonl/README.md`
  - `@deepseek-ai/dsh-session-format/README.md`
  - `@deepseek-ai/dsh-headless/README.md`
  - `@deepseek-ai/dsh-acp/README.md`
  - `@deepseek-ai/dsh-deepseek-chat-import/README.md`
  - `@deepseek-ai/dsh-official-bundles/README.md`
  - `@deepseek-ai/dsh-workspace/README.md`
  - `@deepseek-ai/dsh-agent-preset/skills/dsh-doc/references/*.md`

### 官方文档（外部）

- Codex App Server：<https://learn.chatgpt.com/docs/app-server>
- Codex Hooks：<https://learn.chatgpt.com/docs/hooks>
- Codex CLI：<https://learn.chatgpt.com/docs/codex/cli>
- Codex 非交互模式（`codex exec --json`）：<https://learn.chatgpt.com/docs/non-interactive-mode>
- Codex SDK：<https://learn.chatgpt.com/docs/codex-sdk>
- Codex CLI 命令参考（含 `codex queue`）：<https://learn.chatgpt.com/docs/developer-commands>
- Codex 开源 app-server 实现：<https://github.com/openai/codex/tree/main/codex-rs/app-server>
- DeepSeek Harness 仓库：<https://github.com/deepseek-ai/deepseek-harness>

---

## 12. 一句话建议

**先做“只读 handoff + 两端进程内注入”的窄 MVP：Codex 用 hooks，DSH 用插件，中间用文件 mailbox + SQLite 账本；不要试图镜像会话、不要跨进程写活会话、不要按 cwd 硬配项目。** 这个方案完全落在两边官方公开能力上，能最快验证“接力开发”是否真的省事，再决定是否投入历史导入、实时同步和 UI。
