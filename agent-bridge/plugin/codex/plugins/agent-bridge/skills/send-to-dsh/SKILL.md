---
name: send-to-dsh
description: 用户明确要求把当前 Codex 聊天交接给配对的 DeepSeek Harness 会话时使用。
---

在用户主动发起交接后，在当前聊天的项目目录中运行 `codex-dsh-bridge switch-dsh --project .`。命令从 `CODEX_THREAD_ID` 获取当前会话，自动配对并切到 DSH。如果用户要求交给 WorkBuddy，则运行 `codex-dsh-bridge switch-workbuddy --project . --client codex`，把历史直接写入配对的 WorkBuddy 会话并打开。

macOS 上若命令不在 PATH 中，用 `"$HOME/.local/bin/codex-dsh-bridge"` 运行子命令。

返回 `queued` 表示消息已排队，尚未确认收取。可以用 `codex-dsh-bridge inbox --client dsh` 查询待收状态。

缺少二进制或配对时，说明当前失败原因，保留已有配对。无需手动复制聊天文字。
