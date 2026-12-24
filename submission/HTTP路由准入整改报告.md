# DSH Flow Queue — HTTP 路由准入安全整改报告

> **历史记录（2026-12-24，0.7.2 阶段）：** 文中测试数量、版本号与远端状态均为当时的整改记录；当前状态见 [0.8.0 发布说明](发布说明-0.8.0.md)。

日期：2026-12-24。对应收录 PR：<https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/25813>，维护者附注提交 `04ad4b200c`。

## 一、官方实现研究结论（基于本机 DSH 0.3.0-rc.4 源码）

- `/dsh/node_modules/@deepseek-ai/dsh-host-webserver/src/index.ts`：
  - `WebRoute` 类型为 `{ kind: 'exact' | 'prefix', path, handler(req, res, peer?), auth?: WebAuthenticationRule }`；`WebAuthenticationRule = 'anonymous' | 'required' | 'deny' | ((request) => policy)`，缺省 `required`。
  - `authorize()` 在路由查找后、handler 执行前触发 `webserver/authorize`（bail 事件）；`policy === 'deny'` 直接 403；无人决策时 `required` 返回 503（认证不可用）；`required` 且无 `peer` 返回 503；`peer.signal.aborted` 返回 401。拒绝响应携带 `Cache-Control: no-store`。
- `/dsh/node_modules/@deepseek-ai/dsh-client-connection/src/rpc-host.ts`：
  - `HostConnectionService` 监听 `webserver/authorize`：先用 `isTrustedRequest` 做来源检查（Host/Origin/`sec-fetch-site`），不通过返回 403；`anonymous` 直接放行；其余调用 `connection.authentication.authenticate(facts)` 得到 `peer` 或 401/503。
  - `connection.admit(request)` 提供等价的显式准入接口（0.2.3-alpha.2 起取代已移除的 `requestRejection`），需显式注入 `connection.authentication`。
- `/dsh/node_modules/@deepseek-ai/dsh-app-boot/src/plugin-compatibility.ts`：`engines.dsh` 由 `semver.satisfies(runtimeVersion, range, { includePrerelease: true })` 求值；`"engines.dsh": ">=0.2.3"` 阻止 0.2.2 与 0.2.3 预发布，允许 0.2.3+（含 0.3.0-rc.4）。
- 官方示例参考：`osman3n/dsh-workspace-browse-picker`、`mochi-fish/fish-sessionless` 均采用 `auth: 'required'` + `peer.principal.kind === 'owner'`（或 `connection.admit`）模式。

## 二、HTTP 路由清单与安全审计

`dsh-flow-queue/src/index.js`（`API_BASE = '/dsh-flow-queue/api'`，全部 `kind: 'exact'`、`auth: 'required'`、handler 首行校验 `peer?.principal.kind === 'owner'`）：

| #   | 路径                              | 方法 | 用途                       | 行号 | 准入               |
| --- | --------------------------------- | ---- | -------------------------- | ---- | ------------------ |
| 1   | `/dsh-flow-queue/api/state`       | GET  | 工作区队列快照、预算、心跳 | 1160 | `required` + owner |
| 2   | `/dsh-flow-queue/api/task`        | GET  | 查询工作区单条任务         | 1174 | `required` + owner |
| 3   | `/dsh-flow-queue/api/edit`        | POST | 编辑任务                   | 1196 | `required` + owner |
| 4   | `/dsh-flow-queue/api/queue-model` | POST | 队列默认模型设置           | 1230 | `required` + owner |
| 5   | `/dsh-flow-queue/api/remove-task` | POST | 删除任务                   | 1261 | `required` + owner |
| 6   | `/dsh-flow-queue/api/retry`       | POST | 重试挂起任务               | 1288 | `required` + owner |
| 7   | `/dsh-flow-queue/api/task-state`  | POST | 手动改任务状态             | 1316 | `required` + owner |
| 8   | `/dsh-flow-queue/api/catalog`     | GET  | 模型与权限预设目录         | 1349 | `required` + owner |
| 9   | `/dsh-flow-queue/api/command`     | POST | 添加任务/保存设置/命令     | 1365 | `required` + owner |

`agent-bridge/plugin/dsh/switch-routes.js`：

| #   | 路径                       | 方法     | 用途                      | 行号 | 准入                            |
| --- | -------------------------- | -------- | ------------------------- | ---- | ------------------------------- |
| 10  | `/codex-dsh-bridge/switch` | GET/POST | 切换 Codex/WorkBuddy 会话 | 19   | `required` + 回环 remoteAddress |

审计结论：无动态路由、无重复注册、无路径穿越（工作区仅经 `workspaceRegistry.get(id)` 解析）、请求方法严格限制、JSON 解析与参数校验完整、请求体上限 32MB（AgentBridge 512B）、写操作均检查 `locks`。主要缺口是 `package.json` 未声明 `engines.dsh >=0.2.3`，导致老版本宿主可能安装该插件但无法执行路由准入。

## 三、整改文件与验收

| 检查项目               | 整改结果                                                                                                           | 证据                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 官方路由准入机制研究   | 完成                                                                                                               | 本机 DSH 0.3.0-rc.4 `app.asar` 内 `dsh-host-webserver`、`dsh-client-connection`、`dsh-app-boot` 源码逐行核对                                      |
| HTTP 路由清单          | 10 条（队列 9 + AgentBridge 1）                                                                                    | 全仓 `grep webServer.register`；`src/index.js:1160-1365`、`switch-routes.js:19`                                                                   |
| 路由安全审计           | 9 条已声明 `auth: 'required'` 与 owner 校验，无动态/重复路由，无路径穿越                                           | `scripts/check-plugin-manifest.mjs` 新增自动校验 10 条路由                                                                                        |
| 路由准入改造           | 保持现有 `auth: 'required'` + owner 校验；补齐 CI 校验与回归测试                                                   | `dsh-flow-queue/test/routes.test.js`（5 项）；`scripts/check-plugin-manifest.mjs` 新增 `checkRouteAdmission`                                      |
| `engines.dsh` 版本约束 | `dsh-flow-queue/package.json` 与 `agent-bridge/plugin/dsh/package.json` 均设 `>=0.2.3`；版本升至 0.7.2             | `semver.satisfies` 实测：0.2.2/0.2.3-alpha.3 阻止，0.2.3/0.2.9/0.3.0-rc.4/0.3.0 允许                                                              |
| 功能回归测试           | 105/105 通过；Go `test/vet/build` 通过；Prettier/markdownlint 通过                                                 | `HOME="$(mktemp -d)" node --test`；`dsh-trust-check@0.2.1` 扫描 0 redLines                                                                        |
| 安全测试               | 未授权/非 owner 对 9 条路由均 403 且不触碰队列文件；错误方法 405；非法 JSON/工作区正确处理；卸载重装路由表清零重建 | `test/routes.test.js`；本机 DSH 0.3.0-rc.4 真实端口 63481/63482/63483/63485：无凭据 GET `/state` → 401，跨源 `Origin: https://evil.example` → 403 |
| 兼容性测试             | DSH 0.3.0-rc.4 实测准入拒绝；0.2.3 与更高版本按 `engines.dsh` 求值验证；用户确认本机已实际使用                     | 0.2.3 独立环境/干净 Profile 未在本机创建，明确标注未执行                                                                                          |
| npm 发布准备           | 0.7.2 打包 28 文件 / 1.07MB，无测试文件与密钥；发布说明已备                                                        | `npm pack --dry-run --json`；`submission/发布说明-0.7.2.md`；未执行 `npm publish`                                                                 |
| 收录附注移除材料       | 已备更新说明与无附注 YAML 文本                                                                                     | `submission/收录附注移除申请.md`；未修改对方仓库附注                                                                                              |

## 四、发布执行与未覆盖项

- 已提交并推送 GitHub/Gitee `main`（源码 `eaa87e935f08`，索引 `e798485`），已发布 `dsh-flow-queue@0.7.2`，未创建 GitHub Release。
- 未在独立 DSH 0.2.3 干净 Profile 中做安装实测（本机仅安装 0.3.0-rc.4）；`engines.dsh` 版本求值已按宿主同源 semver 规则验证。
- 未用脚本模拟已登录浏览器会话的授权 HTTP 请求（需读取本机私有会话 Cookie）；授权路径由 `test/routes.test.js` 的 owner Peer 模拟与用户本机实际使用共同验证。
