package ledger

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
)

// Navigation 是用户最近发起的一次窗口切换。
type Navigation struct {
	Token     string `json:"token"`
	SessionID string `json:"sessionId"`
	Pending   bool   `json:"pending"`
	Project   string `json:"project,omitempty"`
	Title     string `json:"title,omitempty"`
}

// DerivedDSHSession 按项目和 Codex 会话稳定派生一个独立的 DSH 会话 ID。
// 同一个 Codex 会话再次切换时仍回到同一个 DSH 会话，不同会话不会混在一起。
func DerivedDSHSession(project, codexSession string) string {
	digest := sha256.Sum256([]byte(project + "\x00" + codexSession))
	return fmt.Sprintf("session-bridge-%x", digest[:16])
}

// DerivedWorkBuddySession 按项目和源会话稳定派生 WorkBuddy 的本地会话 ID。
// WorkBuddy 的本地会话 ID 是 UUID 形状，因此把哈希格式化成 v4 UUID；
// 同一个源会话再次切换仍打开同一个 WorkBuddy 会话。
func DerivedWorkBuddySession(project, sourceSession string) string {
	digest := sha256.Sum256([]byte("workbuddy\x00" + project + "\x00" + sourceSession))
	var id [16]byte
	copy(id[:], digest[:16])
	id[6] = (id[6] & 0x0f) | 0x40
	id[8] = (id[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", id[0:4], id[4:6], id[6:8], id[8:10], id[10:16])
}

// EnsureCodexPair 仅在项目尚未配对时登记由桥接创建的 DSH 会话 ID。
func (s *Store) EnsureCodexPair(ctx context.Context, from Conversation) (Pair, error) {
	return s.EnsurePair(ctx, Pair{
		Project: from.Project,
		Codex:   from.SessionID,
		DSH:     DerivedDSHSession(from.Project, from.SessionID),
	})
}

// EnsurePair 登记首次自动匹配，保留项目已存在的配对。
func (s *Store) EnsurePair(ctx context.Context, pair Pair) (Pair, error) {
	_, err := s.db.ExecContext(ctx, `INSERT INTO pairs (project, codex, dsh) VALUES (?, ?, ?) ON CONFLICT(project) DO NOTHING`,
		pair.Project, pair.Codex, pair.DSH)
	if err != nil {
		return Pair{}, fmt.Errorf("建立项目配对: %w", err)
	}
	return s.Lookup(ctx, pair.Project)
}

// NavigateDSH 告诉 DSH 界面在收件完成后打开配对会话。
func (s *Store) NavigateDSH(ctx context.Context, pair Pair) error {
	return s.NavigateDSHWithTitle(ctx, pair, "")
}

// NavigateDSHWithTitle 请求 DSH 在写完聊天和标题后打开配对会话。
func (s *Store) NavigateDSHWithTitle(ctx context.Context, pair Pair, title string) error {
	token := rand.Text()
	_, err := s.db.ExecContext(ctx, `INSERT INTO dsh_navigation (slot, token, project, session_id, title) VALUES (1, ?, ?, ?, ?)
		ON CONFLICT(slot) DO UPDATE SET token=excluded.token, project=excluded.project, session_id=excluded.session_id, title=excluded.title`,
		token, pair.Project, pair.DSH, title)
	if err != nil {
		return fmt.Errorf("登记 DSH 界面切换: %w", err)
	}
	return nil
}

// LatestNavigation 返回最近的切换请求及其文字历史是否仍在收件箱中。
func (s *Store) LatestNavigation(ctx context.Context) (*Navigation, error) {
	var request Navigation
	err := s.db.QueryRowContext(ctx, `SELECT n.token, n.session_id, n.project, n.title, EXISTS (
		SELECT 1 FROM messages m WHERE m.project = p.project AND m.source = 'codex' AND m.source_session = p.codex
		AND m.target_session = p.dsh AND m.received_at IS NULL)
		FROM dsh_navigation n JOIN pairs p ON p.project = n.project AND p.dsh = n.session_id`).
		Scan(&request.Token, &request.SessionID, &request.Project, &request.Title, &request.Pending)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("读取待切换的 DSH 会话: %w", err)
	}
	return &request, nil
}

// AcknowledgeDSHTitle 确认这个导航请求的标题已处理，保留更新的请求。
func (s *Store) AcknowledgeDSHTitle(ctx context.Context, token string) error {
	if _, err := s.db.ExecContext(ctx, "UPDATE dsh_navigation SET title = '' WHERE token = ?", token); err != nil {
		return fmt.Errorf("确认 DSH 会话标题: %w", err)
	}
	return nil
}

// FinishNavigation 移除界面已经领取的切换，保留之后新建的请求。
func (s *Store) FinishNavigation(ctx context.Context, token string) error {
	if _, err := s.db.ExecContext(ctx, "DELETE FROM dsh_navigation WHERE token = ?", token); err != nil {
		return fmt.Errorf("完成界面切换: %w", err)
	}
	return nil
}
