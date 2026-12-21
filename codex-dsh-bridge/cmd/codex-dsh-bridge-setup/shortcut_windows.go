//go:build windows

package main

import (
	"context"
	"fmt"
	"os/exec"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/windows"
)

// createShortcut 用 WScript.Shell COM 创建标准 .lnk，图标和说明都能正常显示。
// PowerShell 以隐藏窗口启动，安装过程不会弹黑窗。
func createShortcut(s Shortcut) error {
	script := strings.Join([]string{
		"$ws = New-Object -ComObject WScript.Shell",
		fmt.Sprintf("$sc = $ws.CreateShortcut(%s)", psQuote(s.Link)),
		fmt.Sprintf("$sc.TargetPath = %s", psQuote(s.Target)),
		fmt.Sprintf("$sc.WorkingDirectory = %s", psQuote(s.WorkDir)),
		fmt.Sprintf("$sc.IconLocation = %s", psQuote(s.Icon)),
		fmt.Sprintf("$sc.Description = %s", psQuote(s.Description)),
		"$sc.Save()",
	}, "\n")

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script)
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW}
	output, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("%w: %s", err, strings.TrimSpace(string(output)))
	}
	return nil
}

func psQuote(value string) string {
	return "'" + strings.ReplaceAll(value, "'", "''") + "'"
}
