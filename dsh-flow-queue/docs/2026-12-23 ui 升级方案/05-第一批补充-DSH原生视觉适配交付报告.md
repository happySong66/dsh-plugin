# 第一批补充交付报告：DSH 原生视觉适配

日期：2026-12-23
范围：仅第一批补充视觉适配整改。未进入第二批，未修改调度器、引擎、配置校验、默认值、持久化格式或任何后端接口；工作台布局、独立设置抽屉和全部现有功能均保留。

## 1. 整改目标与基线

- 整改前基线：第一批交付版本（`screenshots-dsh/01-before-batch1-light.png`），灰雾蓝主题、卡片式外观、偏传统 Web 后台风格。
- 整改依据：
  - 本机安装的 DeepSeek Harness `0.3.0-rc.4` 主题源码与样式：`dsh-client-ui-theme/src/styles/design-platform.css`、`base.css`、`focus.css`、`corner-shape.css`、`scrollbar.css`；
  - DSH 基础组件样式：`dsh-client-ui-primitives` 的 `Button`、`Input`、`SegmentedControl`、`Tag`、`StateDot`、`Checkbox`、`Modal` 等；
  - 参考页面：DSH 自动化任务页 `dsh-client-ui-schedule/src/client/TaskManagerPage.module.css`；上下文洞察（`dsh-context`）、Git 面板（`@xbzbing/dsh-git-panel`）、多 Agent 编队（`dsh-context` Fleet 页）的本地插件样式与文档截图。
- 预览与验证方式：隔离预览 harness 加载真实 DSH `design-platform.css` / `base.css` / `focus.css` / `scrollbar.css`，使用 `body` 与 `body[data-ds-dark-theme]` 的真实宿主变量，配模拟 85 项快照数据渲染；未改动或触碰真实队列。

## 2. 修改前后截图

| 截图                                         | 说明                                                                   |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| `screenshots-dsh/01-before-batch1-light.png` | 整改前：第一批交付时的浅色界面（灰雾蓝主题、三张卡片、圆角大数字卡片） |
| `screenshots-dsh/02-after-light.png`         | 整改后：浅色桌面 1440×900（白底、黑白灰、扁平分割线、紧凑列表）        |
| `screenshots-dsh/03-after-settings.png`      | 整改后：队列设置抽屉（浅色，黑底白字主按钮、DSH 输入框与复选框）       |
| `screenshots-dsh/04-after-dark.png`          | 整改后：深色宿主主题 `body[data-ds-dark-theme]`                        |
| `screenshots-dsh/05-after-dark-settings.png` | 整改后：深色设置抽屉                                                   |
| `screenshots-dsh/06-after-narrow.png`        | 整改后：500px 窄屏                                                     |
| `screenshots-dsh/07-after-blocked.png`       | 整改后：安全暂停告警状态（红色仅表达错误状态）                         |
| `screenshots-dsh/08-after-empty.png`         | 整改后：空工作区添加任务表单                                           |
| `screenshots-dsh/visual-comparison.png`      | 与 DSH 参考页面（上下文洞察 / Git / 多 Agent 编队）的并排对照板        |

![整改前](screenshots-dsh/01-before-batch1-light.png)

![整改后浅色](screenshots-dsh/02-after-light.png)

![整改后设置抽屉](screenshots-dsh/03-after-settings.png)

![整改后深色](screenshots-dsh/04-after-dark.png)

![整改后窄屏](screenshots-dsh/06-after-narrow.png)

## 3. 与 DSH 参考页面的视觉对比

参考截图位于 `screenshots-dsh/references/`（`dsh-context-dashboard.png`、`dsh-git-changes.png`、`dsh-git-overview.png`、`dsh-fleet-overview.png`），视觉对照板见 `screenshots-dsh/visual-comparison.png`。

| 维度             | DSH 参考页面                                                                                                                                          | 本次任务队列实现                                                                                                                                                                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 主色体系         | 上下文洞察深色为黑/近黑画布 + 中性灰卡片；Git 与编队为白底 + 黑灰文字；无品牌彩色主题                                                                 | 完全移除灰雾蓝主题与 `--fq-accent`；页面/面板/文字/边框全部通过宿主 `--dsw-alias-*` 取黑白灰；所有色值集中在顶部 token 块                                                                                                                         |
| 一级页面标题     | 自动化任务页 `h1` 为 20px / 28px / 500；无角标、无装饰图形                                                                                            | `.fq-title` 改为 20px / 28px / 500，移除顶部品牌图标块与 `DSH Flow Queue` 大写字标，仅保留标题与 12px 辅助说明                                                                                                                                    |
| 主操作按钮       | DSH Button 主按钮：浅色黑底白字（`button-primary-fill` / `label-primary-foreground`），深色白底黑字、悬停反色                                         | `.fq-btn--primary` 直接使用宿主 `button-primary-fill`、`label-primary-foreground`、`button-primary-hover`；高度 32px、圆角 `--dsw-radius-md`(12px)、13px / 500                                                                                    |
| 次要按钮与工具栏 | 自动化任务页头部按钮 32px 高、13px；Git 工具按钮 28px 高、浅色边框、透明/白底                                                                         | `.fq-btn` 默认白底/浅灰 hairline 边框；`.fq-btn--quiet` 透明底、无边框、28px 高，用于顶栏「使用说明 / 刷新」及任务行「插入」图标按钮                                                                                                              |
| 卡片与分割线     | 自动化任务/Git 列表不使用大面积卡片；行之间用留白或细线；上下文洞察使用小圆角数据块                                                                   | 主区三个面板去掉外卡片背景/边框/圆角，改为 16px 垂直留白 + `0.5px` (`--dsh-hairline-width`) 顶部分割线；仅保留 1 块浅灰圆角指标带承载夜间摘要                                                                                                     |
| 数字与信息层级   | 上下文洞察 KPI：标签 11px/600 次级色、数值 20px/600、副说明更小；行标题 500 权重 + 次级摘要                                                           | 进度大数字 28px/600、百分比同字号；摘要标签 11px/600、值 13px/600、副说明 11px；当前任务名称 18px/600；模块标题 14px/600；辅助路径/会话 ID/说明降至 11–12px 分层次级色                                                                            |
| 状态色语义       | 绿=成功/完成、蓝=业务/进行中、橙=警告/重试、红=错误；均带文字或图标，不单靠颜色                                                                       | 复用宿主 `state-business-primary / success / warn / error / idle`；黄/绿/橙/红只出现在状态圆点、状态胶囊、进度条填充、告警块；状态标签采用 DSH Tag 胶囊（11px、10–12% 同色底），同时保留文字与完成勾选图标                                        |
| 工作区选中       | DSH 侧栏选中使用中性色填充，不加重左边条                                                                                                              | 使用宿主 `--dsw-specific-sidebar-nav-item-active`（浅色 rgb(235,238,242) / 深色 rgb(67,69,74)），移除 `inset 3px` 蓝灰左条、边框与阴影；圆角 8px，无队列项弱化为次级文字                                                                          |
| 任务列表         | Git 列表紧凑、无逐行卡片；自动化任务行 hover 中性底色、圆角                                                                                           | 任务行去逐行分割线，2px 间距 + 圆角 8px，hover/当前项使用 4% 中性填充；标题 13px/500；元信息合并为一行 12px 次级文字；已完成行标题与状态弱化；「插入任务」在桌面默认隐藏为 `opacity:0`，悬停/键盘聚焦时显示 28px 图标按钮，窄屏/无 hover 设备常显 |
| 表单与抽屉       | DSH 设置字段：标签 13px/500、提示 12px 三级色、控件 34px 高、0.5px `border-l4`、圆角 12px、输入聚焦变业务蓝；复选框 16px 圆角 4px，选中用主按钮填充色 | 抽屉字段逐项对齐上述规格；复选框自绘为 DSH 样式（浅色黑底白勾、深色白底黑勾）；抽屉标题 16px/500、分类跳转为 28px 透明跳转按钮、头尾 0.5px 分割线；关闭按钮 28px ghost 并自动聚焦                                                                 |

## 4. 实际使用的主题变量及颜色清单

所有颜色仅在 `src/client.js` 的 `const CSS` 顶部 `.fq-page` token 块中出现一次，其他 CSS 规则只引用变量（单元测试断言 token 块之后不存在十六进制 / rgb / rgba 字面量）。优先级：宿主 `--dsw-*` / `--dsh-*` 变量 > 括号内集中兜底值。

| 内部别名                                   | 复用的宿主变量                                                            | 浅色（宿主实际值）                          | 深色（宿主实际值）       |
| ------------------------------------------ | ------------------------------------------------------------------------- | ------------------------------------------- | ------------------------ |
| `--fq-bg`                                  | `--dsw-alias-bg-base`                                                     | rgb(255,255,255)                            | rgb(21,21,23)            |
| `--fq-panel`                               | `--dsw-alias-bg-layer-1`                                                  | rgb(255,255,255)                            | rgb(35,35,36)            |
| `--fq-panel-strong`                        | `--dsw-alias-bg-layer-2`                                                  | rgb(255,255,255)                            | rgb(44,44,46)            |
| `--fq-panel-input`                         | `--dsw-alias-bg-layer-3`                                                  | rgb(255,255,255)                            | rgb(53,54,56)            |
| `--fq-text`                                | `--dsw-alias-label-primary`                                               | rgb(15,17,21)                               | rgb(249,250,251)         |
| `--fq-text-2`                              | `--dsw-alias-label-secondary`                                             | rgb(97,102,107)                             | rgb(207,211,214)         |
| `--fq-text-3`                              | `--dsw-alias-label-tertiary`                                              | rgb(129,133,140)                            | rgb(173,178,184)         |
| `--fq-text-4`                              | `--dsw-alias-label-caption`                                               | rgb(173,178,184)                            | rgb(129,133,140)         |
| `--fq-border`                              | `--dsw-alias-border-l2`                                                   | rgba(0,0,0,.10)                             | rgba(255,255,255,.12)    |
| `--fq-border-soft`                         | `--dsw-alias-border-l1`                                                   | rgba(0,0,0,.04)                             | rgba(255,255,255,.06)    |
| `--fq-border-control`                      | `--dsw-alias-border-l3`                                                   | rgba(0,0,0,.12)                             | rgba(255,255,255,.16)    |
| `--fq-border-strong`                       | `--dsw-alias-border-l4`                                                   | rgba(0,0,0,.16)                             | rgba(255,255,255,.20)    |
| `--fq-hairline`                            | `--dsh-hairline-width`                                                    | 0.5px（DPR 感知）                           | 0.5px（DPR 感知）        |
| `--fq-hover`                               | `--dsw-alias-interactive-bg-hover`                                        | rgba(38,49,72,.06)                          | rgba(255,255,255,.08)    |
| `--fq-selected`                            | `--dsw-specific-sidebar-nav-item-active`                                  | rgb(235,238,242)                            | rgb(67,69,74)            |
| `--fq-subtle`                              | 派生：`color-mix(in srgb, var(--fq-text) 4%, transparent)`                | 4% 主文字色                                 | 4% 主文字色              |
| `--fq-primary-bg`                          | `--dsw-alias-button-primary-fill`                                         | rgb(15,17,21)（黑）                         | rgb(249,250,251)（白）   |
| `--fq-primary-fg`                          | `--dsw-alias-label-primary-foreground`                                    | rgb(255,255,255)（白）                      | rgb(15,17,21)（黑）      |
| `--fq-primary-hover`                       | `--dsw-alias-button-primary-hover`                                        | rgb(67,69,74)                               | rgb(235,238,242)         |
| `--fq-link`                                | `--dsw-alias-link`                                                        | rgb(65,118,230)                             | rgb(122,170,255)         |
| `--fq-running`                             | `--dsw-alias-state-business-primary`                                      | rgb(65,118,230)                             | rgb(122,170,255)         |
| `--fq-done`                                | `--dsw-alias-state-success-primary`                                       | rgb(34,197,94)                              | rgb(34,197,94)           |
| `--fq-retry`                               | `--dsw-alias-state-warn-primary`                                          | rgb(245,158,11)                             | rgb(245,158,11)          |
| `--fq-fail`                                | `--dsw-alias-state-error-primary`                                         | rgb(236,19,19)                              | rgb(242,90,90)           |
| `--fq-idle`                                | `--dsw-alias-state-idle-primary`                                          | rgb(212,212,212)                            | rgb(84,85,87)            |
| `--fq-focus`                               | `--dsw-focus-ring-color`（缺省回退 `--dsw-alias-state-business-primary`） | 业务蓝                                      | 业务蓝                   |
| `--fq-focus-width`                         | `--dsw-focus-ring-width`                                                  | 2px                                         | 2px                      |
| `--fq-mask`                                | `--dsw-alias-bg-mask-1`                                                   | rgba(0,0,0,.24)                             | rgba(0,0,0,.50)          |
| `--fq-radius-card` / `--fq-radius-control` | `--dsw-radius-md`                                                         | 12px                                        | 12px                     |
| `--fq-radius-sm`                           | `--dsw-radius-sm`                                                         | 8px                                         | 8px                      |
| `--fq-radius-xs`                           | `--dsw-radius-xs`                                                         | 4px                                         | 4px                      |
| `--fq-font`                                | `--dsw-font-family` → `--dsh-font-family-text(-default)`                  | DSH 默认文字栈（含 PingFang / YaHei 回退）  | 同左（跟随宿主字体设置） |
| `--fq-mono`                                | `--ds-font-family-code` → `--dsh-font-family-code-default`                | SF Mono / JetBrains Mono / Menlo / Consolas | 同左                     |

对比度抽检（按宿主实际浅色/深色 token 计算）：

| 组合                        | 浅色                             | 深色                        |
| --------------------------- | -------------------------------- | --------------------------- |
| 主文字 / 页面背景           | 18.90:1                          | 17.45:1                     |
| 次级文字 / 页面背景         | 5.80:1                           | 12.11:1                     |
| 三级辅助文字 / 页面背景     | 3.71:1（沿用 DSH tertiary 层级） | 8.54:1                      |
| 主按钮文字 / 填充           | 18.90:1（白/黑）                 | 18.08:1（黑/白）            |
| 状态色（蓝/绿/橙/红）对背景 | 4.23 / 2.28 / 2.15 / 4.50:1      | 7.83 / 8.00 / 8.49 / 5.55:1 |

说明：浅色下绿/橙状态色数值低于 4.5:1，这是 DSH 宿主 `state-success-primary` / `state-warn-primary` 原始 token 值，与宿主 `Tag` 胶囊组件（10%/12% 同色底 + 同色文字）保持一致；状态胶囊同时保留文字标签与状态点，未把颜色作为唯一区分手段。深色下全部状态对比度 ≥ 5.5:1。

## 5. 修改文件清单

| 文件                                                                                  | 改动                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dsh-flow-queue/src/client.js`                                                        | 重写 `CSS` 为 DSH token 视觉体系；移除顶栏品牌图标与大写字标；任务行合并元信息行、插入操作收纳为悬停/聚焦图标按钮、新增 deferred/waiting 行样式；进度条填充按状态语义着色；`Button` 支持合并 `className`；其余业务逻辑未改 |
| `dsh-flow-queue/test/ui.test.js`                                                      | 重写第 9 项样式测试：断言 DSH 宿主变量映射、token 块之外无硬编码颜色、旧灰雾蓝/左蓝条彻底移除、主按钮映射、工作区中性选中、悬停收纳动作、紧凑筛选、字体/圆角/发丝线/焦点/窄屏滚动规则；前 8 项功能与交互测试保持不变并通过 |
| `dsh-flow-queue/docs/使用手册.md`                                                     | 「界面与摘要」增加 DSH 原生视觉与深色主题说明                                                                                                                                                                              |
| `dsh-flow-queue/docs/2026-12-23 ui 升级方案/04-第一批-交付报告.md`                    | 顶部增加说明：视觉/token/截图已被本补充报告取代，布局与抽屉结构仍有效                                                                                                                                                      |
| `dsh-flow-queue/docs/2026-12-23 ui 升级方案/05-第一批补充-DSH原生视觉适配交付报告.md` | 本报告（新增）                                                                                                                                                                                                             |
| `dsh-flow-queue/docs/2026-12-23 ui 升级方案/screenshots-dsh/`                         | 修改前后截图、深色/窄屏/异常/空态截图、DSH 参考截图与视觉对照板（新增）                                                                                                                                                    |

未修改：`src/engine.js`、`src/index.js`、`src/config.js`、`src/budget.js`、`src/desktop.js`、`src/migrate.js`、`src/recovery.js`、`src/handover.js`、`src/external.js`、`docs/2026-12-23 ui 升级方案/00–03` 需求文档。

## 6. 现有功能回归测试结果

| 检查                                                                              | 结果                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HOME="$(mktemp -d)" npm test`（改动前第一批基线）                                | 83 通过 / 0 失败                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `HOME="$(mktemp -d)" npm test`（本次整改后）                                      | **83 通过 / 0 失败**（8 个测试文件，功能/引擎/调度/迁移/预算/恢复/UI 全部通过）                                                                                                                                                                                                                                                                                                                                                                 |
| `node --check src/client.js`                                                      | 通过                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Prettier 3.6.2 格式检查（`client.js`、`ui.test.js`、README/手册/交付说明/报告）   | 通过                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Markdownlint 检查新报告                                                           | 通过                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 真实浏览器隔离验证（React 18 + 本机 DSH 0.3.0-rc.4 主题 CSS，浅色 `verify.html`） | **34 / 34 项通过**：20px/500 标题、页面背景 rgb(255,255,255)、无渐变、选中背景 rgb(235,238,242) 且 `box-shadow:none`、主按钮黑底白字 rgb(15,17,21)/rgb(255,255,255)、主区面板无边框/透明底、插入动作桌面 `opacity:0`，以及 27 项既有交互检查（打开设置无命令请求、2s 轮询保留输入、未保存关闭提示/继续编辑、模型切换只调 `/queue-model`、Esc 提示、保存失败保留输入并显示错误、保存成功提交完整设置、刷新与切换工作区不触发命令、使用说明开关） |
| 真实浏览器隔离验证（`body[data-ds-dark-theme]` 深色）                             | **34 / 34 项通过**：页面背景 rgb(21,21,23)、主按钮白底黑字 rgb(249,250,251)/rgb(15,17,21)、选中背景 rgb(67,69,74) 且无阴影、其余交互检查同浅色                                                                                                                                                                                                                                                                                                  |
| 横向溢出测量（Chrome headless，真实 DSH 主题）                                    | 1440×900：`innerWidth=1440`、`scrollWidth=1440`、主区 `clientWidth=scrollWidth=1155`、越界元素 0；500×900：`innerWidth=scrollWidth=500`，主区 463px 无页面横向溢出（仅工作区横向列表按预期滚动）                                                                                                                                                                                                                                                |
| 构建 / 类型检查                                                                   | `package.json` 仅有 `test` 脚本，无构建与类型检查命令（不适用）                                                                                                                                                                                                                                                                                                                                                                                 |
| 真实 DSH 窗口                                                                     | 未在真实 DSH 桌面窗口内打开复检（见第 7 节）；未运行、修改或重启任何真实任务                                                                                                                                                                                                                                                                                                                                                                    |

## 7. 未解决的问题及原因

1. **真实 DSH 宿主窗口未人工复检**：本环境无法在不干扰现有 DSH 会话/队列的前提下打开真实桌面窗口操作；已改为加载本机 DSH 0.3.0-rc.4 的真实主题 CSS 与真实 `body[data-ds-dark-theme]` 变量在隔离 harness 中渲染验证。仍需在真实 DSH 宿主内做最终视觉验收（浅色 / 深色 / 窄窗 / 自定义字体 / 队列设置抽屉）。
2. **宿主自定义字体未验证**：CSS 已引用 `--dsw-font-family` 与 `--ds-font-family-code`，预览环境使用默认系统字体栈；用户在 DSH 设置里自定义文字/代码字体后的实际换行与行高需在宿主内确认。
3. **浅色绿/橙状态胶囊文字对比度偏低**：沿用宿主 `Tag` 组件的 `state-success-primary` / `state-warn-primary` 原色（约 2.2:1），这是 DSH 宿主自身标签设计；如验收要求状态标签文字达到 WCAG AA，可将胶囊文字改为中性主文字 + 保留同色底与状态点（会偏离宿主 Tag 原样式，本次未擅自改动）。
4. **自动化任务参考页面缺少本地截图**：本轮通过读取 DSH `dsh-client-ui-schedule/src/client/TaskManagerPage.module.css` 对齐其标题 20/28/500、28px 透明筛选 chip、32px 头部按钮、扁平列表与次级摘要规则；未取得其页面截图，因此对照板中参考图使用上下文洞察、Git、多 Agent 编队三页截图。
5. **375px 级窄屏未截图**：headless Chrome 最小窗口宽度约 500px；500px 已实测无页面横向溢出，≤560px 的顶栏换行与单列表单规则经 CSS 审查与单测覆盖，更窄窗口需真机/宿主确认。
6. **极短桌面高度行为未改**：主区保留纵向滚动兜底以在高度不足时不被裁切；正常桌面高度下任务列表独立滚动、主区不滚动。
7. **宿主变量变更风险**：全部颜色依赖 DSH `--dsw-*` 变量名；若宿主未来更名变量，会回退到 token 块中的浅色兜底值（深色兜底未重复写死，因宿主当前版本在每个主题下都会定义这些变量）。

## 8. 回滚方法

- 本次整改与第一批改动均在本地未提交状态，不涉及持久化数据、配置默认值或后端接口，无需数据迁移。
- 若整体回退到插件 0.4.1 原始界面：按 `04-第一批-交付报告.md` 第 8 节命令恢复 `src/client.js`、`test/ui.test.js`、文档，并移除两份报告与 `screenshots/`、`screenshots-dsh/`。
- 若只需回退「本次视觉适配」而保留第一批布局与交互：恢复 `src/client.js` 中 CSS token 与样式块、顶栏品牌标记移除、`Button` className 合并、`TaskRow` 元信息合并与 `fq-taskAction` / 行状态类、进度条 `fq-progressFill--` 类，以及 `test/ui.test.js` 第 9 项测试即可；全部为前端样式与呈现改动，不影响队列文件。
- 若后续已提交，可用对应提交 `git revert` 或 `git checkout <第一批提交> -- dsh-flow-queue/src/client.js ...` 精确回退。

本次整改到此停止，等待人工视觉验收；不自动进入第二批。
