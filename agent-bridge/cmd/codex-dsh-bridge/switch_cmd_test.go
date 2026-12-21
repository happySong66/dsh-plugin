package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestSwitchScriptIntegrity 防止 Windows 回退脚本的路径被转义字符损坏。
// 曾经的 bug：bin 路径分隔符被写成退格字节 0x08，脚本静默失效。
func TestSwitchScriptIntegrity(t *testing.T) {
	path := filepath.Join("..", "..", "scripts", "switch-to-dsh.cmd")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("读取切换脚本: %v", err)
	}
	for i, b := range data {
		if b > 0x7F {
			t.Fatalf("脚本第 %d 字节是非 ASCII 0x%02x；cmd.exe 会按系统代码页误读中文导致解析失败", i, b)
		}
		if b < 0x20 && b != '\n' && b != '\r' && b != '\t' {
			t.Fatalf("脚本第 %d 字节是控制字符 0x%02x；路径分隔符可能被转义损坏", i, b)
		}
	}
	if !strings.Contains(string(data), "pick-chat.py") {
		t.Fatal("一键脚本没有调用会话选择器 pick-chat.py")
	}

	// 选择器必须存在，且确实调用 switch-active（可带 --index 指定会话）。
	pickerPath := filepath.Join("..", "..", "scripts", "pick-chat.py")
	picker, err := os.ReadFile(pickerPath)
	if err != nil {
		t.Fatalf("读取会话选择器: %v", err)
	}
	if !strings.Contains(string(picker), "switch-active") || !strings.Contains(string(picker), "list-chats") {
		t.Fatal("选择器没有列出会话并调用 switch-active")
	}
}
