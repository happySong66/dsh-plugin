package codex

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"strings"
	"time"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
)

type clientInfo struct {
	Name    string `json:"name"`
	Version string `json:"version"`
}

type params struct {
	ClientInfo    *clientInfo `json:"clientInfo,omitempty"`
	ThreadID      string      `json:"threadId,omitempty"`
	Cursor        string      `json:"cursor,omitempty"`
	SortDirection string      `json:"sortDirection,omitempty"`
	SortKey       string      `json:"sortKey,omitempty"`
	Limit         int         `json:"limit,omitempty"`
}

type request struct {
	ID     int    `json:"id,omitempty"`
	Method string `json:"method"`
	Params params `json:"params"`
}

type response struct {
	ID     int             `json:"id"`
	Result json.RawMessage `json:"result"`
	Error  *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

type server struct {
	write *json.Encoder
	read  *json.Decoder
	id    int
}

// ChatHistory 保存 Codex 聊天的显示名称和有序文字消息。
type ChatHistory struct {
	Title    string
	Messages []ledger.Message
}

// ReadHistory 通过 Codex app-server 读出指定项目下会话的有序文字消息。
func ReadHistory(ctx context.Context, source ledger.Conversation) ([]ledger.Message, error) {
	history, err := ReadChatHistory(ctx, source)
	return history.Messages, err
}

// ReadChatHistory 在同一 app-server 连接上读取并核对聊天元数据和文字消息。
func ReadChatHistory(ctx context.Context, source ledger.Conversation) (history ChatHistory, err error) {
	client, closeServer, err := openServer(ctx, source.Project)
	if err != nil {
		return history, err
	}
	defer func() {
		err = errors.Join(err, closeServer())
	}()
	history.Title, err = client.sourceTitle(source)
	if err != nil {
		return history, err
	}
	history.Messages, err = client.readMessages(source.SessionID)
	return history, err
}

func openServer(ctx context.Context, project string) (*server, func() error, error) {
	executable, err := findCodex(ctx)
	if err != nil {
		return nil, nil, err
	}
	cmd := exec.CommandContext(ctx, executable, "app-server", "--listen", "stdio://")
	hideWindow(cmd)
	cmd.Dir = project
	cmd.WaitDelay = 2 * time.Second
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, nil, fmt.Errorf("准备 Codex 请求管道: %w", err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, nil, errors.Join(fmt.Errorf("准备 Codex 响应管道: %w", err), stdin.Close())
	}
	if err := cmd.Start(); err != nil {
		return nil, nil, errors.Join(fmt.Errorf("启动 Codex app-server: %w", err), stdin.Close(), stdout.Close())
	}
	client := &server{write: json.NewEncoder(stdin), read: json.NewDecoder(stdout)}
	closeServer := func() error { return finishServer(cmd, stdin) }
	if err := client.initialize(); err != nil {
		return nil, nil, errors.Join(err, closeServer())
	}
	return client, closeServer, nil
}

func finishServer(cmd *exec.Cmd, stdin io.Closer) error {
	err := errors.Join(stdin.Close(), cmd.Wait())
	if err != nil {
		return fmt.Errorf("关闭 Codex app-server: %w", err)
	}
	return nil
}

func (s *server) call(method string, input params) (json.RawMessage, error) {
	s.id++
	if err := s.write.Encode(request{ID: s.id, Method: method, Params: input}); err != nil {
		return nil, fmt.Errorf("发送 Codex %s: %w", method, err)
	}
	for {
		var received response
		if err := s.read.Decode(&received); err != nil {
			return nil, fmt.Errorf("读取 Codex %s 响应: %w", method, err)
		}
		if received.ID != s.id {
			continue
		}
		if received.Error != nil {
			return nil, fmt.Errorf("Codex %s 失败 (%d): %s", method, received.Error.Code, received.Error.Message)
		}
		return received.Result, nil
	}
}

func (s *server) initialize() error {
	if _, err := s.call("initialize", params{ClientInfo: &clientInfo{Name: "codex-dsh-bridge", Version: "0.1.0"}}); err != nil {
		return err
	}
	if err := s.write.Encode(request{Method: "initialized"}); err != nil {
		return fmt.Errorf("确认 Codex 初始化: %w", err)
	}
	return nil
}

func (s *server) sourceTitle(source ledger.Conversation) (string, error) {
	result, err := s.call("thread/read", params{ThreadID: source.SessionID})
	if err != nil {
		return "", err
	}
	var metadata struct {
		Thread struct {
			ID      string `json:"id"`
			CWD     string `json:"cwd"`
			Name    string `json:"name"`
			Preview string `json:"preview"`
		} `json:"thread"`
	}
	if err := json.Unmarshal(result, &metadata); err != nil {
		return "", fmt.Errorf("读取 Codex 会话元数据: %w", err)
	}
	project, err := ledger.ProjectPath(metadata.Thread.CWD)
	if err != nil {
		return "", fmt.Errorf("核对 Codex 会话目录: %w", err)
	}
	if project != source.Project || metadata.Thread.ID != source.SessionID {
		return "", errors.New("Codex 会话与项目配对不符")
	}
	if name := strings.TrimSpace(metadata.Thread.Name); name != "" {
		return name, nil
	}
	return strings.TrimSpace(metadata.Thread.Preview), nil
}

type historyItem struct {
	ID      string       `json:"id"`
	Type    string       `json:"type"`
	Text    string       `json:"text"`
	Content []inputBlock `json:"content"`
}

type inputBlock struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

type historyEntry struct {
	Item historyItem `json:"item"`
}

type historyPage struct {
	Data       []historyEntry `json:"data"`
	NextCursor string         `json:"nextCursor"`
}

func (s *server) readMessages(threadID string) ([]ledger.Message, error) {
	messages := make([]ledger.Message, 0)
	query := params{ThreadID: threadID, SortDirection: "asc", Limit: 100}
	seen := make(map[string]bool)
	for {
		result, err := s.call("thread/items/list", query)
		if err != nil {
			return nil, err
		}
		var page historyPage
		if err := json.Unmarshal(result, &page); err != nil {
			return nil, fmt.Errorf("解析 Codex 聊天记录: %w", err)
		}
		messages = appendMessages(messages, page.Data)
		if page.NextCursor == "" {
			return messages, nil
		}
		if seen[page.NextCursor] {
			return nil, errors.New("Codex 历史分页返回了重复游标")
		}
		seen[page.NextCursor] = true
		query.Cursor = page.NextCursor
	}
}

func appendMessages(messages []ledger.Message, entries []historyEntry) []ledger.Message {
	for _, entry := range entries {
		if message := entry.Item.message(); message.Text != "" {
			messages = append(messages, message)
		}
	}
	return messages
}

func (item historyItem) message() ledger.Message {
	switch item.Type {
	case "agentMessage":
		return ledger.Message{ID: item.ID, Role: "assistant", Text: item.Text}
	case "userMessage":
		return ledger.Message{ID: item.ID, Role: "user", Text: textContent(item.Content)}
	default:
		return ledger.Message{}
	}
}

func textContent(content []inputBlock) string {
	var parts []string
	for _, part := range content {
		if part.Type == "text" && part.Text != "" {
			parts = append(parts, part.Text)
		}
	}
	return strings.Join(parts, "\n")
}
