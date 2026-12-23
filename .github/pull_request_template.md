## 变更说明

- 所属插件：`dsh-flow-queue` / `agent-bridge` / 仓库工程
- 变更内容与原因：

## 验证

- [ ] `dsh-flow-queue` 测试通过：`(cd dsh-flow-queue && HOME="$(mktemp -d)" node --test)`
- [ ] 代码格式检查通过：`npx --yes prettier@3.6.2 --check .`
- [ ] 插件清单检查通过：`node scripts/check-plugin-manifest.mjs`
- [ ] 如涉及 AgentBridge，Go 与前端构建测试通过

## 兼容性与发布

- 是否影响现有队列状态或用户数据：
- 是否涉及版本号或 npm 发布：
- 是否同步更新 `index.json`：
