# dsh-plugin

我的 DeepSeek Harness（DSH）插件仓库。

## 插件

- [`dsh-flow-queue/`](dsh-flow-queue/README.md)：把计划交给多个全新 DSH 会话顺序执行的任务队列插件，内置 T25A 工作流。
- [`codex-dsh-bridge/`](codex-dsh-bridge/README.md)：Codex 与 DSH 之间的桥接工具和插件。

## 安装

在 DSH 的 profile 中链接本地插件目录，例如：

```bash
DSH="/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh"
"$DSH" plugin --profile desktop add ./dsh-flow-queue
```

每个插件自己的 README 中有更完整的安装、配置与使用说明。
