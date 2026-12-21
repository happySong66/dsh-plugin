package bridgeui

import (
	"context"
	"testing"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
)

// TestRebindSessionUsesDerivedDSH 验证切换到另一个 Codex 会话时会使用它的派生 DSH 会话，
// 同一个 Codex 会话则保留已有配对（例如首次从 DSH 切回建立的配对）。
func TestRebindSessionUsesDerivedDSH(t *testing.T) {
	ctx := context.Background()
	store, err := ledger.Open(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	const project = "d:\\project\\demo"
	oldPair := ledger.Pair{Project: project, Codex: "codex-old", DSH: "session-bridge-old"}
	if err := store.Bind(ctx, oldPair); err != nil {
		t.Fatal(err)
	}

	if err := rebindSession(ctx, store, project, "codex-new"); err != nil {
		t.Fatal(err)
	}
	pair, err := store.Lookup(ctx, project)
	if err != nil {
		t.Fatal(err)
	}
	if pair.Codex != "codex-new" {
		t.Fatalf("Codex 会话应更新，实际 %q", pair.Codex)
	}
	want := ledger.DerivedDSHSession(project, "codex-new")
	if pair.DSH != want {
		t.Fatalf("DSH 会话应为 %q，实际 %q", want, pair.DSH)
	}
	if pair.DSH == oldPair.DSH {
		t.Fatal("新 Codex 会话不应复用旧 DSH 会话")
	}

	// 同一个 Codex 会话已有配对时，不应改绑到派生会话。
	if err := store.Bind(ctx, ledger.Pair{Project: project, Codex: "codex-new", DSH: "session-bridge-old"}); err != nil {
		t.Fatal(err)
	}
	if err := rebindSession(ctx, store, project, "codex-new"); err != nil {
		t.Fatal(err)
	}
	pair, err = store.Lookup(ctx, project)
	if err != nil {
		t.Fatal(err)
	}
	if pair.DSH != "session-bridge-old" {
		t.Fatalf("同一 Codex 会话应保留已有 DSH 会话，实际 %q", pair.DSH)
	}
}

// TestRebindSessionKeepsPendingForSameCodex 验证同一 Codex 会话的已有配对及其待收消息不会被改绑丢掉。
func TestRebindSessionKeepsPendingForSameCodex(t *testing.T) {
	ctx := context.Background()
	store, err := ledger.Open(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	const project = "d:\\project\\pending"
	if err := store.Bind(ctx, ledger.Pair{Project: project, Codex: "codex-one", DSH: "session-existing"}); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Stage(ctx, ledger.Conversation{Project: project, Client: "dsh", SessionID: "session-existing"},
		[]ledger.Message{{ID: "dsh-message-1", Role: "user", Text: "待收"}}); err != nil {
		t.Fatal(err)
	}
	before, err := store.Inbox(ctx, "codex")
	if err != nil {
		t.Fatal(err)
	}
	if len(before) != 1 || before[0].SessionID != "codex-one" {
		t.Fatalf("改绑前应能看到待收会话，实际 %+v", before)
	}

	if err := rebindSession(ctx, store, project, "codex-one"); err != nil {
		t.Fatal(err)
	}
	after, err := store.Inbox(ctx, "codex")
	if err != nil {
		t.Fatal(err)
	}
	if len(after) != 1 || after[0].SessionID != "codex-one" {
		t.Fatalf("同一 Codex 会话改绑后待收会话不应消失，实际 %+v", after)
	}
}

func TestRebindSessionCreatesPairForNewProject(t *testing.T) {
	ctx := context.Background()
	store, err := ledger.Open(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	const project = "d:\\project\\new"
	if err := rebindSession(ctx, store, project, "codex-new"); err != nil {
		t.Fatal(err)
	}
	pair, err := store.Lookup(ctx, project)
	if err != nil {
		t.Fatal(err)
	}
	if pair.Codex != "codex-new" || pair.DSH != ledger.DerivedDSHSession(project, "codex-new") {
		t.Fatalf("首次切换应建立派生配对，实际 %+v", pair)
	}
}
