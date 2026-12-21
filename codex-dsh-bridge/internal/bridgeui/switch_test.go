package bridgeui

import (
	"context"
	"testing"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
)

// TestRebindSessionUsesDerivedDSH 验证切换到另一个 Codex 会话时会使用独立 DSH 会话。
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

	// 即使 Codex 会话相同，旧的非派生 DSH 会话也要换成专属会话。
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
	if pair.DSH != want {
		t.Fatalf("同 Codex 会话也应使用派生 DSH 会话，实际 %q", pair.DSH)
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
