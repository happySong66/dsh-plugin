package ledger

import (
	"testing"
)

// TestHandoff_BothDirectionsAndDuplicateImport 验证同一项目的往返投递按顺序去重。
func TestHandoff_BothDirectionsAndDuplicateImport(t *testing.T) {
	ctx := t.Context()
	store := testStore(t)
	codex, dsh := bindTestProject(t, store)
	messages := []Message{
		{ID: "u1", Role: "user", Text: "保留整段聊天历史"},
		{ID: "a1", Role: "assistant", Text: "按消息顺序接续"},
	}
	for _, try := range []struct {
		source Conversation
		target Conversation
	}{
		{source: codex, target: dsh},
		{source: dsh, target: codex},
	} {
		if count, err := store.Stage(ctx, try.source, messages); err != nil || count != 2 {
			t.Fatalf("首次入队数量应为 2，实际 %d，错误 %v", count, err)
		}
		pending, err := store.Pending(ctx, try.target)
		if err != nil || len(pending) != 2 || pending[0].Message != messages[0] || pending[1].Message != messages[1] {
			t.Fatalf("待接收消息内容和顺序不匹配: %+v，错误 %v", pending, err)
		}
		for _, delivery := range pending {
			if err := store.Acknowledge(ctx, try.target, delivery.ID); err != nil {
				t.Fatal(err)
			}
		}
		if count, err := store.Stage(ctx, try.source, messages); err != nil || count != 0 {
			t.Fatalf("重复入队数量应为 0，实际 %d，错误 %v", count, err)
		}
		if pending, err := store.Pending(ctx, try.target); err != nil || len(pending) != 0 {
			t.Fatalf("已回执的消息不应待接收: %+v，错误 %v", pending, err)
		}
	}
}

// TestHandoff_RejectsUnpairedSessionAndInvalidBatch 验证串会话和部分入队都被拒绝。
func TestHandoff_RejectsUnpairedSessionAndInvalidBatch(t *testing.T) {
	ctx := t.Context()
	store := testStore(t)
	codex, dsh := bindTestProject(t, store)
	valid := Message{ID: "u1", Role: "user", Text: "hello"}
	wrong := codex
	wrong.SessionID = "other-thread"
	if _, err := store.Stage(ctx, wrong, []Message{valid}); err == nil {
		t.Fatal("未配对会话应被拒绝")
	}
	if _, err := store.Stage(ctx, codex, []Message{valid, {ID: "bad", Role: "tool"}}); err == nil {
		t.Fatal("含非法角色的批次应被拒绝")
	}
	if pending, err := store.Pending(ctx, dsh); err != nil || len(pending) != 0 {
		t.Fatalf("批次失败后收件箱应为空: %+v，错误 %v", pending, err)
	}
	if count, err := store.Stage(ctx, codex, []Message{valid}); err != nil || count != 1 {
		t.Fatalf("合法消息应成功入队，实际 %d，错误 %v", count, err)
	}
	pending, err := store.Pending(ctx, dsh)
	if err != nil || len(pending) != 1 {
		t.Fatalf("合法消息应等待收件: %+v，错误 %v", pending, err)
	}
	if err := store.Acknowledge(ctx, codex, pending[0].ID); err == nil {
		t.Fatal("源会话应无法确认发给对端的消息")
	}
}

func testStore(t *testing.T) *Store {
	t.Helper()
	store, err := Open(t.Context(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := store.Close(); err != nil {
			t.Error(err)
		}
	})
	return store
}

func bindTestProject(t *testing.T, store *Store) (Conversation, Conversation) {
	t.Helper()
	project, err := ProjectPath(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	pair := Pair{Project: project, Codex: "test-codex", DSH: "test-dsh"}
	if err := store.Bind(t.Context(), pair); err != nil {
		t.Fatal(err)
	}
	return Conversation{project, "codex", pair.Codex}, Conversation{project, "dsh", pair.DSH}
}
