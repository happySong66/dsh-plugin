//go:build windows

package codex

import (
	"os/exec"
	"syscall"

	"golang.org/x/sys/windows"
)

// hideWindow 让子进程不创建控制台窗口。
// 桌面程序从资源管理器启动时没有控制台，若子进程是控制台程序，Windows 会为它
// 临时弹出一个黑窗口，表现为启动时闪两下。CREATE_NO_WINDOW 同时保留管道重定向。
func hideWindow(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.CreationFlags |= windows.CREATE_NO_WINDOW
}
