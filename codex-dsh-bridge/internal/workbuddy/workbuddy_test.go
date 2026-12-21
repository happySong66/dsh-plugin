package workbuddy

import (
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
	_ "modernc.org/sqlite"
)

func newTestStore(t *testing.T) (*Store, string) {
	t.Helper()
	dir := t.TempDir()
	project := filepath.Join(dir, "demo-project")
	if err := os.MkdirAll(project, 0755); err != nil {
		t.Fatal(err)
	}
	project, err := ledger.ProjectPath(project)
	if err != nil {
		t.Fatal(err)
	}
	store := &Store{ConfigDir: filepath.Join(dir, "wb"), DBPath: filepath.Join(dir, "wb", "workbuddy.db")}
	if err := os.MkdirAll(store.ConfigDir, 0700); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", store.DBPath)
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
		CREATE TABLE spaces (id TEXT PRIMARY KEY, primary_folder_path TEXT, deleted_at INTEGER, updated_at INTEGER);
		INSERT INTO sessions (id, cwd, user_id, title, status, created_at, updated_at, deleted_at, transport)
		VALUES ('existing-user', '/tmp', 'user-1', '旧会话', 'completed', 1, 1, -1, 'local');
	`); err != nil {
		t.Fatal(err)
	}
	return store, project
}

func TestWriteHistoryCreatesImportedSession(t *testing.T) {
	store, project := newTestStore(t)
	sessionID := ledger.DerivedWorkBuddySession(project, "codex-1")
	now := time.UnixMilli(1797825000000)
	messages := []ledger.Message{
		{ID: "codex-u1", Role: "user", Text: "第一句"},
		{ID: "codex-a1", Role: "assistant", Text: "第一句回复"},
	}
	added, err := store.WriteHistory(project, sessionID, "来自 Codex 的会话", messages, now)
	if err != nil || added != 2 {
		t.Fatalf("新增写入数量应为 2，实际 %d，错误 %v", added, err)
	}
	path := filepath.Join(store.projectsDir(), projectDirName(project), sessionID+".jsonl")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	parsed, err := parseTranscript(data)
	if err != nil {
		t.Fatal(err)
	}
	if parsed.Cwd != project || parsed.Title != "来自 Codex 的会话" {
		t.Fatalf("会话元数据不正确: cwd=%q title=%q", parsed.Cwd, parsed.Title)
	}
	if len(parsed.Rows) < 4 || parsed.Rows[0].Type != "session-meta" || parsed.Rows[1].Type != "custom-title" {
		t.Fatalf("新会话应以 session-meta 和 custom-title 开头: %+v", parsed.Rows)
	}
	sidecar, err := os.ReadFile(filepath.Join(filepath.Dir(path), sessionID+".acp-session.json"))
	if err != nil || !strings.Contains(string(sidecar), sessionID) {
		t.Fatalf("缺少 .acp-session.json: %v %s", err, sidecar)
	}
	// 读取时桥接导入的消息应被过滤掉。
	history, err := store.ReadHistory(project, sessionID)
	if err != nil {
		t.Fatal(err)
	}
	if len(history.Messages) != 0 {
		t.Fatalf("桥接导入的消息不应再被导出: %+v", history.Messages)
	}
	// 界面展示则应包含桥接导入的消息。
	display, err := store.ReadDisplayHistory(project, sessionID)
	if err != nil {
		t.Fatal(err)
	}
	if len(display.Messages) != 2 || display.Messages[0].Text != "第一句" || display.Messages[1].Text != "第一句回复" {
		t.Fatalf("界面展示历史不正确: %+v", display.Messages)
	}
	// 再次写入相同消息不应重复。
	if added, err := store.WriteHistory(project, sessionID, "来自 Codex 的会话", messages, now.Add(time.Second)); err != nil || added != 0 {
		t.Fatalf("重复写入不应新增，实际 %d，错误 %v", added, err)
	}
	// 追加新增消息。
	if added, err := store.WriteHistory(project, sessionID, "来自 Codex 的会话", []ledger.Message{{ID: "codex-u2", Role: "user", Text: "第二句"}}, now.Add(2*time.Second)); err != nil || added != 1 {
		t.Fatalf("增量写入应为 1，实际 %d，错误 %v", added, err)
	}
	history, err = store.ReadHistory(project, sessionID)
	if err != nil {
		t.Fatal(err)
	}
	if len(history.Messages) != 0 {
		t.Fatalf("增量写入的桥接消息也不应被导出: %+v", history.Messages)
	}
	// 数据库索引应已创建。
	db, err := store.openDB()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var title, custom, cwd string
	if err := db.QueryRow("SELECT title, custom_title, cwd FROM sessions WHERE id = ?", sessionID).Scan(&title, &custom, &cwd); err != nil {
		t.Fatal(err)
	}
	if title != "来自 Codex 的会话" || custom != title || cwd != project {
		t.Fatalf("sessions 索引不正确: title=%q custom=%q cwd=%q", title, custom, cwd)
	}
}

func TestWriteHistoryAppendsToExistingSessionAndReadsNativeMessages(t *testing.T) {
	store, project := newTestStore(t)
	sessionID := "733958cd-9cfe-4a7c-a902-c7822e971af4"
	dir := filepath.Join(store.projectsDir(), projectDirName(project))
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	rows := []map[string]any{
		{"type": "session-meta", "id": sessionID + "-meta", "sessionId": sessionID, "timestamp": 100, "meta": map[string]any{"cwd": project}},
		{"type": "ai-title", "id": "title", "sessionId": sessionID, "aiTitle": "原会话标题", "timestamp": 100},
		{"type": "message", "id": "native-user", "sessionId": sessionID, "cwd": project, "role": "user", "timestamp": 110,
			"content": []map[string]string{{"type": "input_text", "text": "<system-reminder>x</system-reminder><user_query>我的问题</user_query>"}}},
		{"type": "function_call", "id": "call-1", "sessionId": sessionID, "timestamp": 120},
		{"type": "message", "id": "native-assistant", "sessionId": sessionID, "cwd": project, "parentId": "native-user", "role": "assistant", "timestamp": 130,
			"content": []map[string]string{{"type": "output_text", "text": "原回复"}}},
	}
	var builder strings.Builder
	for _, row := range rows {
		line, _ := json.Marshal(row)
		builder.Write(line)
		builder.WriteByte('\n')
	}
	path := filepath.Join(dir, sessionID+".jsonl")
	if err := os.WriteFile(path, []byte(builder.String()), 0600); err != nil {
		t.Fatal(err)
	}
	db, err := store.openDB()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO sessions (id, cwd, user_id, title, status, created_at, updated_at, deleted_at, transport)
		VALUES (?, ?, 'user-1', '原会话标题', 'completed', 1, 1, NULL, 'local')`, sessionID, project); err != nil {
		t.Fatal(err)
	}
	db.Close()

	history, err := store.ReadHistory(project, sessionID)
	if err != nil {
		t.Fatal(err)
	}
	if history.Title != "原会话标题" || len(history.Messages) != 2 || history.Messages[0].Text != "我的问题" || history.Messages[1].Text != "原回复" {
		t.Fatalf("读取原生消息不正确: %+v", history)
	}
	added, err := store.WriteHistory(project, sessionID, "来自 Codex 的会话", []ledger.Message{
		{ID: "src-1", Role: "user", Text: "导入的问题"},
		{ID: "src-2", Role: "assistant", Text: "导入的回答"},
	}, time.UnixMilli(200))
	if err != nil || added != 2 {
		t.Fatalf("追加写入应为 2，实际 %d，错误 %v", added, err)
	}
	backup, err := os.ReadFile(path + ".bridge-backup")
	if err != nil || !strings.Contains(string(backup), "native-assistant") {
		t.Fatalf("首次写入前应备份原文件: %v", err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	parsed, err := parseTranscript(data)
	if err != nil {
		t.Fatal(err)
	}
	if len(parsed.Rows) != len(rows)+2 {
		t.Fatalf("追加后应有 %d 行，实际 %d", len(rows)+2, len(parsed.Rows))
	}
	last := parsed.Rows[len(parsed.Rows)-1]
	if last.ParentID == "" || last.Role != "assistant" || providerString(last.ProviderData, "importedFrom") != BridgeMarker {
		t.Fatalf("追加行的父链或标记不正确: %+v", last)
	}
	// 原生消息仍能被导出，桥接消息被跳过。
	history, err = store.ReadHistory(project, sessionID)
	if err != nil {
		t.Fatal(err)
	}
	if len(history.Messages) != 2 || history.Messages[0].ID != "native-user" || history.Messages[1].ID != "native-assistant" {
		t.Fatalf("导出应只包含原生消息: %+v", history.Messages)
	}
	// 用户继续在 WorkBuddy 回复后，新的原生消息应被读出。
	extra := map[string]any{"type": "message", "id": "native-user-2", "sessionId": sessionID, "cwd": project, "role": "user", "timestamp": 300,
		"content": []map[string]string{{"type": "input_text", "text": "继续聊"}}}
	line, _ := json.Marshal(extra)
	f, _ := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0600)
	_, _ = f.Write(append(line, '\n'))
	f.Close()
	history, err = store.ReadHistory(project, sessionID)
	if err != nil {
		t.Fatal(err)
	}
	if len(history.Messages) != 3 || history.Messages[2].Text != "继续聊" {
		t.Fatalf("用户继续对话后的消息应被读出: %+v", history.Messages)
	}
}

func TestWriteHistoryRefusesBusySession(t *testing.T) {
	store, project := newTestStore(t)
	sessionID := "733958cd-9cfe-4a7c-a902-c7822e999999"
	dir := filepath.Join(store.projectsDir(), projectDirName(project))
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, sessionID+".jsonl")
	meta, _ := json.Marshal(map[string]any{"type": "session-meta", "id": sessionID + "-meta", "sessionId": sessionID, "timestamp": 1, "meta": map[string]any{"cwd": project}})
	if err := os.WriteFile(path, append(meta, '\n'), 0600); err != nil {
		t.Fatal(err)
	}
	db, _ := store.openDB()
	if _, err := db.Exec(`INSERT INTO sessions (id, cwd, user_id, title, status, created_at, updated_at, deleted_at, transport)
		VALUES (?, ?, 'user-1', '忙', 'working', 1, 1, -1, 'local')`, sessionID, project); err != nil {
		t.Fatal(err)
	}
	db.Close()
	_, err := store.WriteHistory(project, sessionID, "", []ledger.Message{{ID: "m1", Role: "user", Text: "hello"}}, time.Now())
	if !errors.Is(err, ErrSessionBusy) {
		t.Fatalf("运行中的会话应拒绝写入，实际错误 %v", err)
	}
}

func TestCleanUserTextAndListSessions(t *testing.T) {
	store, project := newTestStore(t)
	if got := cleanUserText("<system-reminder>a</system-reminder><user_query> 真问题 </user_query>"); got != "真问题" {
		t.Fatalf("用户文本提取错误: %q", got)
	}
	if got := cleanUserText("<system-reminder>a</system-reminder> 纯文本 "); got != "纯文本" {
		t.Fatalf("系统提醒应被移除: %q", got)
	}
	sessionID := ledger.DerivedWorkBuddySession(project, "codex-2")
	if _, err := store.WriteHistory(project, sessionID, "列表标题", []ledger.Message{{ID: "u", Role: "user", Text: "hi"}}, time.UnixMilli(500)); err != nil {
		t.Fatal(err)
	}
	sessions, err := store.ListSessions(10)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, session := range sessions {
		if session.ID == sessionID && session.Project == project && session.Title == "列表标题" {
			found = true
		}
	}
	if !found {
		t.Fatalf("列表中找不到写入的会话: %+v", sessions)
	}
}

func TestWriteHistoryRejectsUnknownSchema(t *testing.T) {
	dir := t.TempDir()
	project := filepath.Join(dir, "p")
	os.MkdirAll(project, 0755)
	store := &Store{ConfigDir: filepath.Join(dir, "wb"), DBPath: filepath.Join(dir, "wb", "workbuddy.db")}
	os.MkdirAll(store.ConfigDir, 0700)
	db, _ := sql.Open("sqlite", store.DBPath)
	db.Exec("CREATE TABLE sessions (id TEXT PRIMARY KEY, cwd TEXT)")
	db.Close()
	_, err := store.WriteHistory(project, ledger.DerivedWorkBuddySession(project, "x"), "t", []ledger.Message{{ID: "u", Role: "user", Text: "hi"}}, time.Now())
	if !errors.Is(err, ErrUnsupportedFormat) {
		t.Fatalf("列缺失应返回 ErrUnsupportedFormat，实际 %v", err)
	}
}

func TestDeletedSessionHealedAndHidden(t *testing.T) {
	store, project := newTestStore(t)
	ctx := t.Context()
	pairs, err := ledger.Open(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer pairs.Close()

	deletedID := "7c7cb866-af0d-4cfb-9f98-a678a86f74d6"
	dir := filepath.Join(store.projectsDir(), projectDirName(project))
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	rows := []map[string]any{
		{"type": "session-meta", "id": deletedID + "-meta", "sessionId": deletedID, "timestamp": 1, "meta": map[string]any{"cwd": project}},
		{"type": "custom-title", "id": deletedID + "-title", "sessionId": deletedID, "customTitle": "已删除会话", "timestamp": 2},
		{"type": "message", "id": "u1", "role": "user", "sessionId": deletedID, "cwd": project, "timestamp": 3, "content": []map[string]string{{"type": "input_text", "text": "你好"}}},
	}
	var content []byte
	for _, row := range rows {
		line, err := json.Marshal(row)
		if err != nil {
			t.Fatal(err)
		}
		content = append(append(content, line...), '\n')
	}
	path := filepath.Join(dir, deletedID+".jsonl")
	if err := os.WriteFile(path, content, 0600); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", store.DBPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`INSERT INTO sessions (id, cwd, user_id, title, status, created_at, updated_at, deleted_at, transport)
		VALUES (?, ?, 'user-1', '已删除会话', 'completed', 1, 2, 3, 'local')`, deletedID, project); err != nil {
		t.Fatal(err)
	}

	if err := pairs.Bind(ctx, ledger.Pair{Project: project, Codex: "codex-1", DSH: "session-bridge-test", Workbuddy: deletedID}); err != nil {
		t.Fatal(err)
	}
	if !store.SessionDeleted(deletedID) {
		t.Fatal("应检测到会话已删除")
	}
	healed, err := store.HealDeletedBinding(ctx, pairs, project)
	if err != nil {
		t.Fatal(err)
	}
	if healed.Workbuddy == "" || healed.Workbuddy == deletedID {
		t.Fatalf("已删除会话应改绑到新 ID: %+v", healed)
	}
	if restored, err := pairs.Lookup(ctx, project); err != nil || restored.Workbuddy != healed.Workbuddy {
		t.Fatalf("新绑定应写回账本: %+v %v", restored, err)
	}
	again, err := store.HealDeletedBinding(ctx, pairs, project)
	if err != nil || again.Workbuddy != healed.Workbuddy {
		t.Fatalf("未删除会话不应再次改绑: %+v %v", again, err)
	}
	// 已删除会话不再出现在列表里，也不能读写。
	list, err := store.ListSessions(0)
	if err != nil {
		t.Fatal(err)
	}
	for _, session := range list {
		if session.ID == deletedID {
			t.Fatalf("已删除会话不应出现在列表: %+v", session)
		}
	}
	if _, err := store.ReadHistory(project, deletedID); err == nil {
		t.Fatal("已删除会话不应能读取")
	}
	if _, err := store.WriteHistory(project, deletedID, "已删除会话", []ledger.Message{{ID: "u2", Role: "user", Text: "继续"}}, time.Now()); err == nil {
		t.Fatal("已删除会话不应能写入")
	}
	// 改绑后的新 ID 可以新建会话。
	if added, err := store.WriteHistory(project, healed.Workbuddy, "交接会话", []ledger.Message{{ID: "u3", Role: "user", Text: "重新开始"}}, time.Now()); err != nil || added != 1 {
		t.Fatalf("新会话应可写入: added=%d err=%v", added, err)
	}
}
