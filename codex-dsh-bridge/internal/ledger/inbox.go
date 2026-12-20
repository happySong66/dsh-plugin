package ledger

import (
	"context"
	"errors"
	"fmt"
)

// Inbox 返回当前配对中存在待收消息的目标会话。
func (s *Store) Inbox(ctx context.Context, client string) ([]Conversation, error) {
	if client != "dsh" && client != "codex" {
		return nil, errors.New("收件客户端必须是 codex 或 dsh")
	}
	rows, err := s.db.QueryContext(ctx, `SELECT DISTINCT p.project, m.target_session
		FROM messages m JOIN pairs p ON m.project = p.project
		WHERE m.received_at IS NULL AND m.source <> ?
		AND ((m.source = 'codex' AND m.source_session = p.codex AND m.target_session = p.dsh)
		  OR (m.source = 'dsh'   AND m.source_session = p.dsh   AND m.target_session = p.codex))
		ORDER BY p.project, m.target_session`, client)
	if err != nil {
		return nil, fmt.Errorf("读取待收会话: %w", err)
	}
	inbox := make([]Conversation, 0)
	for rows.Next() {
		item := Conversation{Client: client}
		if err := rows.Scan(&item.Project, &item.SessionID); err != nil {
			return nil, errors.Join(fmt.Errorf("读取目标会话: %w", err), rows.Close())
		}
		inbox = append(inbox, item)
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return nil, fmt.Errorf("结束待收会话查询: %w", err)
	}
	return inbox, nil
}
