package main

// Shortcut 描述一个 Windows 快捷方式。
type Shortcut struct {
	Link        string
	Target      string
	WorkDir     string
	Icon        string
	Description string
}
