---
name: send-to-dsh
description: 用户明确要求把当前 Codex 聊天交接给配对的 DeepSeek Harness 会话时使用。
---

在用户主动发起交接后，在当前聊天的项目目录中运行 `codex-dsh-bridge switch-dsh --project .`。命令从 `CODEX_THREAD_ID` 获取当前会话，自动配对并切到 DSH。如果用户要求交给 WorkBuddy，则运行 `codex-dsh-bridge switch-workbuddy --project . --client codex`，把历史直接写入配对的 WorkBuddy 会话并打开。

macOS 桌面会话如果找不到命令，使用安装器提供的 `"$HOME/.local/bin/codex-dsh-bridge"` 运行同样的子命令。

当命令返回 `queued` 时，告诉用户 DSH 正在打开配对会话。可以用 `codex-dsh-bridge inbox --client dsh` 查询待收状态。

缺少二进制或配对时，说明当前失败原因，保留已有配对。桥接器直接从 Codex 读取聊天文字，交接过程由桥接器处理消息。
