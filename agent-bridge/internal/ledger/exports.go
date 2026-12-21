package ledger

import (
	"context"
	"errors"
	"fmt"
)

// ExportRequest 是等待 DSH Host 插件执行的一次历史读取请求。
type ExportRequest struct {
	ID int64 `json:"id"`
	Conversation
}

// RequestDSHExport 为这个项目当前配对的 DSH 会话排队一次读取。
func (s *Store) RequestDSHExport(ctx context.Context, project string) error {
	_, err := s.Lookup(ctx, project)
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO dsh_exports (project, codex, dsh)
		SELECT project, codex, dsh FROM pairs WHERE project = ?
		ON CONFLICT(project, codex, dsh) DO NOTHING`, project)
	if err != nil {
		return fmt.Errorf("登记 DSH 导出请求: %w", err)
	}
	return nil
}

// DSHExports 返回仍匹配项目当前配对的导出请求。
func (s *Store) DSHExports(ctx context.Context) ([]ExportRequest, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT e.id, e.project, e.dsh FROM dsh_exports e
		JOIN pairs p ON e.project = p.project AND e.codex = p.codex AND e.dsh = p.dsh ORDER BY e.id`)
	if err != nil {
		return nil, fmt.Errorf("读取 DSH 导出请求: %w", err)
	}
	requests := make([]ExportRequest, 0)
	for rows.Next() {
		item := ExportRequest{Conversation: Conversation{Client: "dsh"}}
		if err := rows.Scan(&item.ID, &item.Project, &item.SessionID); err != nil {
			return nil, errors.Join(fmt.Errorf("读取 DSH 导出目标: %w", err), rows.Close())
		}
		requests = append(requests, item)
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return nil, fmt.Errorf("结束 DSH 导出查询: %w", err)
	}
	return requests, nil
}

// FinishDSHExport 在插件已把历史送入账本后移除请求。
func (s *Store) FinishDSHExport(ctx context.Context, id int64) error {
	if id < 1 {
		return errors.New("需要正确的导出请求 ID")
	}
	if _, err := s.db.ExecContext(ctx, "DELETE FROM dsh_exports WHERE id = ?", id); err != nil {
		return fmt.Errorf("完成 DSH 导出请求: %w", err)
	}
	return nil
}
