package codex

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

func findCodex(ctx context.Context) (string, error) {
	if runtime.GOOS == "windows" {
		if path, err := exec.LookPath("codex.exe"); err == nil {
			return path, nil
		}
		return windowsDesktopCodex(ctx)
	}
	path, err := exec.LookPath("codex")
	if err == nil {
		return path, nil
	}
	if runtime.GOOS == "darwin" {
		// 从 Finder 启动的桌面应用不继承终端的 PATH；安装器留下的 codex 链接
		// 和 ChatGPT.app 自带的 CLI 都要能找到，否则界面无法读取会话列表。
		if path := firstExecutable(macOSCodexCandidates()); path != "" {
			return path, nil
		}
	}
	return "", fmt.Errorf("找不到 Codex CLI: %w", err)
}

// macOSCodexCandidates 列出 macOS 桌面应用可尝试的 Codex CLI 位置。
func macOSCodexCandidates() []string {
	candidates := []string{
		"/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex",
	}
	if home, err := os.UserHomeDir(); err == nil {
		candidates = append([]string{
			filepath.Join(home, ".local", "share", "codex-dsh-bridge", "bin", "codex"),
			filepath.Join(home, "Applications", "ChatGPT.app", "Contents", "Resources", "codex-cli", "bin", "codex"),
		}, candidates...)
	}
	return candidates
}

func firstExecutable(candidates []string) string {
	for _, candidate := range candidates {
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			return candidate
		}
	}
	return ""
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
