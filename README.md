# DSH Plugin

这里集中维护两个用于 **DeepSeek Harness（DSH）** 的插件。每个插件目录都有独立的 README，说明自己的安装、使用、配置和验证方式。

GitHub 仓库：<https://github.com/happySong66/dsh-plugin>

## 插件一览

| 插件                                             | 组成                               | 功能                                                                                                                     |
| ------------------------------------------------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| [`dsh-flow-queue`](dsh-flow-queue/README.md)     | DSH 组合包（Host 插件 + Web 界面） | 把计划拆成按顺序执行的串行任务。每项任务在全新 DSH 会话中执行，验收通过后才派发下一项；支持侧栏图形页面和 `/flow` 命令。 |
| [`codex-dsh-bridge`](codex-dsh-bridge/README.md) | Go CLI + Codex 插件 + DSH 插件     | 在同一项目的 Codex 与 DSH 会话之间交接文字历史，用「切到 DSH」和「切回 Codex」完成双向切换。                             |

两个插件互相独立，可以只安装其中一个。

## 仓库结构

```text
dsh-plugin/
├── README.md                    # 本文件
├── index.json                   # DSH 插件索引（发现页与更新）
├── scripts/sync-index.mjs       # 发布时同步索引版本与 commit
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

## 多插件与更新

仓库按 monorepo 维护：每个插件有独立子目录和 `package.json`，作为独立的 DSH bundle 安装、启用和更新。

DSH 按 bundle 的包名识别和更新插件，而不是按仓库目录。插件索引中每个 `name` 有自己的 `versions`、`source.commit` 和 `source.path`，`updateBundle` 只替换该 `name` 对应的已安装依赖（固定到新的完整 commit）。因此只给 A 插件升版本、并让索引里 A 的新版本指向新提交时，DSH 只会把 A 标为可更新；B、C 的已安装版本和固定 commit 不变。

更新渠道由**安装时的 spec** 决定：Git 安装按索引里的 `source.commit` 更新，npm 安装按 npm 上的新版本更新。DSH 不会因为同名包后来发布到 npm，就自动把已安装的 Git 版本换成 npm 源。要从索引的 Git 安装切换到 npm 安装，先在插件详情页卸载、再到 **插件 → 添加插件** 输入 `dsh-flow-queue`；队列状态在 `~/.dsh/flow-queue/`，卸载和重装不会丢。

后续新增插件时保持这些约定：

- 包名和 DSH 插件条目 id 全仓库唯一，各插件的 SemVer 版本独立维护。
- 每个插件的 Git 安装地址固定到完整 commit，并带 `path:/<插件目录>`。
- 发布时只提升改动插件的 `version`；索引里该插件的 `source.commit` 指向包含该版本号的提交，其它插件条目保持原样。
- 每个插件必须自包含，不依赖 `workspace:` 或插件目录外的源码；不要跨包共享可变状态。

### DSH 插件索引

根目录的 [`index.json`](index.json) 是 DSH「发现」页读取的插件索引。目前它只收录可以独立安装的 DSH bundle `dsh-flow-queue`；`codex-dsh-bridge` 还需要 Codex 插件和 Go CLI，不能只靠 DSH 插件索引安装。

在其他机器上：

1. 打开 DSH 的 **插件** 页，在实验性插件中启用 **自定义插件索引**；
2. 打开 **发现 → 添加索引源**，填入下面的地址；
3. 在索引里看到「任务队列」有新版本后点更新，DSH 会自动拉取 `index.json` 中固定的提交并重载插件。

```text
https://raw.githubusercontent.com/happySong66/dsh-plugin/main/index.json
```

当前维护的 DSH profile 已经添加了这个索引源；`dsh-flow-queue` 本身已从 Git 源切换为 npm 官方源安装的 0.2.4。

发布新版本时：

1. 只修改目标插件的 `package.json` 的 `version`，然后提交；
2. 在插件目录执行 `npm publish`（`package.json` 不能是 `private`；npm 要求账号启用 2FA，或使用启用了 Bypass 2FA 的 Granular Access Token）；
3. 在仓库根目录运行 `node scripts/sync-index.mjs dsh-flow-queue`，把新版本号、当前 HEAD 的 commit 和提交时间写入 `index.json`；
4. 提交 `index.json` 并推送到 GitHub 和 Gitee。

其它插件的索引条目和固定 commit 不动，DSH 只会把版本号变大的插件标为可更新。DSH 在打开或刷新「发现」时读取索引，成功读取的索引会缓存约 10 分钟，可以点刷新绕过。它不会在后台轮询 Git 仓库。

## 环境要求

- **DSH Desktop**：当前维护环境使用 0.3.0-rc.4（macOS）。各插件实际验证过的版本和未验证项，见对应 README。
- **`dsh-flow-queue`**：Node.js 22 及以上（DSH 自带运行时即可），没有第三方运行时依赖。
- **`codex-dsh-bridge`**：macOS 或 Windows 桌面端，另需 Codex（带 CLI 与 hook 支持）。只有从源码构建时才需要 Go 1.24+；仓库不提交 `bin/`、`dist/` 下的编译产物。
- 两个插件都通过 DSH 的本机接口工作，不启动独立服务，也不监听额外端口；桥接数据保存在本机文件中，使用前请确认本机可信。
- 仓库是公开的，按 GitHub 的 HTTPS 地址安装不需要登录；如果改用 SSH 地址，需要配置好可用的 GitHub SSH key。

## 安装

推荐在 DSH 的 **插件 → 添加插件** 中输入 `dsh-flow-queue` 从 npm 安装；也可以按 Git 地址、本地目录安装，或使用 DSH CLI。下面的示例假设 `dsh` 命令已在 `PATH` 中。macOS 上如果命令不在 `PATH`，可以用应用内 CLI 的完整路径：

```text
/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh
```

把下面命令中的 `dsh` 换成这个路径（记得给路径加引号）即可。

### 从 npm 安装

`dsh-flow-queue` 已发布到 npm。在 DSH 的 **插件 → 添加插件** 输入 `dsh-flow-queue`，安装源选 npm 官方源或中国大陆镜像源并点安装。也可以用 CLI：

```bash
dsh plugin --profile desktop add dsh-flow-queue
```

### 从 Git 远程安装

DSH 的 Git 安装会记录并锁定到指定 commit，安装后不再依赖本地仓库目录，因此适合长期使用。先把 `<commit>` 换成实际提交（例如在克隆目录执行 `git rev-parse HEAD`）：

```bash
# 只安装 monorepo 中的 dsh-flow-queue 子目录
dsh plugin --profile desktop add \
  'git+https://github.com/happySong66/dsh-plugin.git#<commit>&path:/dsh-flow-queue'
```

注意：

- 地址中 `&` 是 shell 控制符，必须给整个地址加引号。
- DSH 需要固定到完整的 commit，不要用分支名代替。
- `codex-dsh-bridge` 包含三个需要分别安装的部分，请按[它的安装章节](codex-dsh-bridge/README.md#环境与安装)操作，不能作为单个 DSH 包直接安装。

### 从本地目录安装

```bash
git clone https://github.com/happySong66/dsh-plugin.git
cd dsh-plugin
dsh plugin --profile desktop add ./dsh-flow-queue
```

也可以在 DSH 的 **插件 → 添加插件** 中选择 `dsh-flow-queue/` 目录。安装后在插件页确认 **任务队列**（英文界面 **Flow queue**）已启用；左侧栏会出现同名入口。

### 更新

- npm 安装：DSH 插件详情页的「版本」区块会列出 npm 上新版本，可以直接点「更新」。
- 切换安装来源不会自动发生：改从 npm 安装（或改回索引 Git 安装）前要先卸载当前 bundle，再按上面相应的方式重新安装。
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

代码格式和静态检查：

```bash
npx prettier@3.6.2 --check .
npx markdownlint-cli2@0.18.1 '**/*.md' '#**/node_modules'
gofmt -l codex-dsh-bridge
black --check codex-dsh-bridge/scripts/package-macos.py
```

格式约定见 `.editorconfig` 和 `.prettierrc.json`；Markdown 的行宽规则已关闭，适合中文长段落。

## 文档

- [dsh-flow-queue 说明](dsh-flow-queue/README.md) · [使用手册](dsh-flow-queue/docs/使用手册.md) · [示例计划](dsh-flow-queue/examples/project.json)
- [codex-dsh-bridge 说明](codex-dsh-bridge/README.md) · [macOS 安装说明](codex-dsh-bridge/docs/install-macos.md)
- [开发交接记录](codex-dsh-bridge/CODEX_HANDOFF.md) · [设计记录](codex-dsh-bridge/docs/plan.md) · [调研记录](codex-dsh-bridge/docs/research.md)

`CODEX_HANDOFF.md`、`docs/plan.md` 和 `docs/research.md` 是开发过程中的设计与事实记录，其中部分内容可能早于当前实现；如果与 README 或源码冲突，以后两者为准。

## 许可证

本仓库采用 [MIT 许可证](LICENSE)。
