//go:build windows

package codex

import (
	"os/exec"
	"testing"

	"golang.org/x/sys/windows"
)

func TestHideWindowSetsNoWindowFlag(t *testing.T) {
	cmd := exec.Command("unused.exe")
	hideWindow(cmd)
	if cmd.SysProcAttr == nil {
		t.Fatal("hideWindow 没有设置 SysProcAttr")
	}
	if cmd.SysProcAttr.CreationFlags&windows.CREATE_NO_WINDOW == 0 {
		t.Fatal("hideWindow 没有设置 CREATE_NO_WINDOW")
	}
}
