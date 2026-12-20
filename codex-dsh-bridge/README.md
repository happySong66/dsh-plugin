# codex-dsh-bridge

在 Codex 和 DeepSeek Harness（DSH）之间来回切换，继续同一个项目的工作。每个项目自动绑定一对会话，日常切换无需找会话 ID 或打开终端。

## 安装

### Windows

如果你在当前工作区使用，桥接程序已经构建到 `bin`。平时安装插件可以直接在客户端操作。

1. **安装 Codex 插件。** 在 Codex 桌面端点「添加项目」，选 `D:\project\codex-dsh-bridge`。已经添加过就直接切到这个项目。打开「插件」，选来源 **Codex × DSH Bridge**，点进 `codex-dsh-bridge` 后点「安装」。
2. **安装 DSH 插件。** 在 DSH 的插件管理里选择本项目下的 `plugin/dsh` 文件夹。如果界面要求填写安装来源，使用 `file:D:/project/codex-dsh-bridge/plugin/dsh`。
3. **设置桥接程序的位置。** 在 Windows 开始菜单搜索「编辑帐户的环境变量」，编辑用户变量 `Path`，添加 `D:\project\codex-dsh-bridge\bin`。如果项目放在其他目录，用实际的 `bin` 路径。
4. **重启两个客户端。** 在 Codex 按提示审核并信任桥接插件的 hook。

### macOS

需要已安装 Codex CLI 和 DSH Desktop。Apple Silicon（M 系列）用 `codex-dsh-bridge-macos-arm64.tar.gz`，Intel Mac 用 `codex-dsh-bridge-macos-amd64.tar.gz`。在源码目录里，两个包位于 `dist`。

1. 解压，双击 **Install.command**。它会安装桥接程序和 Codex 插件。若双击启动的终端找不到 `codex`，在能运行 Codex CLI 的终端进入解压目录，运行 `sh ./install.sh`。
2. 把安装器显示的 `file:…/dsh` 路径粘贴到 DSH 插件管理的安装入口，然后重启 DSH。
3. 打开 Codex，按提示审核并信任桥接插件的 hook。更新后若出现重新审核提示，再审核一次。

## 日常切换

在两个客户端使用**同一个项目目录**。第一次交接传已有的文字对话，之后只补传新增消息。

- **Codex → DSH**。在当前聊天发送 **切到 DSH** 或 **切换到 DSH**。已信任的 hook 会在本机接管这条指令，不调用模型。程序自动打开 DSH 的目标会话，并带上聊天标题和逐条文字历史。已命名的 DSH 会话保留自己的标题。
- **DSH → Codex**。在 DSH 输入框的模型选择旁点 **切回 Codex**。程序打开配对的 Codex 聊天，下一条正常消息会自动带上 DSH 历史。如果先从 DSH 发起，会找同目录下最近使用的 Codex 聊天。这个方向的历史进入模型上下文，Codex 的聊天时间线暂时没有逐条展示。

Windows 上，如果 Codex 输入框无法发送，双击本项目的 `scripts/switch-to-dsh.cmd`。它在本机直接转送这个项目的已配对 Codex 聊天。第一次切换时会用同目录最近的聊天。

桥接记录默认保存在用户目录的 `.codex-dsh-bridge/ledger.sqlite`，升级时继续沿用。交接传用户和助手的文字，附件和工具的内部数据留在原会话。

## 常见问题

- **Codex 插件页看不到来源。** 确认打开的是本仓库的根目录，再重启 Codex，从这个项目打开「插件」。
- **切换没有反应。** 确认两端插件已启用，Codex hook 已审核。Windows 还要确认用户 `Path` 包含桥接程序所在的 `bin` 目录，并已重启客户端。
- **DSH 能打开对话，但暂时看不到新增消息。** 如果目标会话已被 DSH 的运行进程加载，插件会打开原会话并保留待收消息。DSH 释放该会话后再写入；需要立即补齐时，等 DSH 正在运行的工作结束，退出并重新打开 DSH。
- **项目提示已经配对。** 每个项目只保存一对会话，从已配对的会话切换即可。确实需要换绑时，再用下面的排障命令。

## 重新构建和排障

本节仅在从源码重新构建、打包或手动检查时使用。

**重新构建 Windows 桥接程序。** 在项目根目录运行：

```powershell
go build -o bin/codex-dsh-bridge.exe ./cmd/codex-dsh-bridge
```

**重新生成 macOS 安装包。** 在有 Go 和 Python 的机器上执行 `python scripts/package-macos.py`。两个包都包含桥接程序、两端插件和本说明。

**检查或修改项目配对。** 在要交接的项目目录运行：

```powershell
codex-dsh-bridge status --project .
codex-dsh-bridge pair --project . --codex 'Codex 会话 ID' --dsh 'DSH 会话 ID'
```

两端也可以使用相同的 `CODEX_DSH_BRIDGE_HOME` 指定独立账本目录。DSH 可以用 `CODEX_DSH_BRIDGE_COMMAND` 指定桥接程序的绝对路径。

## 验证

- `go test ./...`、`go vet ./...` 和 `go build ./...`。
- `node scripts/test-dsh-handoff.mjs <DSH 的 @deepseek-ai 包目录> <桥接二进制>`。使用临时 SQLite 和 DSH 测试会话验证插件挂载、角色顺序、待收状态、回执中断和反向过滤。
- `node scripts/test-dsh-switch-ui.mjs`。模拟 DSH 界面导航和回程按钮行为。

已在 Windows 验证 Codex 会话读取、插件发现和 DSH 存储回读，并检查了两个 macOS 包。实际 Mac 桌面端的完整往返仍待实测。
