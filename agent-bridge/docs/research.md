# 客户端存储记录

早期调研使用 Codex CLI 0.172.0 和 Desktop 26.1123.92249。以下记录用于排查版本差异。升级后可用[集成测试](../CODEX_HANDOFF.md#本地集成测试)复查。

## Codex

早期样本里，`state_5.sqlite` 的 `threads` 表能定位会话，rollout 文件中的 `session_meta` 包含工作目录和 CLI 版本。长历史可能分页，检查缺失消息时要核对最后一页。早期探测还遇到过 SQLite 无法创建 WAL 的情况，复测时应确认临时目录可写。

当前桥接通过 [app-server](https://github.com/openai/codex/tree/main/codex-rs/app-server) 读取历史。返回 Codex 时由 hook 提供上下文，不直接改写 rollout。

## DeepSeek Harness

早期检查的 27 个 v4 会话使用多帧 zstd。样本中 Node 24 的内置解压只读出首帧，`zstd -dc` 能读出多帧。手工检查时只见文件头，不能据此判定会话为空。

桌面插件通过 DSH 的会话持久化接口写入。目标会话已被进程加载时，先保留待收消息。此前的集成测试使用 DSH 0.3.0-rc.4 的 `deriveEventMessage` 验证事件能还原成消息。升级时可对照 [DSH 源码](https://github.com/deepseek-ai/deepseek-harness)检查事件格式。

## WorkBuddy

会话列表依赖 `workbuddy.db` 中的 `sessions` 索引，正文保存在项目目录的 JSONL 文件。列表里看不到会话时先查索引，能打开但缺消息时再查文件。

桥接写入的消息带有 `providerData.importedFrom = "codex-dsh-bridge"` 和 `codex-dsh-bridge-` 前缀。读取时跳过这些记录，从用户消息的 `<user_query>` 中取正文。目标状态为 `working` 时暂停写入。排查兼容性时同时核对[读写实现和测试](../internal/workbuddy/)，尤其是数据库字段和原生导入格式。
