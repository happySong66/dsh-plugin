package main

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"github.com/happySong66/dsh-plugin/agent-bridge/internal/ledger"
)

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

// TestMixedContext 验证同一批消息的来源、顺序和回执。
func TestMixedContext(t *testing.T) {
	ctx := t.Context()
	store, err := ledger.Open(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := store.Close(); err != nil {
			t.Error(err)
		}
	})
	project, err := ledger.ProjectPath(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	pair := ledger.Pair{Project: project, Codex: "c", DSH: "d", Workbuddy: "w"}
	if err := store.Bind(ctx, pair); err != nil {
		t.Fatal(err)
	}
	target := ledger.Conversation{Project: project, Client: ledger.ClientCodex, SessionID: pair.Codex}
	for _, source := range []ledger.Conversation{
		{Project: project, Client: ledger.ClientWorkbuddy, SessionID: pair.Workbuddy},
		{Project: project, Client: ledger.ClientDSH, SessionID: pair.DSH},
	} {
		messages := []ledger.Message{{ID: "1", Role: "user", Text: source.SessionID}}
		if _, err := store.StageTo(ctx, source, target, messages); err != nil {
			t.Fatal(err)
		}
	}
	var buf bytes.Buffer
	if err := returnPendingContext(ctx, store, target, json.NewEncoder(&buf)); err != nil {
		t.Fatal(err)
	}
	var out hookOutput
	if err := json.Unmarshal(buf.Bytes(), &out); err != nil || out.Context == nil {
		t.Fatalf("缺少上下文: %v", err)
	}
	_, data, _ := strings.Cut(out.Context.Text, "\n")
	var got []struct{ Source, Text string }
	if err := json.Unmarshal([]byte(data), &got); err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Source != "workbuddy" || got[0].Text != "w" || got[1].Source != "dsh" || got[1].Text != "d" {
		t.Fatalf("来源或顺序错误: %s", data)
	}
	if pending, err := store.Pending(ctx, target); err != nil || len(pending) != 0 {
		t.Fatalf("回执异常: %v %v", pending, err)
	}
}
