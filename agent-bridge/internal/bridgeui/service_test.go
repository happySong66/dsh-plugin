package bridgeui

import (
	"strings"
	"testing"
)

// TestExcerptShortText 验证短消息原样返回。
func TestExcerptShortText(t *testing.T) {
	text := "短短的一条消息"
	if got := excerpt(text, "消息", 120); got != text {
		t.Fatalf("期望原样返回 %q，实际 %q", text, got)
	}
}

// TestExcerptLongText 验证长消息只返回关键词附近的片段。
func TestExcerptLongText(t *testing.T) {
	text := strings.Repeat("前", 300) + "关键词" + strings.Repeat("后", 300)
	got := excerpt(text, "关键词", 120)
	if !strings.Contains(got, "关键词") {
		t.Fatalf("片段应包含关键词，实际 %q", got)
	}
	if len([]rune(got)) > 122 {
		t.Fatalf("片段过长：%d 字", len([]rune(got)))
	}
}

// TestMessagesRejectsEmptyArguments 验证空参数会被拒绝。
func TestMessagesRejectsEmptyArguments(t *testing.T) {
	service := NewService(t.TempDir())
	if _, err := service.Messages("", "session"); err == nil {
		t.Fatal("项目为空时期望返回错误")
	}
	if _, err := service.Messages("project", ""); err == nil {
		t.Fatal("会话为空时期望返回错误")
	}
}

// TestSearchRejectsEmptyKeyword 验证空关键词会被拒绝。
func TestSearchRejectsEmptyKeyword(t *testing.T) {
	service := NewService(t.TempDir())
	if _, err := service.Search("   "); err == nil {
		t.Fatal("关键词为空时期望返回错误")
	}
}

// TestSwitchRejectsEmptySelection 验证未选择会话时切换被拒绝。
func TestSwitchRejectsEmptySelection(t *testing.T) {
	service := NewService(t.TempDir())
	if _, err := service.SwitchToDSH("", "", ""); err == nil {
		t.Fatal("未选择会话时期望返回错误")
	}
}
