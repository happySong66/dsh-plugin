package ledger

import "testing"

// TestNavigateDSH_AutomaticPairAndReadiness 验证目标会话在交接入库后才可跳转。
func TestNavigateDSH_AutomaticPairAndReadiness(t *testing.T) {
	store := testStore(t)
	ctx := t.Context()
	project, err := ProjectPath(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	source := Conversation{Project: project, Client: "codex", SessionID: "codex-A"}
	pair, err := store.EnsureCodexPair(ctx, source)
	if err != nil || pair.Codex != source.SessionID || pair.DSH == "" {
		t.Fatalf("自动配对失败: %+v, %v", pair, err)
	}
	other := Conversation{Project: project, Client: "codex", SessionID: "codex-B"}
	if saved, err := store.EnsureCodexPair(ctx, other); err != nil || saved != pair {
		t.Fatalf("自动配对覆盖了已有会话: %+v, %v", saved, err)
	}
	if _, err := store.Stage(ctx, source, []Message{{ID: "u1", Role: "user", Text: "handoff"}}); err != nil {
		t.Fatal(err)
	}
	if err := store.NavigateDSH(ctx, pair); err != nil {
		t.Fatal(err)
	}
	first, err := store.LatestNavigation(ctx)
	if err != nil || first == nil || !first.Pending || first.SessionID != pair.DSH {
		t.Fatalf("预期写入前要等待: %+v, %v", first, err)
	}
	target := Conversation{Project: project, Client: "dsh", SessionID: pair.DSH}
	deliveries, err := store.Pending(ctx, target)
	if err != nil || len(deliveries) != 1 {
		t.Fatalf("缺少待导入消息: %+v, %v", deliveries, err)
	}
	if err := store.Acknowledge(ctx, target, deliveries[0].ID); err != nil {
		t.Fatal(err)
	}
	if err := store.NavigateDSH(ctx, pair); err != nil {
		t.Fatal(err)
	}
	if err := store.FinishNavigation(ctx, first.Token); err != nil {
		t.Fatal(err)
	}
	ready, err := store.LatestNavigation(ctx)
	if err != nil || ready == nil || ready.Pending || ready.Token == first.Token {
		t.Fatalf("旧请求回执影响了新切换: %+v, %v", ready, err)
	}
}

// TestNavigateDSH_TitleAcknowledgement 验证旧导航回执不会清掉新切换的标题。
func TestNavigateDSH_TitleAcknowledgement(t *testing.T) {
	store := testStore(t)
	ctx := t.Context()
	project, err := ProjectPath(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	pair, err := store.EnsureCodexPair(ctx, Conversation{Project: project, Client: "codex", SessionID: "codex-A"})
	if err != nil {
		t.Fatal(err)
	}
	if err := store.NavigateDSH(ctx, pair); err != nil {
		t.Fatal(err)
	}
	first, err := store.LatestNavigation(ctx)
	if err != nil || first == nil {
		t.Fatalf("读取待切换请求失败: %+v, %v", first, err)
	}
	if err := store.NavigateDSHWithTitle(ctx, pair, "Codex 会话名称"); err != nil {
		t.Fatal(err)
	}
	named, err := store.LatestNavigation(ctx)
	if err != nil || named == nil || named.Pending || named.Title != "Codex 会话名称" || named.Project != project {
		t.Fatalf("预期单独收到标题和项目目录: %+v, %v", named, err)
	}
	if err := store.AcknowledgeDSHTitle(ctx, first.Token); err != nil {
		t.Fatal(err)
	}
	unread, err := store.LatestNavigation(ctx)
	if err != nil || unread == nil || unread.Title != named.Title {
		t.Fatalf("旧回执清除了新标题: %+v, %v", unread, err)
	}
	if err := store.AcknowledgeDSHTitle(ctx, named.Token); err != nil {
		t.Fatal(err)
	}
	acknowledged, err := store.LatestNavigation(ctx)
	if err != nil || acknowledged == nil || acknowledged.Title != "" {
		t.Fatalf("当前标题没有确认: %+v, %v", acknowledged, err)
	}
}
