package ledger

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
)

// Stage 按源端顺序把尚未登记的消息写入同一事务，返回新入队的数量。
// 保留给 Codex 与 DSH 互传的调用方：目标端自动取另一端。
func (s *Store) Stage(ctx context.Context, from Conversation, messages []Message) (int64, error) {
	var target string
	switch from.Client {
	case "codex":
		target = "dsh"
	case "dsh":
		target = "codex"
	default:
		return 0, errors.New("三端交接需要显式指定目标客户端")
	}
	return s.StageTo(ctx, from, Conversation{Project: from.Project, Client: target}, messages)
}

// StageTo 把源端消息写入指定目标客户端的收件队列。目标会话为空时从项目配对解析。
func (s *Store) StageTo(ctx context.Context, from, to Conversation, messages []Message) (int64, error) {
	if err := validateMessages(messages); err != nil {
		return 0, err
	}
	if err := ValidateClient(to.Client); err != nil {
		return 0, err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, fmt.Errorf("开启消息入队事务: %w", err)
	}
	targetSession, err := pairedSession(ctx, tx, from, to)
	if err != nil {
		return 0, rollback(tx, err)
	}
	var queued int64
	for _, message := range messages {
		result, err := tx.ExecContext(ctx, `INSERT INTO messages
			(project, source, source_session, target_client, target_session, source_message, role, text)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(project, source, source_session, target_client, target_session, source_message) DO NOTHING`,
			from.Project, from.Client, from.SessionID, to.Client, targetSession, message.ID, message.Role, message.Text)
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

// 客户端标识，与账本 CHECK 约束保持一致。
const (
	ClientCodex     = "codex"
	ClientDSH       = "dsh"
	ClientWorkbuddy = "workbuddy"
)

// ValidateClient 检查客户端名称是否属于桥接支持的三个客户端。
func ValidateClient(client string) error {
	switch client {
	case ClientCodex, ClientDSH, ClientWorkbuddy:
		return nil
	default:
		return fmt.Errorf("不支持的客户端 %q", client)
	}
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

func readPair(ctx context.Context, tx *sql.Tx, project string) (Pair, error) {
	pair := Pair{Project: project}
	err := tx.QueryRowContext(ctx, "SELECT codex, dsh, workbuddy FROM pairs WHERE project = ?", project).Scan(&pair.Codex, &pair.DSH, &pair.Workbuddy)
	if errors.Is(err, sql.ErrNoRows) {
		return Pair{}, fmt.Errorf("项目还没有配对: %s", project)
	}
	if err != nil {
		return Pair{}, fmt.Errorf("查找配对会话: %w", err)
	}
	return pair, nil
}

func pairSession(pair Pair, client string) string {
	switch client {
	case "codex":
		return pair.Codex
	case "dsh":
		return pair.DSH
	case "workbuddy":
		return pair.Workbuddy
	default:
		return ""
	}
}

func validateMember(pair Pair, conversation Conversation) error {
	if err := ValidateClient(conversation.Client); err != nil {
		return err
	}
	if conversation.SessionID == "" || pairSession(pair, conversation.Client) != conversation.SessionID {
		return errors.New("当前会话与项目配对不符")
	}
	return nil
}

func pairedSession(ctx context.Context, tx *sql.Tx, from, to Conversation) (string, error) {
	pair, err := readPair(ctx, tx, from.Project)
	if err != nil {
		return "", err
	}
	if err := validateMember(pair, from); err != nil {
		return "", err
	}
	if from.Client == to.Client {
		return "", errors.New("源客户端和目标客户端不能相同")
	}
	target := pairSession(pair, to.Client)
	if target == "" {
		return "", fmt.Errorf("项目还没有绑定 %s 会话", to.Client)
	}
	if to.SessionID != "" && to.SessionID != target {
		return "", errors.New("目标会话与项目配对不符")
	}
	return target, nil
}

// Pending 返回当前目标会话尚未回执的消息，顺序与最初入队时一致。
func (s *Store) Pending(ctx context.Context, to Conversation) ([]Delivery, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, fmt.Errorf("开启收件查询: %w", err)
	}
	pair, err := readPair(ctx, tx, to.Project)
	if err != nil {
		return nil, rollback(tx, err)
	}
	if err := validateMember(pair, to); err != nil {
		return nil, rollback(tx, err)
	}
	rows, err := tx.QueryContext(ctx, `SELECT id, target_session, source, source_message, role, text FROM messages
		WHERE project = ? AND target_client = ? AND target_session = ? AND source <> ? AND received_at IS NULL ORDER BY id`,
		to.Project, to.Client, to.SessionID, to.Client)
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
		err := rows.Scan(&delivery.ID, &delivery.TargetSession, &delivery.Source, &delivery.Message.ID, &delivery.Message.Role, &delivery.Message.Text)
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
	if err := ValidateClient(to.Client); err != nil {
		return err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("开启回执事务: %w", err)
	}
	pair, err := readPair(ctx, tx, to.Project)
	if err != nil {
		return rollback(tx, err)
	}
	if err := validateMember(pair, to); err != nil {
		return rollback(tx, err)
	}
	for _, id := range ids {
		if err := acknowledgeDelivery(ctx, tx, to, id); err != nil {
			return rollback(tx, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("提交消息回执: %w", err)
	}
	return nil
}

func acknowledgeDelivery(ctx context.Context, tx *sql.Tx, to Conversation, id int64) error {
	result, err := tx.ExecContext(ctx, `UPDATE messages SET received_at = COALESCE(received_at, CURRENT_TIMESTAMP)
		WHERE id = ? AND project = ? AND target_client = ? AND target_session = ? AND source <> ?`,
		id, to.Project, to.Client, to.SessionID, to.Client)
	if err != nil {
		return fmt.Errorf("记录消息回执: %w", err)
	}
	count, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("确认回执结果: %w", err)
	}
	if count != 1 {
		return fmt.Errorf("当前配对中找不到投递 %d", id)
	}
	return nil
}
