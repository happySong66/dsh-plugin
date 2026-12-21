package codex

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

// TestFirstExecutable 验证按顺序跳过目录和缺失路径，返回第一个存在的文件。
func TestFirstExecutable(t *testing.T) {
	dir := t.TempDir()
	missing := filepath.Join(dir, "missing")
	file := filepath.Join(dir, "codex")
	if err := os.WriteFile(file, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	if got := firstExecutable([]string{missing, dir, file}); got != file {
		t.Fatalf("应返回第一个文件 %q，实际 %q", file, got)
	}
	if got := firstExecutable([]string{missing, dir}); got != "" {
		t.Fatalf("没有可执行文件时应返回空串，实际 %q", got)
	}
}

// TestMacOSCodexCandidatesIncludesInstallerLink 验证安装器留下的 codex 链接位于候选首位。
func TestMacOSCodexCandidatesIncludesInstallerLink(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	candidates := macOSCodexCandidates()
	want := filepath.Join(home, ".local", "share", "codex-dsh-bridge", "bin", "codex")
	if len(candidates) == 0 || candidates[0] != want {
		t.Fatalf("第一个候选应是 %q，实际 %q", want, candidates)
	}
}

// TestFindCodexUsesInstallerLinkOnMacOS 验证 Finder 启动、PATH 里没有 codex 时也能找到安装器的链接。
func TestFindCodexUsesInstallerLinkOnMacOS(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("只在 macOS 上验证 Finder 启动路径")
	}
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("PATH", t.TempDir())
	linkDir := filepath.Join(home, ".local", "share", "codex-dsh-bridge", "bin")
	if err := os.MkdirAll(linkDir, 0o755); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(linkDir, "codex")
	if err := os.WriteFile(link, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	got, err := findCodex(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if got != link {
		t.Fatalf("应找到安装器的 codex 链接 %q，实际 %q", link, got)
	}
}
