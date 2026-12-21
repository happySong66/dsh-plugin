package workbuddy

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
	_ "modernc.org/sqlite"
)

type writeRow struct {
	Type         string         `json:"type"`
	ID           string         `json:"id"`
	SessionID    string         `json:"sessionId,omitempty"`
	Cwd          string         `json:"cwd,omitempty"`
	ParentID     string         `json:"parentId,omitempty"`
	Role         string         `json:"role,omitempty"`
	Timestamp    int64          `json:"timestamp"`
	Content      []contentBlock `json:"content,omitempty"`
	Status       string         `json:"status,omitempty"`
	CustomTitle  string         `json:"customTitle,omitempty"`
	Meta         map[string]any `json:"meta,omitempty"`
	ProviderData map[string]any `json:"providerData,omitempty"`
}

func bridgeMessageID(sessionID, sourceMessageID string) string {
	digest := sha256.Sum256([]byte("workbuddy\x00" + sessionID + "\x00" + sourceMessageID))
	return messageIDPrefix + hex.EncodeToString(digest[:12])
}

func encodeRow(row writeRow) (string, error) {
	data, err := json.Marshal(row)
	if err != nil {
		return "", fmt.Errorf("编码 WorkBuddy 会话记录: %w", err)
	}
	return string(data) + "\n", nil
}

func validSessionID(id string) bool {
	if id == "" || len(id) > 128 {
		return false
	}
	for _, r := range id {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			continue
		}
		return false
	}
	return true
}

func acquireLock(path string) (func(), error) {
	lockPath := path + ".bridge-lock"
	for attempt := 0; attempt < 40; attempt++ {
		file, err := os.OpenFile(lockPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err == nil {
			_, _ = fmt.Fprintf(file, "%d\n", os.Getpid())
			_ = file.Close()
			return func() { _ = os.Remove(lockPath) }, nil
		}
		if !errors.Is(err, os.ErrExist) {
			return nil, fmt.Errorf("创建 WorkBuddy 写入锁: %w", err)
		}
		if info, statErr := os.Stat(lockPath); statErr == nil && time.Since(info.ModTime()) > 60*time.Second {
			_ = os.Remove(lockPath)
			continue
		}
		time.Sleep(50 * time.Millisecond)
	}
	return nil, errors.New("WorkBuddy 会话正在被另一个桥接进程写入")
}

func writeFileAtomic(path string, data []byte, mode os.FileMode) error {
	dir := filepath.Dir(path)
	temp, err := os.CreateTemp(dir, ".bridge-*.tmp")
	if err != nil {
		return fmt.Errorf("准备 WorkBuddy 临时文件: %w", err)
	}
	tempName := temp.Name()
	defer func() { _ = os.Remove(tempName) }()
	if _, err := temp.Write(data); err != nil {
		_ = temp.Close()
		return fmt.Errorf("写入 WorkBuddy 临时文件: %w", err)
	}
	if err := temp.Chmod(mode); err != nil {
		_ = temp.Close()
		return fmt.Errorf("设置 WorkBuddy 临时文件权限: %w", err)
	}
	if err := temp.Sync(); err != nil {
		_ = temp.Close()
		return fmt.Errorf("同步 WorkBuddy 临时文件: %w", err)
	}
	if err := temp.Close(); err != nil {
		return fmt.Errorf("关闭 WorkBuddy 临时文件: %w", err)
	}
	if err := os.Rename(tempName, path); err != nil {
		return fmt.Errorf("替换 WorkBuddy 会话文件: %w", err)
	}
	return nil
}

// NewSessionID 生成一个新的 WorkBuddy 会话 ID。
func NewSessionID() string {
	return newUUID()
}

// SessionDeleted 判断该 WorkBuddy 会话是否已在 WorkBuddy 中被标记删除。
func (s *Store) SessionDeleted(sessionID string) bool {
	if !validSessionID(sessionID) {
		return false
	}
	db, err := s.openDB()
	if err != nil {
		return false
	}
	defer db.Close()
	var deletedAt sql.NullInt64
	if err := db.QueryRow("SELECT deleted_at FROM sessions WHERE id = ?", sessionID).Scan(&deletedAt); err != nil {
		return false
	}
	return deletedAt.Valid && deletedAt.Int64 != -1 && deletedAt.Int64 != 0
}

// deletedSessionIDs 返回 WorkBuddy 数据库中所有已软删除的会话 ID。
func (s *Store) deletedSessionIDs() map[string]bool {
	result := make(map[string]bool)
	db, err := s.openDB()
	if err != nil {
		return result
	}
	defer db.Close()
	rows, err := db.Query("SELECT id FROM sessions WHERE deleted_at IS NOT NULL AND deleted_at NOT IN (-1, 0)")
	if err != nil {
		return result
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			result[id] = true
		}
	}
	return result
}

// HealDeletedBinding 检查项目绑定的 WorkBuddy 会话是否已被删除；如果已删除，
// 就改绑到一个新的 WorkBuddy 会话 ID，后续写入会重新建立会话。
func (s *Store) HealDeletedBinding(ctx context.Context, pairs *ledger.Store, project string) (ledger.Pair, error) {
	pair, err := pairs.Lookup(ctx, project)
	if err != nil {
		return pair, err
	}
	if pair.Workbuddy == "" || !s.SessionDeleted(pair.Workbuddy) {
		return pair, nil
	}
	replacement := newUUID()
	for attempt := 0; attempt < 5 && s.SessionDeleted(replacement); attempt++ {
		replacement = newUUID()
	}
	pair.Workbuddy = replacement
	if err := pairs.Bind(ctx, pair); err != nil {
		return ledger.Pair{}, err
	}
	return pair, nil
}

// WriteHistory 把消息以 WorkBuddy 原生 message 行写入目标会话。
// 新会话会生成 session-meta、custom-title、转写文件和 .acp-session.json；
// 已存在的会话只追加缺失的桥接消息，不修改用户已有消息。
// 返回实际新增的消息条数。
func (s *Store) WriteHistory(project, sessionID, title string, messages []ledger.Message, now time.Time) (int, error) {
	if !validSessionID(sessionID) {
		return 0, errors.New("WorkBuddy 会话 ID 不合法")
	}
	resolved, err := ledger.ProjectPath(project)
	if err != nil {
		return 0, err
	}
	if s.SessionDeleted(sessionID) {
		return 0, errors.New("WorkBuddy 会话已被删除，无法写入历史")
	}
	valid := make([]ledger.Message, 0, len(messages))
	seen := make(map[string]bool)
	for _, message := range messages {
		if strings.TrimSpace(message.ID) == "" {
			return 0, errors.New("源消息必须有稳定 ID")
		}
		if message.Role != "user" && message.Role != "assistant" {
			return 0, fmt.Errorf("不支持的消息角色 %q", message.Role)
		}
		if strings.TrimSpace(message.Text) == "" || seen[message.ID] {
			continue
		}
		seen[message.ID] = true
		valid = append(valid, message)
	}
	if len(valid) == 0 {
		return 0, nil
	}

	path, findErr := s.findSessionFile(sessionID)
	isNew := errors.Is(findErr, os.ErrNotExist)
	if isNew && strings.TrimSpace(title) == "" {
		title = "交接会话"
	}
	if findErr != nil && !isNew {
		return 0, findErr
	}
	var existing parsedTranscript
	var original []byte
	if !isNew {
		original, err = os.ReadFile(path)
		if err != nil {
			return 0, fmt.Errorf("读取 WorkBuddy 会话文件: %w", err)
		}
		existing, err = parseTranscript(original)
		if err != nil {
			return 0, err
		}
		if existing.Cwd == "" {
			return 0, errors.New("WorkBuddy 会话缺少项目目录")
		}
		existingProject, err := ledger.ProjectPath(existing.Cwd)
		if err != nil {
			return 0, fmt.Errorf("核对 WorkBuddy 会话目录: %w", err)
		}
		if existingProject != resolved {
			return 0, errors.New("WorkBuddy 会话与项目配对不符")
		}
		busy, deleted, err := s.existingSessionState(sessionID)
		if err != nil {
			return 0, err
		}
		if deleted {
			return 0, errors.New("WorkBuddy 会话已被删除，无法写入历史")
		}
		if busy {
			return 0, ErrSessionBusy
		}
	} else {
		path = s.transcriptPath(resolved, sessionID)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			return 0, fmt.Errorf("创建 WorkBuddy 项目目录: %w", err)
		}
	}

	unlock, err := acquireLock(path)
	if err != nil {
		return 0, err
	}
	defer unlock()

	// 拿到锁后重新读取，避免与另一个进程重复写入。
	if !isNew {
		original, err = os.ReadFile(path)
		if err != nil {
			return 0, fmt.Errorf("读取 WorkBuddy 会话文件: %w", err)
		}
		existing, err = parseTranscript(original)
		if err != nil {
			return 0, err
		}
	}

	lastID := existing.LastID
	base := RunStamp(now)
	if existing.LastTime >= base {
		base = existing.LastTime + 1
	}
	var rows []writeRow
	if isNew {
		rows = append(rows,
			writeRow{
				Type:      "session-meta",
				ID:        sessionID + "-meta",
				SessionID: sessionID,
				Timestamp: base,
				Meta: map[string]any{
					"cwd":             resolved,
					"importedFrom":    BridgeMarker,
					"importSourceKey": "bridge:" + resolved,
				},
			},
		)
		if strings.TrimSpace(title) != "" {
			rows = append(rows, writeRow{
				Type:        "custom-title",
				ID:          sessionID + "-title",
				SessionID:   sessionID,
				CustomTitle: strings.TrimSpace(title),
				Timestamp:   base,
			})
		}
	}
	added := 0
	for _, message := range valid {
		rowID := bridgeMessageID(sessionID, message.ID)
		if existing.MessageIDs[rowID] {
			continue
		}
		timestamp := base + int64(added) + 1
		contentType := "input_text"
		if message.Role == "assistant" {
			contentType = "output_text"
		}
		provider := map[string]any{
			"importedFrom":        BridgeMarker,
			"bridgeSourceMessage": message.ID,
		}
		if message.Role == "user" {
			provider["conversationRequestId"] = fmt.Sprintf("%s-request-%d", sessionID, added)
		}
		rows = append(rows, writeRow{
			Type:         "message",
			ID:           rowID,
			SessionID:    sessionID,
			Cwd:          resolved,
			ParentID:     lastID,
			Role:         message.Role,
			Timestamp:    timestamp,
			Content:      []contentBlock{{Type: contentType, Text: message.Text}},
			Status:       "completed",
			ProviderData: provider,
		})
		lastID = rowID
		added++
	}
	if added == 0 {
		// 消息已全部写入；仍确保桥接新建的会话在索引里存在。
		if err := s.ensureSessionRow(resolved, sessionID, title, base, isNew); err != nil {
			return 0, err
		}
		return 0, nil
	}

	var builder strings.Builder
	if !isNew {
		// 首次改写前保留一份备份，方便人工恢复。
		backupPath := path + ".bridge-backup"
		if _, statErr := os.Stat(backupPath); errors.Is(statErr, os.ErrNotExist) {
			if err := writeFileAtomic(backupPath, original, 0600); err != nil {
				return 0, err
			}
		}
		builder.Write(original)
		if len(original) > 0 && original[len(original)-1] != '\n' {
			builder.WriteByte('\n')
		}
	}
	for _, row := range rows {
		line, err := encodeRow(row)
		if err != nil {
			return 0, err
		}
		builder.WriteString(line)
	}
	if err := writeFileAtomic(path, []byte(builder.String()), 0600); err != nil {
		return 0, err
	}
	if isNew {
		sidecar, err := json.Marshal(map[string]string{"acpSessionId": sessionID})
		if err != nil {
			return 0, err
		}
		if err := writeFileAtomic(filepath.Join(filepath.Dir(path), sessionID+".acp-session.json"), sidecar, 0644); err != nil {
			return 0, err
		}
	}
	if err := s.ensureSessionRow(resolved, sessionID, title, base+int64(added), isNew); err != nil {
		return added, err
	}
	return added, nil
}

func (s *Store) openDB() (*sql.DB, error) {
	if _, err := os.Stat(s.DBPath); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, errors.New("找不到 WorkBuddy 数据库，请先启动并登录 WorkBuddy")
		}
		return nil, fmt.Errorf("检查 WorkBuddy 数据库: %w", err)
	}
	absolute, err := filepath.Abs(s.DBPath)
	if err != nil {
		return nil, fmt.Errorf("解析 WorkBuddy 数据库路径: %w", err)
	}
	uri := url.URL{Scheme: "file", Path: filepath.ToSlash(absolute), RawQuery: "_pragma=busy_timeout(5000)"}
	if runtime.GOOS == "windows" {
		uri.Path = "/" + uri.Path
	}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return nil, fmt.Errorf("打开 WorkBuddy 数据库: %w", err)
	}
	db.SetMaxOpenConns(1)
	return db, nil
}

func sessionColumns(db *sql.DB) (map[string]bool, error) {
	rows, err := db.Query("PRAGMA table_info(sessions)")
	if err != nil {
		return nil, fmt.Errorf("检查 WorkBuddy sessions 表: %w", err)
	}
	defer rows.Close()
	columns := make(map[string]bool)
	for rows.Next() {
		var cid int
		var name, columnType string
		var notNull, pk int
		var defaultValue sql.NullString
		if err := rows.Scan(&cid, &name, &columnType, &notNull, &defaultValue, &pk); err != nil {
			return nil, fmt.Errorf("读取 WorkBuddy sessions 表结构: %w", err)
		}
		columns[name] = true
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("结束 WorkBuddy sessions 表结构读取: %w", err)
	}
	return columns, nil
}

func requireColumns(columns map[string]bool, names []string) error {
	for _, name := range names {
		if !columns[name] {
			return fmt.Errorf("%w: sessions 表缺少 %s 列", ErrUnsupportedFormat, name)
		}
	}
	return nil
}

func tableExists(db *sql.DB, name string) bool {
	var found string
	err := db.QueryRow("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", name).Scan(&found)
	return err == nil && found == name
}

// existingSessionState 查询数据库里是否已有这个会话，以及是否在运行/已删除。
func (s *Store) existingSessionState(sessionID string) (busy bool, deleted bool, err error) {
	db, err := s.openDB()
	if err != nil {
		return false, false, nil
	}
	defer db.Close()
	columns, err := sessionColumns(db)
	if err != nil {
		return false, false, nil
	}
	if err := requireColumns(columns, []string{"id", "status", "deleted_at"}); err != nil {
		return false, false, nil
	}
	var status sql.NullString
	var deletedAt sql.NullInt64
	err = db.QueryRow("SELECT status, deleted_at FROM sessions WHERE id = ?", sessionID).Scan(&status, &deletedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return false, false, nil
	}
	if err != nil {
		return false, false, nil
	}
	if deletedAt.Valid && deletedAt.Int64 != -1 && deletedAt.Int64 != 0 {
		return false, true, nil
	}
	if strings.EqualFold(strings.TrimSpace(status.String), "working") {
		return true, false, nil
	}
	return false, false, nil
}

func newUUID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

func (s *Store) deviceID() string {
	if data, err := os.ReadFile(filepath.Join(s.ConfigDir, "device-id")); err == nil {
		if value := strings.TrimSpace(string(data)); value != "" {
			return value
		}
	}
	return newUUID()
}

// findOrCreateSpace 找到项目对应的本地空间；WorkBuddy 用 space 在侧栏里归组会话。
func (s *Store) findOrCreateSpace(tx *sql.Tx, hasSpaces, hasSpaceFolders bool, userID, project string, stamp int64) sql.NullString {
	if !hasSpaces || userID == "" {
		return sql.NullString{}
	}
	var id string
	err := tx.QueryRow(`SELECT id FROM spaces WHERE primary_folder_path = ? AND user_id = ? AND transport = 'local'
		AND (deleted_at IS NULL OR deleted_at = -1) ORDER BY updated_at DESC LIMIT 1`, project, userID).Scan(&id)
	if err == nil {
		return sql.NullString{String: id, Valid: true}
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return sql.NullString{}
	}
	id = newUUID()
	if _, err := tx.Exec(`INSERT INTO spaces
		(id, user_id, device_id, name, primary_folder_path, create_folder_path, pinned, sort_order, status, transport, conversation_origin, source_kind, deleted_at, created_at, updated_at, last_activity_at)
		VALUES (?, ?, ?, ?, ?, NULL, 0, 0, 'active', 'local', NULL, 'user', -1, ?, ?, ?)`,
		id, userID, s.deviceID(), filepath.Base(project), project, stamp, stamp, stamp); err != nil {
		return sql.NullString{}
	}
	if hasSpaceFolders {
		_, _ = tx.Exec(`INSERT OR IGNORE INTO space_folders (space_id, path, sort_order, type, display_name) VALUES (?, ?, 0, 'local', NULL)`, id, project)
	}
	return sql.NullString{String: id, Valid: true}
}

func (s *Store) ensureSessionRow(project, sessionID, title string, stamp int64, isNew bool) error {
	db, err := s.openDB()
	if err != nil {
		return err
	}
	defer db.Close()
	columns, err := sessionColumns(db)
	if err != nil {
		return err
	}
	if err := requireColumns(columns, []string{"id", "cwd", "user_id", "title", "custom_title", "status", "created_at", "updated_at", "last_activity_at", "deleted_at", "transport"}); err != nil {
		return err
	}
	title = strings.TrimSpace(title)
	// 单连接模式下事务内不能再查询 db，先探测可选表。
	hasSpaces := tableExists(db, "spaces") && s.spacesWritable(db)
	hasSpaceFolders := tableExists(db, "space_folders")
	hasWorkspaces := tableExists(db, "workspaces")
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("开启 WorkBuddy 会话索引事务: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	var dbCwd, dbTitle, dbCustomTitle, dbStatus string
	var deletedAt sql.NullInt64
	err = tx.QueryRow("SELECT cwd, COALESCE(title, ''), COALESCE(custom_title, ''), COALESCE(status, ''), deleted_at FROM sessions WHERE id = ?", sessionID).
		Scan(&dbCwd, &dbTitle, &dbCustomTitle, &dbStatus, &deletedAt)
	switch {
	case err == nil:
		if dbCwd != "" {
			existingProject, projectErr := ledger.ProjectPath(dbCwd)
			if projectErr == nil && existingProject != project {
				return errors.New("WorkBuddy 数据库中的会话属于其他项目")
			}
		}
		if deletedAt.Valid && deletedAt.Int64 != -1 && deletedAt.Int64 != 0 {
			return errors.New("WorkBuddy 会话已被删除")
		}
		if strings.EqualFold(strings.TrimSpace(dbStatus), "working") {
			return ErrSessionBusy
		}
		if _, err := tx.Exec(`UPDATE sessions SET
			updated_at = ?, last_activity_at = ?,
			title = CASE WHEN COALESCE(title, '') = '' AND ? <> '' THEN ? ELSE title END,
			custom_title = CASE WHEN COALESCE(custom_title, '') = '' AND ? <> '' THEN ? ELSE custom_title END
			WHERE id = ?`, stamp, stamp, title, title, title, title, sessionID); err != nil {
			return fmt.Errorf("更新 WorkBuddy 会话索引: %w", err)
		}
	case errors.Is(err, sql.ErrNoRows):
		var userID string
		if userErr := tx.QueryRow("SELECT user_id FROM sessions WHERE COALESCE(user_id, '') <> '' ORDER BY updated_at DESC LIMIT 1").Scan(&userID); userErr != nil && !errors.Is(userErr, sql.ErrNoRows) {
			return fmt.Errorf("读取 WorkBuddy 用户 ID: %w", userErr)
		}
		spaceID := s.findOrCreateSpace(tx, hasSpaces, hasSpaceFolders, userID, project, stamp)
		if _, err := tx.Exec(`INSERT INTO sessions
			(id, cwd, user_id, title, custom_title, status, created_at, updated_at, last_activity_at, deleted_at, transport, is_playground, unread, pin_order, space_id)
			VALUES (?, ?, ?, ?, ?, 'completed', ?, ?, ?, -1, 'local', 0, 0, 0, ?)`,
			sessionID, project, userID, nullIfEmpty(title), nullIfEmpty(title), stamp, stamp, stamp, spaceID); err != nil {
			return fmt.Errorf("写入 WorkBuddy 会话索引: %w", err)
		}
		if hasWorkspaces {
			if _, err := tx.Exec(`INSERT INTO workspaces (path, last_opened_at) VALUES (?, ?)
				ON CONFLICT(path) DO UPDATE SET last_opened_at = excluded.last_opened_at`, project, stamp); err != nil {
				return fmt.Errorf("更新 WorkBuddy 工作区: %w", err)
			}
		}
	default:
		return fmt.Errorf("读取 WorkBuddy 会话索引: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("提交 WorkBuddy 会话索引: %w", err)
	}
	_ = isNew
	return nil
}

func (s *Store) spacesWritable(db *sql.DB) bool {
	rows, err := db.Query("PRAGMA table_info(spaces)")
	if err != nil {
		return false
	}
	defer rows.Close()
	columns := make(map[string]bool)
	for rows.Next() {
		var cid int
		var name, columnType string
		var notNull, pk int
		var defaultValue sql.NullString
		if err := rows.Scan(&cid, &name, &columnType, &notNull, &defaultValue, &pk); err != nil {
			return false
		}
		columns[name] = true
	}
	for _, name := range []string{"id", "user_id", "device_id", "name", "primary_folder_path", "status", "transport", "deleted_at", "created_at", "updated_at"} {
		if !columns[name] {
			return false
		}
	}
	return true
}

func nullIfEmpty(value string) any {
	if value == "" {
		return nil
	}
	return value
}
