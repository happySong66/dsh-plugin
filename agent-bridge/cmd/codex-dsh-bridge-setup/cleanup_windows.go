//go:build windows

package main

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"

	"golang.org/x/sys/windows"
)

// scheduleSelfDelete 在卸载程序退出后删除它自己和安装目录。
// Windows 不允许删除正在运行的 exe，所以借助一个隐藏的一次性批处理完成清理。
func scheduleSelfDelete(self, root string) error {
	batch := filepath.Join(os.Getenv("TEMP"), "codex-dsh-cleanup.cmd")
	script := fmt.Sprintf(
		"@echo off\r\nping -n 2 127.0.0.1 >nul\r\ndel /f /q \"%s\"\r\nrmdir /q \"%s\" 2>nul\r\ndel /f /q \"%%~f0\"\r\n",
		self, root,
	)
	if err := os.WriteFile(batch, []byte(script), 0o600); err != nil {
		return fmt.Errorf("写入清理脚本: %w", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "cmd.exe", "/c", batch)
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("启动清理脚本: %w", err)
	}
	return nil
}
