package main

import "testing"

// TestIsDSHSwitchPrompt 只拦截独立的切换口令，普通聊天仍由 Codex 处理。
func TestIsDSHSwitchPrompt(t *testing.T) {
	for _, text := range []string{"切换到 dsh", "切到 DSH", " 切换到DSH "} {
		if !isDSHSwitchPrompt(text) {
			t.Errorf("未识别切换口令 %q", text)
		}
	}
	for _, text := range []string{"怎么切换到 DSH", "切到 DSH 然后打包"} {
		if isDSHSwitchPrompt(text) {
			t.Errorf("误拦截普通消息 %q", text)
		}
	}
}

// TestIsWorkbuddySwitchPrompt 识别 WorkBuddy 的独立切换口令。
func TestIsWorkbuddySwitchPrompt(t *testing.T) {
	for _, text := range []string{"切到 workbuddy", "切换到WorkBuddy", " 切换到 WORKBUDDY "} {
		if !isWorkbuddySwitchPrompt(text) {
			t.Errorf("未识别切换口令 %q", text)
		}
	}
	for _, text := range []string{"怎么切到 WorkBuddy", "切到 workbuddy 然后总结", "切到 DSH"} {
		if isWorkbuddySwitchPrompt(text) {
			t.Errorf("误拦截普通消息 %q", text)
		}
	}
}
