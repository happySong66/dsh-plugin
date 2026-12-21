# AgentBridge 桌面界面

[App.vue](src/App.vue) 负责会话列表、搜索、消息预览和切换菜单。界面通过 Wails 绑定调用 [Go 服务](../internal/bridgeui/)。修改接口时同步更新生成的 `bindings/`。

在本目录运行 `npm ci` 安装依赖。用 `npm run dev` 启动 Vite，或用 `npm run build` 做类型检查并生成 `dist/`。Go 构建会嵌入这个目录。

浏览器单独打开 Vite 页面时缺少桌面端的 Go 服务。验证会话读取和切换时，在上级目录运行 `wails3 dev`。
