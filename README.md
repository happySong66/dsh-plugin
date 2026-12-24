# DeepSeek Harness 插件

- [任务队列](dsh-flow-queue/README.md)按顺序或依赖运行同一工作区的任务。每项使用独立会话，支持漏标补询、无人值守多模型接管、等待输入超时、现场保护、云端每日预算、健康检查与已归档队列查看。操作示例见[使用手册](dsh-flow-queue/docs/使用手册.md)，0.4.0 历史交付与宿主能力说明见[交付说明](dsh-flow-queue/docs/交付说明-无人值守与完成确认.md)。
- [AgentBridge](agent-bridge/README.md)在 Codex、DSH 和 WorkBuddy 之间传递文字对话。Codex 无法发消息时，也可以从桌面应用选中聊天，切到 DSH 或 WorkBuddy。

两个插件可以单独安装。下面的 npm 包和发现页索引只提供任务队列。AgentBridge 需要本机命令行程序，安装步骤见 [macOS](agent-bridge/README.md#macos-安装) 和 [Windows](agent-bridge/README.md#windows-安装)。

## 安装任务队列

在 DSH 的 **插件 → 添加插件** 中搜索 `dsh-flow-queue`，选择 npm 来源并启用（最低 DSH 版本 0.2.3，`engines.dsh: ">=0.2.3"`）。打开左侧栏的 **任务队列**，选中项目，添加第一项任务。

要试用仓库里的改动，在添加插件时选择本地目录 [dsh-flow-queue/](dsh-flow-queue/)。

### 从 DSH 发现页安装

在 DSH 启用自定义插件索引后，打开 **发现 → 添加索引源**，填入以下地址。

```text
https://raw.githubusercontent.com/happySong66/dsh-plugin/main/index.json
```

[插件索引](index.json) 目前只收录任务队列。索引安装使用指定的 Git 提交，npm 安装跟随 npm 的发布版本。升级前先暂停队列并等当前任务结束；从 0.2.x 升级时旧队列会自动转换为通用队列并保留 `.legacy.bak` 备份，从 0.3.3 升级时会升级为 v2 状态协议并保留 `.upgrade.bak` 备份，旧队列不会自动开启补询、无人值守或云端授权。切换来源时，先移除原插件，再从新来源安装。队列数据保存在本机 `~/.dsh/flow-queue/`。

## 开发与验证

以下命令在仓库根目录用 Bash 或 Zsh 执行。队列测试会写入用户目录，因此示例临时指定了 HOME。任务队列使用 Node.js 22 或更高版本，无需构建。Bridge 的完整验证步骤见[开发与验证](agent-bridge/README.md#开发与验证)。

```bash
(cd dsh-flow-queue && HOME="$(mktemp -d)" node --test)
(cd agent-bridge/frontend && npm ci && npm run build)
(cd agent-bridge && go test ./... && go vet ./... && go build ./...)
```

### 发布任务队列

1. 更新 [package.json](dsh-flow-queue/package.json) 的版本号，测试后提交插件代码。
2. 在插件目录执行 `npm pack --dry-run` 检查文件清单，确认后执行 `npm publish`。
3. 工作区干净时，在仓库根目录执行 `node scripts/sync-index.mjs dsh-flow-queue`。脚本会用当前提交和版本号生成索引记录。
4. 核对并提交索引，确保远端仓库中可以访问索引指向的提交。

## 许可证

[MIT](LICENSE)
