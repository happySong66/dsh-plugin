//go:build !windows

package bridgeui

import "errors"

// LaunchStatus 描述快速唤起的安装状态。非 Windows 平台暂不支持注册表安装。
type LaunchStatus struct {
	Supported bool   `json:"supported"`
	Installed bool   `json:"installed"`
	Command   string `json:"command"`
	ExePath   string `json:"exePath"`
	Hint      string `json:"hint"`
}

// InstallLaunch 在 macOS 上不支持注册表安装。
func InstallLaunch() (LaunchStatus, error) {
	return LaunchStatus{}, errors.New("当前平台不支持注册表安装")
}

// UninstallLaunch 在 macOS 上不支持注册表安装。
func UninstallLaunch() (LaunchStatus, error) {
	return LaunchStatus{}, errors.New("当前平台不支持注册表安装")
}

// LaunchInfo 返回非 Windows 平台的提示。
func LaunchInfo() LaunchStatus {
	return LaunchStatus{Command: "CodexDSHBridge", Hint: "当前平台不支持注册表安装"}
}
