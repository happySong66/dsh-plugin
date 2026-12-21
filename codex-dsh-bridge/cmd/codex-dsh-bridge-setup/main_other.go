//go:build !windows

package main

import (
	"fmt"
	"os"
)

func main() {
	fmt.Fprintln(os.Stderr, "AgentBridge 安装程序只支持 Windows。")
	os.Exit(1)
}
