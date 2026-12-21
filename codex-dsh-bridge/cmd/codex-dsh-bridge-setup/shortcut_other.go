//go:build !windows

package main

import "errors"

func createShortcut(s Shortcut) error {
	return errors.New("快捷方式仅支持 Windows")
}

func psQuote(value string) string { return value }
