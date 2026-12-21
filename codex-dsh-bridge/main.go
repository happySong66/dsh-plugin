package main

import (
	"embed"
	"log"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

// main 是桌面应用的入口：装配一个窗口，注册前端服务，然后运行。
func main() {
	var window *application.WebviewWindow

	app := application.New(application.Options{
		Name:        "AgentBridge",
		Description: "在 Codex、DSH、WorkBuddy 等客户端之间切换聊天，支持会话树与搜索",
		Services: []application.Service{
			application.NewService(NewBridgeService()),
		},
		// 只允许一个实例。重复点击快捷方式时，第二个进程会自行退出，
		// 并把第一个实例的窗口从最小化/后台恢复到前台。
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: "com.local.agentbridge",
			OnSecondInstanceLaunch: func(_ application.SecondInstanceData) {
				if window != nil {
					window.Restore()
					window.Focus()
				}
			},
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
	})

	window = app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "AgentBridge · 多 Agent 会话桥接",
		Width:            1180,
		Height:           760,
		MinWidth:         820,
		MinHeight:        560,
		BackgroundColour: application.NewRGB(18, 20, 28),
		URL:              "/",
	})

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
