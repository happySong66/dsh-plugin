# AgentBridge 维护说明

先用 [README](README.md#命令行排障) 里的 `status` 核对项目和目标会话。排查漏消息时，分开检查历史读取、账本投递和客户端显示。打开了窗口，只能说明导航成功。

## 从入口跟到回执

1. Codex 的 `UserPromptSubmit` 进入 [hook.go](cmd/codex-dsh-bridge/hook.go)。独立的切换口令会被拦截。普通消息会触发待收检查。DSH 的入口在 [plugin/dsh](plugin/dsh/)，桌面端的入口在 [internal/bridgeui](internal/bridgeui/)。
2. [switch.go](cmd/codex-dsh-bridge/switch.go) 根据项目和源会话查找配对。检查历史缺失时，对照 [Codex 读取器](internal/codex/) 或 [WorkBuddy 读写器](internal/workbuddy/) 的过滤规则。导回原客户端时要跳过桥接生成的消息，否则来回切换会重复追加。
3. [账本](internal/ledger/)保存原消息和接收状态。[第 5 次迁移](internal/ledger/005.sql)把目标客户端纳入唯一键。同一消息发给 DSH 和 WorkBuddy 各算一次，重发给同一目标会话才算重复。
4. Codex 的 hook 输出上下文后按投递 ID 确认。收到回执表示 hook 已输出这批消息，不能据此判断模型是否已回复。DSH 和 WorkBuddy 还要检查目标会话能否写入，详见[客户端存储记录](docs/research.md)。

## 本地集成测试

先跑[常规测试](README.md#开发与验证)。下面两个脚本分别检查 Codex 历史接口和 DSH 历史回放。前者需要 Codex CLI，使用临时 `CODEX_HOME`。后者使用临时账本和会话。

```bash
node scripts/probe-codex-history.mjs
go build -o bin/codex-dsh-bridge ./cmd/codex-dsh-bridge
node scripts/test-dsh-handoff.mjs '<DSH 的 @deepseek-ai 目录>' ./bin/codex-dsh-bridge
```

DSH 包目录应包含 `cordis`、`dsh-session`、`dsh-session-persistence-jsonl` 和 `dsh-session-title`。macOS 下如果目录在 `app.asar` 内，可在 DSH 终端里把最后一条命令的 `node` 换成 `ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE"`。

涉及客户端升级或安装包改动时，再做[桌面端检查](docs/plan.md)。
