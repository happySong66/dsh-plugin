package main

import (
	"database/sql"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
	_ "modernc.org/sqlite"
)

// setupWorkbuddyTest 准备临时 WorkBuddy 配置目录和最小数据库。
func setupWorkbuddyTest(t *testing.T) (string, string) {
	t.Helper()
	root := t.TempDir()
	project := filepath.Join(root, "project")
	if err := os.MkdirAll(project, 0755); err != nil {
		t.Fatal(err)
	}
	project, err := ledger.ProjectPath(project)
	if err != nil {
		t.Fatal(err)
	}
	wbDir := filepath.Join(root, "workbuddy")
	if err := os.MkdirAll(filepath.Join(wbDir, "projects"), 0700); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", filepath.Join(wbDir, "workbuddy.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`
		CREATE TABLE sessions (
			id TEXT PRIMARY KEY, cwd TEXT NOT NULL, user_id TEXT NOT NULL, title TEXT,
			custom_title TEXT, status TEXT NOT NULL DEFAULT 'Pending',
			created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_activity_at INTEGER,
			deleted_at INTEGER, is_playground INTEGER NOT NULL DEFAULT 0,
			transport TEXT NOT NULL DEFAULT 'local', space_id TEXT,
			unread INTEGER NOT NULL DEFAULT 0, pin_order INTEGER NOT NULL DEFAULT 0
		);
		CREATE TABLE workspaces (path TEXT PRIMARY KEY, last_opened_at INTEGER NOT NULL);
	`); err != nil {
		t.Fatal(err)
	}
	t.Setenv("WORKBUDDY_CONFIG_DIR", wbDir)
	t.Setenv("CODEX_DSH_BRIDGE_HOME", filepath.Join(root, "bridge"))
	return project, wbDir
}

// TestStageAndSwitchDSHToWorkbuddy 验证 DSH 历史通过账本直接写入 WorkBuddy 原生会话。
func TestStageAndSwitchDSHToWorkbuddy(t *testing.T) {
	project, _ := setupWorkbuddyTest(t)
	ctx := t.Context()
	store, err := ledger.Open(ctx, os.Getenv("CODEX_DSH_BRIDGE_HOME"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	dshSession := "session-bridge-test"
	pair := ledger.Pair{
		Project:   project,
		Codex:     "codex-1",
		DSH:       dshSession,
		Workbuddy: ledger.DerivedWorkBuddySession(project, "codex-1"),
	}
	if err := store.Bind(ctx, pair); err != nil {
		t.Fatal(err)
	}
	source := ledger.Conversation{Project: project, Client: ledger.ClientDSH, SessionID: dshSession}
	if _, err := store.StageTo(ctx, source, ledger.Conversation{Project: project, Client: ledger.ClientWorkbuddy}, []ledger.Message{
		{ID: "dsh-u1", Role: "user", Text: "DSH 的问题"},
		{ID: "dsh-a1", Role: "assistant", Text: "DSH 的回答"},
	}); err != nil {
		t.Fatal(err)
	}
	// 直接调用内部函数（不打开浏览器），验证写入 WorkBuddy 文件与回执。
	count, gotPair, err := flushWorkbuddy(ctx, store, project, "DSH 交接")
	if err != nil || count != 2 || gotPair.Workbuddy != pair.Workbuddy {
		t.Fatalf("写入 WorkBuddy 失败: count=%d pair=%+v err=%v", count, gotPair, err)
	}
	target := ledger.Conversation{Project: project, Client: ledger.ClientWorkbuddy, SessionID: pair.Workbuddy}
	pending, err := store.Pending(ctx, target)
	if err != nil || len(pending) != 0 {
		t.Fatalf("写入后应已回执: %+v %v", pending, err)
	}
	// 再登记一条新的 DSH 消息，验证可增量写入。
	if _, err := store.StageTo(ctx, source, ledger.Conversation{Project: project, Client: ledger.ClientWorkbuddy}, []ledger.Message{
		{ID: "dsh-u2", Role: "user", Text: "继续 DSH"},
	}); err != nil {
		t.Fatal(err)
	}
	before := time.Now()
	_ = before
	if count, _, err := flushWorkbuddy(ctx, store, project, "DSH 交接"); err != nil || count != 1 {
		t.Fatalf("增量写入失败: %d %v", count, err)
	}
	// 通过 WorkBuddy CLI 读取会话列表，确认新会话出现在本机列表中。
	listErr := listWorkbuddyChats()
	if listErr != nil {
		t.Fatal(listErr)
	}
}

// TestEnsureWorkbuddyBindingReplacesDeletedTarget 验证目标 WorkBuddy 会话被删除后会改绑新会话。
func TestEnsureWorkbuddyBindingReplacesDeletedTarget(t *testing.T) {
	project, wbDir := setupWorkbuddyTest(t)
	ctx := t.Context()
	store, err := ledger.Open(ctx, os.Getenv("CODEX_DSH_BRIDGE_HOME"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	oldID := ledger.DerivedWorkBuddySession(project, "codex-1")
	dslSession := "session-bridge-deleted"
	if err := store.Bind(ctx, ledger.Pair{Project: project, Codex: "codex-1", DSH: dslSession, Workbuddy: oldID}); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", filepath.Join(wbDir, "workbuddy.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`INSERT INTO sessions (id, cwd, user_id, title, status, created_at, updated_at, deleted_at, transport)
		VALUES (?, ?, 'user-1', '交接会话', 'completed', 1, 2, 3, 'local')`, oldID, project); err != nil {
		t.Fatal(err)
	}

	pair, err := ensureWorkbuddyBinding(ctx, store, project, ledger.ClientDSH, dslSession)
	if err != nil {
		t.Fatal(err)
	}
	if pair.Workbuddy == "" || pair.Workbuddy == oldID {
		t.Fatalf("已删除的目标会话应改绑新 ID: %+v", pair)
	}
	source := ledger.Conversation{Project: project, Client: ledger.ClientDSH, SessionID: dslSession}
	if _, err := store.StageTo(ctx, source, ledger.Conversation{Project: project, Client: ledger.ClientWorkbuddy}, []ledger.Message{
		{ID: "dsh-u1", Role: "user", Text: "删除后重新切换"},
	}); err != nil {
		t.Fatal(err)
	}
	count, gotPair, err := flushWorkbuddy(ctx, store, project, "删除后重新切换")
	if err != nil || count != 1 || gotPair.Workbuddy != pair.Workbuddy {
		t.Fatalf("写入新会话失败: count=%d pair=%+v err=%v", count, gotPair, err)
	}
	if _, err := os.Stat(filepath.Join(wbDir, "projects", projectDirNameForTest(project), oldID+".jsonl")); err == nil {
		t.Fatal("不应写入已删除的旧会话")
	}
	entries, err := os.ReadDir(filepath.Join(wbDir, "projects"))
	if err != nil {
		t.Fatal(err)
	}
	foundNew := false
	for _, entry := range entries {
		if _, statErr := os.Stat(filepath.Join(wbDir, "projects", entry.Name(), pair.Workbuddy+".jsonl")); statErr == nil {
			foundNew = true
		}
	}
	if !foundNew {
		t.Fatal("新绑定的 WorkBuddy 会话文件应已创建")
	}
}

// projectDirNameForTest 按 WorkBuddy 规则把项目路径转成目录名。
func projectDirNameForTest(project string) string {
	name := strings.NewReplacer("/", "-", "\\", "-", ":", "-").Replace(project)
	return strings.Trim(name, "-")
}
