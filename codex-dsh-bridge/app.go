package main

import (
	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/bridgeui"
)

// BridgeService 是暴露给前端的服务，方法会被 Wails 自动生成为 JavaScript 绑定。
// 它相当于 Java 的 Controller，只做转发，业务在 bridgeui 包里。
type BridgeService struct {
	service *bridgeui.Service
}

// NewBridgeService 创建前端服务，绑定到本地账本目录。
func NewBridgeService() *BridgeService {
	return &BridgeService{service: bridgeui.NewService(bridgeui.BridgeHome())}
}

// Tree 返回项目到会话的树形数据。
func (b *BridgeService) Tree() ([]bridgeui.ProjectNode, error) {
	return b.service.Tree()
}

// Messages 返回指定会话的文字历史。
func (b *BridgeService) Messages(project, session string) ([]bridgeui.MessageNode, error) {
	return b.service.Messages(project, session)
}

// Search 按关键词搜索会话标题和文字历史。
func (b *BridgeService) Search(keyword string) ([]bridgeui.SearchHit, error) {
	return b.service.Search(keyword)
}

// SwitchToDSH 把选中的 Codex 会话转到 DSH。
func (b *BridgeService) SwitchToDSH(project, session, title string) (bridgeui.SwitchResult, error) {
	return b.service.SwitchToDSH(project, session, title)
}

// InstallLaunch 注册 Win+R 快速唤起。
func (b *BridgeService) InstallLaunch() (bridgeui.LaunchStatus, error) {
	return bridgeui.InstallLaunch()
}

// UninstallLaunch 移除 Win+R 快速唤起。
func (b *BridgeService) UninstallLaunch() (bridgeui.LaunchStatus, error) {
	return bridgeui.UninstallLaunch()
}

// LaunchInfo 返回快速唤起的安装状态。
func (b *BridgeService) LaunchInfo() bridgeui.LaunchStatus {
	return bridgeui.LaunchInfo()
}
