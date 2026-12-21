package codex

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
)

type threadList struct {
	Data []struct {
		ID        string `json:"id"`
		CWD       string `json:"cwd"`
		Name      string `json:"name"`
		UpdatedAt int64  `json:"updatedAt"`
	} `json:"data"`
	NextCursor string `json:"nextCursor"`
}

// Chat 是会话选择菜单里的一项。
type Chat struct {
	ID        string `json:"id"`
	Project   string `json:"project"`
	Title     string `json:"title"`
	UpdatedAt int64  `json:"updatedAt"`
}

// RecentChats 按最近更新顺序列出 Codex 会话，供用户选择要迁移的那一个。
func RecentChats(ctx context.Context, limit int) (chats []Chat, err error) {
	client, closeServer, err := openServer(ctx, ".")
	if err != nil {
		return nil, err
	}
	defer func() {
		err = errors.Join(err, closeServer())
	}()
	query := params{SortDirection: "desc", SortKey: "updated_at", Limit: limit}
	result, err := client.call("thread/list", query)
	if err != nil {
		return nil, err
	}
	var page threadList
	if err := json.Unmarshal(result, &page); err != nil {
		return nil, fmt.Errorf("读取 Codex 聊天列表: %w", err)
	}
	for _, thread := range page.Data {
		project, err := ledger.ProjectPath(thread.CWD)
		if err != nil || thread.ID == "" {
			continue
		}
		title := strings.TrimSpace(thread.Name)
		if title == "" {
			title = thread.ID
		}
		chats = append(chats, Chat{ID: thread.ID, Project: project, Title: title, UpdatedAt: thread.UpdatedAt})
		if len(chats) >= limit {
			break
		}
	}
	return chats, nil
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

// ActiveChat 是最近更新的 Codex 聊天及其所属项目。
type ActiveChat struct {
	SessionID string
	Project   string
}

// LatestChat 找出全局最近更新的 Codex 聊天，供一键按钮在没有项目参数时定位会话。
func LatestChat(ctx context.Context) (chat ActiveChat, err error) {
	client, closeServer, err := openServer(ctx, ".")
	if err != nil {
		return chat, err
	}
	defer func() {
		err = errors.Join(err, closeServer())
	}()
	query := params{SortDirection: "desc", SortKey: "updated_at", Limit: 100}
	seen := make(map[string]bool)
	for {
		result, err := client.call("thread/list", query)
		if err != nil {
			return chat, err
		}
		var page threadList
		if err := json.Unmarshal(result, &page); err != nil {
			return chat, fmt.Errorf("读取 Codex 聊天列表: %w", err)
		}
		for _, thread := range page.Data {
			project, err := ledger.ProjectPath(thread.CWD)
			if err == nil && thread.ID != "" {
				return ActiveChat{SessionID: thread.ID, Project: project}, nil
			}
		}
		if page.NextCursor == "" {
			return chat, errors.New("找不到可交接的 Codex 聊天，请先在 Codex 打开一个项目")
		}
		if seen[page.NextCursor] {
			return chat, errors.New("Codex 聊天列表返回重复的游标")
		}
		seen[page.NextCursor] = true
		query.Cursor = page.NextCursor
	}
}
