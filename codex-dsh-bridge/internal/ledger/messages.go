package ledger

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
)

// Stage 按源端顺序把尚未登记的消息写入同一事务，返回新入队的数量。
func (s *Store) Stage(ctx context.Context, from Conversation, messages []Message) (int64, error) {
	if err := validateMessages(messages); err != nil {
		return 0, err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, fmt.Errorf("开启消息入队事务: %w", err)
	}
	targetSession, err := pairedSession(ctx, tx, from)
	if err != nil {
		return 0, rollback(tx, err)
	}
	var queued int64
	for _, message := range messages {
		result, err := tx.ExecContext(ctx, `INSERT INTO messages
			(project, source, source_session, target_session, source_message, role, text)
			VALUES (?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(project, source, source_session, target_session, source_message) DO NOTHING`,
			from.Project, from.Client, from.SessionID, targetSession, message.ID, message.Role, message.Text)
		if err != nil {
			return 0, rollback(tx, fmt.Errorf("消息入队: %w", err))
		}
		count, err := result.RowsAffected()
		if err != nil {
			return 0, rollback(tx, fmt.Errorf("统计入队数量: %w", err))
		}
		queued += count
	}
	if err := tx.Commit(); err != nil {
		return 0, fmt.Errorf("提交消息入队: %w", err)
	}
	return queued, nil
}

func validateMessages(messages []Message) error {
	for _, message := range messages {
		if strings.TrimSpace(message.ID) == "" {
			return errors.New("源消息必须有稳定 ID")
		}
		if message.Role != "user" && message.Role != "assistant" {
			return fmt.Errorf("不支持的消息角色 %q", message.Role)
		}
	}
	return nil
}

func pairedSession(ctx context.Context, tx *sql.Tx, local Conversation) (string, error) {
	var codex, dsh string
	err := tx.QueryRowContext(ctx, "SELECT codex, dsh FROM pairs WHERE project = ?", local.Project).Scan(&codex, &dsh)
	if errors.Is(err, sql.ErrNoRows) {
		return "", fmt.Errorf("项目还没有配对: %s", local.Project)
	}
	if err != nil {
		return "", fmt.Errorf("查找配对会话: %w", err)
	}
	switch {
	case local.Client == "codex" && local.SessionID == codex:
		return dsh, nil
	case local.Client == "dsh" && local.SessionID == dsh:
		return codex, nil
	default:
		return "", errors.New("当前会话与项目配对不符")
	}
}

// Pending 返回当前目标会话尚未回执的消息，顺序与最初入队时一致。
func (s *Store) Pending(ctx context.Context, to Conversation) ([]Delivery, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, fmt.Errorf("开启收件查询: %w", err)
	}
	partner, err := pairedSession(ctx, tx, to)
	if err != nil {
		return nil, rollback(tx, err)
	}
	rows, err := tx.QueryContext(ctx, `SELECT id, target_session, source_message, role, text FROM messages
		WHERE project = ? AND source <> ? AND source_session = ? AND target_session = ?
		AND received_at IS NULL ORDER BY id`, to.Project, to.Client, partner, to.SessionID)
	if err != nil {
		return nil, rollback(tx, fmt.Errorf("读取待接收消息: %w", err))
	}
	deliveries, err := scanDeliveries(rows)
	if err != nil {
		return nil, rollback(tx, err)
	}
	if err := tx.Commit(); err != nil {
		return nil, fmt.Errorf("结束收件查询: %w", err)
	}
	return deliveries, nil
}

func scanDeliveries(rows *sql.Rows) ([]Delivery, error) {
	deliveries := make([]Delivery, 0)
	for rows.Next() {
		var delivery Delivery
		err := rows.Scan(&delivery.ID, &delivery.TargetSession, &delivery.Message.ID, &delivery.Message.Role, &delivery.Message.Text)
		if err != nil {
			return nil, errors.Join(fmt.Errorf("读取消息字段: %w", err), rows.Close())
		}
		deliveries = append(deliveries, delivery)
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return nil, fmt.Errorf("结束消息读取: %w", err)
	}
	return deliveries, nil
}

// Acknowledge 只确认当前配对的目标会话已接收的消息，重复确认保留首次回执时间。
func (s *Store) Acknowledge(ctx context.Context, to Conversation, id int64) error {
	return s.AcknowledgeBatch(ctx, to, []int64{id})
}

// AcknowledgeBatch 在同一事务内确认已经完整写入目标端的一批消息。
func (s *Store) AcknowledgeBatch(ctx context.Context, to Conversation, ids []int64) error {
	if len(ids) == 0 {
		return errors.New("至少需要一个投递 ID")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("开启回执事务: %w", err)
	}
	partner, err := pairedSession(ctx, tx, to)
	if err != nil {
		return rollback(tx, err)
	}
	for _, id := range ids {
		if err := acknowledgeDelivery(ctx, tx, to, receipt{partner, id}); err != nil {
			return rollback(tx, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("提交消息回执: %w", err)
	}
	return nil
}

type receipt struct {
	sourceSession string
	id            int64
}

func acknowledgeDelivery(ctx context.Context, tx *sql.Tx, to Conversation, item receipt) error {
	result, err := tx.ExecContext(ctx, `UPDATE messages SET received_at = COALESCE(received_at, CURRENT_TIMESTAMP)
		WHERE id = ? AND project = ? AND source <> ? AND source_session = ? AND target_session = ?`,
		item.id, to.Project, to.Client, item.sourceSession, to.SessionID)
	if err != nil {
		return fmt.Errorf("记录消息回执: %w", err)
	}
	count, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("确认回执结果: %w", err)
	}
	if count != 1 {
		return fmt.Errorf("当前配对中找不到投递 %d", item.id)
	}
	return nil
}
