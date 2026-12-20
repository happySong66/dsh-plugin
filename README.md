# DSH Plugin

这里集中维护两个用于 **DeepSeek Harness（DSH）** 的插件。每个插件目录都有独立的 README，说明自己的安装、使用、配置和验证方式。

## 插件一览

| 插件 | 组成 | 功能 |
| --- | --- | --- |
| [`dsh-flow-queue`](dsh-flow-queue/README.md) | DSH 组合包（Host 插件 + Web 界面） | 把计划拆成按顺序执行的串行任务。每项任务在全新 DSH 会话中执行，验收通过后才派发下一项；支持侧栏图形页面和 `/flow` 命令。 |
| [`codex-dsh-bridge`](codex-dsh-bridge/README.md) | Go CLI + Codex 插件 + DSH 插件 | 在同一项目的 Codex 与 DSH 会话之间交接文字历史，用「切到 DSH」和「切回 Codex」完成双向切换。 |

两个插件互相独立，可以只安装其中一个。

## 仓库结构

```text
dsh-plugin/
├── README.md                    # 本文件
├── dsh-flow-queue/              # 任务队列插件
│   ├── README.md                # 使用和开发入口
│   ├── src/                     # Host 插件、状态机、客户端页面
│   ├── test/                    # node --test 测试
│   ├── docs/使用手册.md          # 图形界面与命令教程
│   └── examples/                # 可直接粘贴的计划 JSON
└── codex-dsh-bridge/            # Codex × DSH 文字会话桥接
    ├── README.md                # 使用和开发入口
    ├── cmd/                     # Go CLI 与 Codex hook
    ├── internal/                # SQLite 账本、Codex 历史读取
    ├── plugin/codex/            # Codex 插件包
    ├── plugin/dsh/              # DSH Host 与 Client 插件
    ├── scripts/                 # macOS 打包安装、测试脚本
    └── docs/                    # 设计与调研记录
```

## 环境要求

- **DSH Desktop**：当前维护环境使用 0.3.0-rc.4（macOS）。各插件实际验证过的版本和未验证项，见对应 README。
- **`dsh-flow-queue`**：Node.js 22 及以上（DSH 自带运行时即可），没有第三方运行时依赖。
- **`codex-dsh-bridge`**：macOS 或 Windows 桌面端，另需 Codex（带 CLI 与 hook 支持）。只有从源码构建时才需要 Go 1.24+；仓库不提交 `bin/`、`dist/` 下的编译产物。
- 两个插件都通过 DSH 的本机接口工作，不启动独立服务，也不监听额外端口；桥接数据保存在本机文件中，使用前请确认本机可信。
- 从 Gitee 的 SSH 地址安装时，运行 DSH 的机器需要有可用的 SSH key。

## 安装

推荐在 DSH 的 **插件 → 添加插件** 中选择插件目录；也可以使用 DSH CLI。下面的示例假设 `dsh` 命令已在 `PATH` 中。macOS 上如果命令不在 `PATH`，可以用应用内 CLI 的完整路径：

```text
/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh
```

把下面命令中的 `dsh` 换成这个路径（记得给路径加引号）即可。

### 从 Git 远程安装

DSH 的 Git 安装会记录并锁定到指定 commit，安装后不再依赖本地仓库目录，因此适合长期使用。先把 `<commit>` 换成实际提交（例如在克隆目录执行 `git rev-parse HEAD`）：

```bash
# 只安装 monorepo 中的 dsh-flow-queue 子目录
dsh plugin --profile desktop add \
  'git+ssh://git@gitee.com:happySong66/dsh-plugin.git#<commit>&path:/dsh-flow-queue'
```

注意：

- 地址中 `&` 是 shell 控制符，必须给整个地址加引号。
- DSH 需要固定到完整的 commit，不要用分支名代替。
- `codex-dsh-bridge` 包含三个需要分别安装的部分，请按[它的安装章节](codex-dsh-bridge/README.md#环境与安装)操作，不能作为单个 DSH 包直接安装。

### 从本地目录安装

```bash
git clone git@gitee.com:happySong66/dsh-plugin.git
cd dsh-plugin
dsh plugin --profile desktop add ./dsh-flow-queue
```

也可以在 DSH 的 **插件 → 添加插件** 中选择 `dsh-flow-queue/` 目录。安装后在插件页确认 **任务队列**（英文界面 **Flow queue**）已启用；左侧栏会出现同名入口。

### 更新

- 本地目录安装：拉取代码后在插件页重新启用该 bundle，或重启 DSH。
- Git 安装：把 `<commit>` 换成新提交后重新执行安装。
- 更新 `dsh-flow-queue` 前，建议先暂停队列并等待当前项结束，避免重载插件时打断正在执行的任务。队列状态保存在 `~/.dsh/flow-queue/`，不会因插件重载或升级丢失。

## 开发与测试

```bash
# dsh-flow-queue
cd dsh-flow-queue && node --test

# codex-dsh-bridge
cd codex-dsh-bridge && go test ./... && go vet ./... && go build ./...
```

`codex-dsh-bridge` 还有依赖 DSH 包目录的 DSH 集成测试和界面测试，具体命令见其 README 的「开发与验证」一节。`dsh-flow-queue` 不需要构建步骤；`codex-dsh-bridge` 的 macOS 打包脚本见该目录的安装说明。

## 文档

- [dsh-flow-queue 说明](dsh-flow-queue/README.md) · [使用手册](dsh-flow-queue/docs/使用手册.md) · [示例计划](dsh-flow-queue/examples/project.json)
- [codex-dsh-bridge 说明](codex-dsh-bridge/README.md) · [macOS 安装说明](codex-dsh-bridge/docs/install-macos.md)
- [开发交接记录](codex-dsh-bridge/CODEX_HANDOFF.md) · [设计记录](codex-dsh-bridge/docs/plan.md) · [调研记录](codex-dsh-bridge/docs/research.md)

`CODEX_HANDOFF.md`、`docs/plan.md` 和 `docs/research.md` 是开发过程中的设计与事实记录，其中部分内容可能早于当前实现；如果与 README 或源码冲突，以后两者为准。
