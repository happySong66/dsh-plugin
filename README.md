# DeepSeek Harness 插件

| 想做什么                                               | 选哪个插件                                                                                              |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| 把几项工作排好顺序，让 DSH 逐项执行，失败时自动重试    | [任务队列](dsh-flow-queue/README.md) · [使用手册](dsh-flow-queue/docs/使用手册.md)                      |
| 在 Codex、DSH、WorkBuddy 之间交接同一项目的对话 | [AgentBridge](codex-dsh-bridge/README.md) · [macOS 安装](codex-dsh-bridge/docs/install-macos.md) |

两个插件可以单独使用。任务队列只装在 DSH 里。双向切换还需要安装 Codex 插件和配套命令行工具，具体步骤见 [Bridge 安装说明](codex-dsh-bridge/README.md#环境与安装)。`codex-dsh-bridge` 还带一个 Wails + Vue 桌面应用 **AgentBridge**（Windows 安装包；macOS 用 `wails3 task darwin:package:dmg` 生成 DMG），Codex 额度用完、输入框发不了消息时，可以在应用里选会话并通过「切换」菜单切到目标客户端（DSH / WorkBuddy / Codex）。切换到 WorkBuddy 时桥接会把历史写成 WorkBuddy 原生消息，打开后可以直接继续对话。

## 安装任务队列

在 DSH 的 **插件 → 添加插件** 中搜索 `dsh-flow-queue`，选择 npm 来源并启用。打开左侧栏的 **任务队列**，选中项目，添加第一项任务。

仓库里的代码可能比已发布版本更新。要使用当前源码中的**图形化重试设置、会话接管和任意位置插入任务**，请在添加插件时选择本地目录 [dsh-flow-queue/](dsh-flow-queue/)。选择插件子目录即可，仓库根目录中还有另一个独立插件。

### 从 DSH 发现页安装

在 DSH 启用自定义插件索引后，打开 **发现 → 添加索引源**，填入以下地址。

```text
https://raw.githubusercontent.com/happySong66/dsh-plugin/main/index.json
```

[插件索引](index.json) 目前只收录任务队列。索引安装使用指定的 Git 提交，npm 安装跟随 npm 的发布版本。升级前先暂停队列并等当前任务结束；从 0.2.x 升级时旧队列会自动转换为通用队列，并保留一份 `.legacy.bak` 备份。切换来源时，先移除原插件，再从新来源安装。队列数据保存在本机 `~/.dsh/flow-queue/`。

## 开发与验证

从仓库根目录执行相应命令。任务队列使用 Node.js 22 或更高版本，无需构建。Bridge 的完整验证步骤见[开发与验证](codex-dsh-bridge/README.md#开发与验证)。

```bash
(cd dsh-flow-queue && node --test)
(cd codex-dsh-bridge && go test ./... && go vet ./... && go build ./...)
```

### 发布任务队列

1. 更新 [package.json](dsh-flow-queue/package.json) 的版本号，测试后提交插件代码。
2. 在插件目录执行 `npm pack --dry-run` 检查文件清单，确认后执行 `npm publish`。
3. 工作区干净时，在仓库根目录执行 `node scripts/sync-index.mjs dsh-flow-queue`。脚本会用当前提交和版本号生成索引记录。
4. 核对并提交索引，确保远端仓库中可以访问索引指向的提交。

## 许可证

[MIT](LICENSE)
