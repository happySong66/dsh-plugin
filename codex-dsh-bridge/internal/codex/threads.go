package codex

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
)

type threadList struct {
	Data []struct {
		ID  string `json:"id"`
		CWD string `json:"cwd"`
	} `json:"data"`
	NextCursor string `json:"nextCursor"`
}

// LatestProjectChat 找出目录完全匹配的最近一个 Codex 本地聊天。
func LatestProjectChat(ctx context.Context, project string) (id string, err error) {
	client, closeServer, err := openServer(ctx, project)
	if err != nil {
		return "", err
	}
	defer func() {
		err = errors.Join(err, closeServer())
	}()
	query := params{SortDirection: "desc", SortKey: "updated_at", Limit: 100}
	seen := make(map[string]bool)
	for {
		result, err := client.call("thread/list", query)
		if err != nil {
			return "", err
		}
		var page threadList
		if err := json.Unmarshal(result, &page); err != nil {
			return "", fmt.Errorf("读取 Codex 聊天列表: %w", err)
		}
		if id := page.find(project); id != "" {
			return id, nil
		}
		if page.NextCursor == "" {
			return "", errors.New("该项目还没有 Codex 聊天，请先在 Codex 打开这个项目并发一条消息")
		}
		if seen[page.NextCursor] {
			return "", errors.New("Codex 聊天列表返回重复的游标")
		}
		seen[page.NextCursor] = true
		query.Cursor = page.NextCursor
	}
}

func (page threadList) find(project string) string {
	for _, thread := range page.Data {
		cwd, err := ledger.ProjectPath(thread.CWD)
		if err == nil && cwd == project {
			return thread.ID
		}
	}
	return ""
}
