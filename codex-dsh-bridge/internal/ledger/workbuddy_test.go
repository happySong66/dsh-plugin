package ledger

import (
	"strings"
	"testing"
)

// TestWorkbuddyThreeWayHandoff 验证三端账本按目标客户端隔离消息与回执。
func TestWorkbuddyThreeWayHandoff(t *testing.T) {
	ctx := t.Context()
	store := testStore(t)
	project, err := ProjectPath(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	pair := Pair{Project: project, Codex: "codex-1", DSH: DerivedDSHSession(project, "codex-1"), Workbuddy: DerivedWorkBuddySession(project, "codex-1")}
	if err := store.Bind(ctx, pair); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(pair.Workbuddy, "-") || len(pair.Workbuddy) != 36 {
		t.Fatalf("WorkBuddy 派生会话应为 UUID 形状: %q", pair.Workbuddy)
	}
	codex := Conversation{Project: project, Client: ClientCodex, SessionID: pair.Codex}
	dsh := Conversation{Project: project, Client: ClientDSH, SessionID: pair.DSH}
	workbuddy := Conversation{Project: project, Client: ClientWorkbuddy, SessionID: pair.Workbuddy}
	messages := []Message{{ID: "m1", Role: "user", Text: "hello"}, {ID: "m2", Role: "assistant", Text: "hi"}}
	if count, err := store.StageTo(ctx, codex, Conversation{Project: project, Client: ClientWorkbuddy}, messages); err != nil || count != 2 {
		t.Fatalf("写入 WorkBuddy 消息失败: %d %v", count, err)
	}
	if pending, err := store.Pending(ctx, dsh); err != nil || len(pending) != 0 {
		t.Fatalf("发给 WorkBuddy 的消息不应进入 DSH: %+v %v", pending, err)
	}
	pending, err := store.Pending(ctx, workbuddy)
	if err != nil || len(pending) != 2 {
		t.Fatalf("WorkBuddy 应有 2 条待收: %+v %v", pending, err)
	}
	if inbox, err := store.Inbox(ctx, ClientWorkbuddy); err != nil || len(inbox) != 1 || inbox[0].SessionID != pair.Workbuddy {
		t.Fatalf("WorkBuddy 收件箱不正确: %+v %v", inbox, err)
	}
	if err := store.AcknowledgeBatch(ctx, workbuddy, []int64{pending[0].ID, pending[1].ID}); err != nil {
		t.Fatal(err)
	}
	if count, err := store.StageTo(ctx, codex, Conversation{Project: project, Client: ClientWorkbuddy}, messages); err != nil || count != 0 {
		t.Fatalf("重复投递应去重: %d %v", count, err)
	}
	// WorkBuddy → DSH 方向使用另一个 target_client，不与 Codex→WorkBuddy 混在一起。
	if count, err := store.StageTo(ctx, workbuddy, Conversation{Project: project, Client: ClientDSH}, messages); err != nil || count != 2 {
		t.Fatalf("WorkBuddy 到 DSH 入队失败: %d %v", count, err)
	}
	if pending, err := store.Pending(ctx, dsh); err != nil || len(pending) != 2 {
		t.Fatalf("DSH 应收到 WorkBuddy 的消息: %+v %v", pending, err)
	}
	// 目标会话与配对不符时应拒绝。
	wrong := Conversation{Project: project, Client: ClientWorkbuddy, SessionID: "other"}
	if _, err := store.Pending(ctx, wrong); err == nil {
		t.Fatal("未配对的目标会话应被拒绝")
	}
}

// TestBindWorkbuddyIfEmpty 只在未绑定时登记，且不影响已有绑定。
func TestBindWorkbuddyIfEmpty(t *testing.T) {
	ctx := t.Context()
	store := testStore(t)
	project, err := ProjectPath(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Bind(ctx, Pair{Project: project, Codex: "c", DSH: "d"}); err != nil {
		t.Fatal(err)
	}
	bound, pair, err := store.BindWorkbuddyIfEmpty(ctx, project, "wb-1")
	if err != nil || !bound || pair.Workbuddy != "wb-1" {
		t.Fatalf("首次绑定失败: %v %+v %v", bound, pair, err)
	}
	bound, pair, err = store.BindWorkbuddyIfEmpty(ctx, project, "wb-2")
	if err != nil || bound || pair.Workbuddy != "wb-1" {
		t.Fatalf("已有绑定时不应覆盖: %v %+v %v", bound, pair, err)
	}
}
