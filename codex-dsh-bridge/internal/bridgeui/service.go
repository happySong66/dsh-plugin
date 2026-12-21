// Package bridgeui 中的 Service 提供桌面界面调用的业务方法。
package bridgeui

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/codex"
	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
)

// 界面读取会话与读取历史的超时。代码读取不含网络请求，限时可防止卡死界面。
const operationTimeout = 30 * time.Second

// Service 是桌面界面的业务入口，相当于 Java 里的 Service 类。
type Service struct {
	home string
}

// NewService 创建服务。home 是桥接账本目录，由调用方传入。
func NewService(home string) *Service {
	return &Service{home: home}
}

// Tree 返回“项目 → 会话”的树形数据，按最近更新排序。
func (s *Service) Tree() ([]ProjectNode, error) {
	ctx, cancel := context.WithTimeout(context.Background(), operationTimeout)
	defer cancel()

	chats, err := codex.RecentChats(ctx, 100)
	if err != nil {
		return nil, fmt.Errorf("读取 Codex 会话列表: %w", err)
	}
	store, err := ledger.Open(ctx, s.home)
	if err != nil {
		return nil, err
	}
	defer store.Close()

	byProject := make(map[string][]ChatNode)
	for _, chat := range chats {
		paired := s.isPaired(ctx, store, chat.Project, chat.ID)
		node := ChatNode{ID: chat.ID, Title: chat.Title, Project: chat.Project,
			Paired: paired, UpdatedAt: chat.UpdatedAt}
		byProject[chat.Project] = append(byProject[chat.Project], node)
	}

	projects := make([]ProjectNode, 0, len(byProject))
	for path, nodes := range byProject {
		sort.Slice(nodes, func(i, j int) bool { return nodes[i].UpdatedAt > nodes[j].UpdatedAt })
		projects = append(projects, ProjectNode{Path: path, Name: filepath.Base(path), Chats: nodes})
	}
	sort.Slice(projects, func(i, j int) bool {
		return projects[i].Chats[0].UpdatedAt > projects[j].Chats[0].UpdatedAt
	})
	return projects, nil
}

// isPaired 判断会话是否是项目当前绑定的 Codex 会话。查不到配对时返回 false。
func (s *Service) isPaired(ctx context.Context, store *ledger.Store, project, session string) bool {
	pair, err := store.Lookup(ctx, project)
	if err != nil {
		return false
	}
	return pair.Codex == session
}

// Messages 返回指定会话的文字历史。
func (s *Service) Messages(project, session string) ([]MessageNode, error) {
	if strings.TrimSpace(project) == "" || strings.TrimSpace(session) == "" {
		return nil, errors.New("项目和会话不能为空")
	}
	ctx, cancel := context.WithTimeout(context.Background(), operationTimeout)
	defer cancel()

	history, err := codex.ReadChatHistory(ctx, ledger.Conversation{
		Project: project, SessionID: session, Client: "codex",
	})
	if err != nil {
		return nil, fmt.Errorf("读取会话历史: %w", err)
	}
	nodes := make([]MessageNode, 0, len(history.Messages))
	for _, message := range history.Messages {
		nodes = append(nodes, MessageNode{ID: message.ID, Role: message.Role, Text: message.Text})
	}
	return nodes, nil
}

// Search 在会话标题和文字历史里查找关键词，最多返回 50 条。
func (s *Service) Search(keyword string) ([]SearchHit, error) {
	keyword = strings.TrimSpace(keyword)
	if keyword == "" {
		return nil, errors.New("请输入搜索关键词")
	}
	ctx, cancel := context.WithTimeout(context.Background(), operationTimeout)
	defer cancel()

	chats, err := codex.RecentChats(ctx, 100)
	if err != nil {
		return nil, fmt.Errorf("读取 Codex 会话列表: %w", err)
	}
	hits := make([]SearchHit, 0)
	for _, chat := range chats {
		if len(hits) >= 50 {
			break
		}
		hits = append(hits, searchChat(ctx, chat, keyword)...)
	}
	if len(hits) > 50 {
		hits = hits[:50]
	}
	return hits, nil
}

// searchChat 在一个会话里查找关键词，标题命中时不再读文字历史。
func searchChat(ctx context.Context, chat codex.Chat, keyword string) []SearchHit {
	needle := strings.ToLower(keyword)
	if strings.Contains(strings.ToLower(chat.Title), needle) {
		return []SearchHit{{ChatID: chat.ID, Project: chat.Project,
			Title: chat.Title, Role: "title", Text: chat.Title}}
	}
	history, err := codex.ReadChatHistory(ctx, ledger.Conversation{
		Project: chat.Project, SessionID: chat.ID, Client: "codex",
	})
	if err != nil {
		return nil
	}
	hits := make([]SearchHit, 0)
	for _, message := range history.Messages {
		if strings.Contains(strings.ToLower(message.Text), needle) {
			hits = append(hits, SearchHit{ChatID: chat.ID, Project: chat.Project,
				Title: chat.Title, Role: message.Role, Text: excerpt(message.Text, needle, 120)})
		}
	}
	return hits
}

// excerpt 返回关键词附近的文字片段，避免长消息撑破界面。
func excerpt(text, needle string, size int) string {
	runes := []rune(text)
	if len(runes) <= size {
		return text
	}
	lower := strings.ToLower(text)
	bytePosition := strings.Index(lower, needle)
	if bytePosition < 0 {
		return string(runes[:size]) + "…"
	}
	// strings.Index 返回的是字节位置，中文里要换算成 rune 位置才能切片。
	position := utf8.RuneCountInString(lower[:bytePosition])
	start := position - size/3
	if start < 0 {
		start = 0
	}
	end := start + size
	if end > len(runes) {
		end = len(runes)
	}
	prefix, suffix := "", ""
	if start > 0 {
		prefix = "…"
	}
	if end < len(runes) {
		suffix = "…"
	}
	return prefix + string(runes[start:end]) + suffix
}

// BridgeHome 返回账本目录，供界面显示。
func BridgeHome() string {
	if home := os.Getenv("CODEX_DSH_BRIDGE_HOME"); home != "" {
		return home
	}
	userHome, err := os.UserHomeDir()
	if err != nil {
		return ".codex-dsh-bridge"
	}
	return filepath.Join(userHome, ".codex-dsh-bridge")
}
