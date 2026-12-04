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
}

// EnsureCodexPair 仅在项目尚未配对时登记由桥接创建的 DSH 会话 ID。
func (s *Store) EnsureCodexPair(ctx context.Context, from Conversation) (Pair, error) {
	digest := sha256.Sum256([]byte(from.Project + "\x00" + from.SessionID))
	sessionID := fmt.Sprintf("session-bridge-%x", digest[:16])
	return s.EnsurePair(ctx, Pair{Project: from.Project, Codex: from.SessionID, DSH: sessionID})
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
	token := rand.Text()
	_, err := s.db.ExecContext(ctx, `INSERT INTO dsh_navigation (slot, token, project, session_id) VALUES (1, ?, ?, ?)
		ON CONFLICT(slot) DO UPDATE SET token=excluded.token, project=excluded.project, session_id=excluded.session_id`,
		token, pair.Project, pair.DSH)
	if err != nil {
		return fmt.Errorf("登记 DSH 界面切换: %w", err)
	}
	return nil
}

// LatestNavigation 返回最近的切换请求及其文字历史是否仍在收件箱中。
func (s *Store) LatestNavigation(ctx context.Context) (*Navigation, error) {
	var request Navigation
	err := s.db.QueryRowContext(ctx, `SELECT n.token, n.session_id, EXISTS (
		SELECT 1 FROM messages m WHERE m.project = p.project AND m.source = 'codex' AND m.source_session = p.codex
		AND m.target_session = p.dsh AND m.received_at IS NULL)
		FROM dsh_navigation n JOIN pairs p ON p.project = n.project AND p.dsh = n.session_id`).
		Scan(&request.Token, &request.SessionID, &request.Pending)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("读取待切换的 DSH 会话: %w", err)
	}
	return &request, nil
}

// FinishNavigation 移除界面已经领取的切换，保留之后新建的请求。
func (s *Store) FinishNavigation(ctx context.Context, token string) error {
	if _, err := s.db.ExecContext(ctx, "DELETE FROM dsh_navigation WHERE token = ?", token); err != nil {
		return fmt.Errorf("完成界面切换: %w", err)
	}
	return nil
}
