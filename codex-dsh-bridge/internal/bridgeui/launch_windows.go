//go:build windows

package bridgeui

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"golang.org/x/sys/windows/registry"
)

// App Paths 的键名，Win+R 输入这个名字即可启动程序。
const appPathName = "CodexDSHBridge.exe"

const appPathKey = `SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths`

// LaunchStatus 描述快速唤起的安装状态。
type LaunchStatus struct {
	Supported bool   `json:"supported"`
	Installed bool   `json:"installed"`
	Command   string `json:"command"`
	ExePath   string `json:"exePath"`
	Hint      string `json:"hint"`
}

// InstallLaunch 在 HKCU 注册 App Paths，让 Win+R 输入名字能启动本程序。
func InstallLaunch() (LaunchStatus, error) {
	exe, err := os.Executable()
	if err != nil {
		return LaunchStatus{}, fmt.Errorf("读取当前程序路径: %w", err)
	}
	exe, err = filepath.EvalSymlinks(exe)
	if err != nil {
		return LaunchStatus{}, fmt.Errorf("解析当前程序路径: %w", err)
	}
	key, _, err := registry.CreateKey(registry.CURRENT_USER, appPathKey+`\`+appPathName, registry.ALL_ACCESS)
	if err != nil {
		return LaunchStatus{}, fmt.Errorf("打开注册表项: %w", err)
	}
	defer key.Close()

	if err := key.SetStringValue("", exe); err != nil {
		return LaunchStatus{}, fmt.Errorf("写入程序路径: %w", err)
	}
	if err := key.SetStringValue("Path", filepath.Dir(exe)); err != nil {
		return LaunchStatus{}, fmt.Errorf("写入程序目录: %w", err)
	}
	return LaunchStatus{Supported: true, Installed: true, Command: appPathName, ExePath: exe,
		Hint: "按 Win+R，输入 CodexDSHBridge 后回车即可打开"}, nil
}

// UninstallLaunch 删除 HKCU 下的 App Paths 注册，不影响其他用户。
func UninstallLaunch() (LaunchStatus, error) {
	err := registry.DeleteKey(registry.CURRENT_USER, appPathKey+`\`+appPathName)
	if err != nil && !errors.Is(err, registry.ErrNotExist) {
		return LaunchStatus{}, fmt.Errorf("删除注册表项: %w", err)
	}
	return LaunchStatus{Supported: true, Installed: false, Command: appPathName, Hint: "已移除 Win+R 快速唤起"}, nil
}

// LaunchInfo 返回当前快速唤起的安装状态。
func LaunchInfo() LaunchStatus {
	key, err := registry.OpenKey(registry.CURRENT_USER, appPathKey+`\`+appPathName, registry.QUERY_VALUE)
	if err != nil {
		return LaunchStatus{Supported: true, Command: appPathName, Hint: "尚未安装，点“安装快速唤起”后可用 Win+R 打开"}
	}
	defer key.Close()
	path, _, err := key.GetStringValue("")
	if err != nil {
		return LaunchStatus{Supported: true, Command: appPathName, Hint: "注册项不完整，建议重新安装"}
	}
	return LaunchStatus{Supported: true, Installed: true, Command: appPathName, ExePath: path,
		Hint: "按 Win+R，输入 CodexDSHBridge 后回车即可打开"}
}
