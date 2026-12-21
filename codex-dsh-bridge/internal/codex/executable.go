package codex

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"strings"
)

func findCodex(ctx context.Context) (string, error) {
	if runtime.GOOS != "windows" {
		path, err := exec.LookPath("codex")
		if err != nil {
			return "", fmt.Errorf("找不到 Codex CLI: %w", err)
		}
		return path, nil
	}
	if path, err := exec.LookPath("codex.exe"); err == nil {
		return path, nil
	}
	return windowsDesktopCodex(ctx)
}

// 资源管理器启动的进程没有桌面 Codex 附加的 PATH，从应用包查找随附的 CLI。
func windowsDesktopCodex(ctx context.Context) (string, error) {
	const lookup = `[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$app = Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1
if ($app) { Join-Path $app.InstallLocation 'app/resources/codex.exe' }`
	lookupCmd := exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", lookup)
	hideWindow(lookupCmd)
	result, err := lookupCmd.Output()
	if err != nil {
		return "", fmt.Errorf("查找 Windows Codex 桌面端附带的命令行程序: %w", err)
	}
	path := strings.TrimSpace(string(result))
	if path == "" {
		return "", errors.New("未找到 Windows Codex 桌面端或 PATH 中的 codex.exe")
	}
	info, err := os.Stat(path)
	if err != nil {
		return "", fmt.Errorf("检查 Codex 可执行文件: %w", err)
	}
	if info.IsDir() {
		return "", errors.New("Codex 可执行文件路径指向了目录")
	}
	return path, nil
}
