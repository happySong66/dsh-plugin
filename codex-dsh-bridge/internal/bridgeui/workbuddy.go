package bridgeui

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os/exec"
	"runtime"
	"sort"
	"strings"
	"time"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/codex"
	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/workbuddy"
)

// WorkbuddyTree 返回 WorkBuddy 本机会话按项目分组的树形数据。
func (s *Service) WorkbuddyTree() ([]ProjectNode, error) {
	ctx, cancel := context.WithTimeout(context.Background(), operationTimeout)
	defer cancel()
	wb, err := workbuddy.Open()
	if err != nil {
		return nil, err
	}
	sessions, err := wb.ListSessions(100)
	if err != nil {
		return nil, fmt.Errorf("读取 WorkBuddy 会话列表: %w", err)
	}
	store, err := ledger.Open(ctx, s.home)
	if err != nil {
		return nil, err
	}
	defer store.Close()

	byProject := make(map[string][]ChatNode)
	for _, session := range sessions {
		paired := false
		if pair, err := store.Lookup(ctx, session.Project); err == nil && pair.Workbuddy == session.ID {
			paired = true
		}
		node := ChatNode{ID: session.ID, Title: session.Title, Project: session.Project, Paired: paired, UpdatedAt: session.UpdatedAt}
		byProject[session.Project] = append(byProject[session.Project], node)
	}
	projects := make([]ProjectNode, 0, len(byProject))
	for path, nodes := range byProject {
		sort.Slice(nodes, func(i, j int) bool { return nodes[i].UpdatedAt > nodes[j].UpdatedAt })
		projects = append(projects, ProjectNode{Path: path, Name: baseName(path), Chats: nodes})
	}
	sort.Slice(projects, func(i, j int) bool {
		return projects[i].Chats[0].UpdatedAt > projects[j].Chats[0].UpdatedAt
	})
	return projects, nil
}

func baseName(path string) string {
	path = strings.TrimRight(path, `/\`)
	if index := strings.LastIndexAny(path, `/\`); index >= 0 {
		return path[index+1:]
	}
	return path
}

// WorkbuddyMessages 返回指定 WorkBuddy 会话的文字历史。
func (s *Service) WorkbuddyMessages(project, session string) ([]MessageNode, error) {
	if strings.TrimSpace(project) == "" || strings.TrimSpace(session) == "" {
		return nil, errors.New("项目和会话不能为空")
	}
	wb, err := workbuddy.Open()
	if err != nil {
		return nil, err
	}
	history, err := wb.ReadDisplayHistory(project, session)
	if err != nil {
		return nil, fmt.Errorf("读取 WorkBuddy 会话历史: %w", err)
	}
	nodes := make([]MessageNode, 0, len(history.Messages))
	for _, message := range history.Messages {
		nodes = append(nodes, MessageNode{ID: message.ID, Role: message.Role, Text: message.Text})
	}
	return nodes, nil
}

// SwitchToWorkbuddy 把选中的 Codex 会话直接写入配对的 WorkBuddy 会话并打开。
func (s *Service) SwitchToWorkbuddy(project, session, title string) (SwitchResult, error) {
	result := SwitchResult{ChatID: session, Title: title}
	if project == "" || session == "" {
		return result, errors.New("请先选择一个会话")
	}
	ctx, cancel := context.WithTimeout(context.Background(), operationTimeout)
	defer cancel()
	store, err := ledger.Open(ctx, s.home)
	if err != nil {
		return result, err
	}
	defer store.Close()

	source := ledger.Conversation{Project: project, SessionID: session, Client: ledger.ClientCodex}
	history, err := codex.ReadChatHistory(ctx, source)
	if err != nil {
		return result, fmt.Errorf("读取会话历史: %w", err)
	}
	if len(history.Messages) == 0 {
		return result, errors.New("这个会话还没有可交接的文字")
	}
	pair, err := store.Lookup(ctx, project)
	if errors.Is(err, ledger.ErrNoPair) {
		pair, err = store.EnsureCodexPair(ctx, source)
		if err == nil && pair.Workbuddy == "" {
			_, pair, err = store.BindWorkbuddyIfEmpty(ctx, project, ledger.DerivedWorkBuddySession(project, session))
		}
	}
	if err != nil {
		return result, err
	}
	if pair.Codex != session {
		pair = ledger.Pair{
			Project:   project,
			Codex:     session,
			DSH:       ledger.DerivedDSHSession(project, session),
			Workbuddy: ledger.DerivedWorkBuddySession(project, session),
		}
		if err := store.Bind(ctx, pair); err != nil {
			return result, err
		}
	}
	if pair.Workbuddy == "" {
		_, pair, err = store.BindWorkbuddyIfEmpty(ctx, project, ledger.DerivedWorkBuddySession(project, session))
		if err != nil {
			return result, err
		}
	}
	wb, err := workbuddy.Open()
	if err != nil {
		return result, err
	}
	pair, err = wb.HealDeletedBinding(ctx, store, project)
	if err != nil {
		return result, err
	}
	if _, err := store.StageTo(ctx, source, ledger.Conversation{Project: project, Client: ledger.ClientWorkbuddy}, history.Messages); err != nil {
		return result, err
	}
	if title == "" {
		title = history.Title
	}
	count, err := flushWorkbuddyDeliveries(ctx, store, project, title)
	if err != nil {
		return result, err
	}
	if err := openURL(ctx, "workbuddy://chat/"+url.PathEscape(pair.Workbuddy)); err != nil {
		return result, err
	}
	result.OK = true
	result.Queued = count
	result.ChatID = pair.Workbuddy
	return result, nil
}

func flushWorkbuddyDeliveries(ctx context.Context, store *ledger.Store, project, title string) (int64, error) {
	pair, err := store.Lookup(ctx, project)
	if err != nil {
		return 0, err
	}
	if pair.Workbuddy == "" {
		return 0, errors.New("项目还没有绑定 WorkBuddy 会话")
	}
	target := ledger.Conversation{Project: project, Client: ledger.ClientWorkbuddy, SessionID: pair.Workbuddy}
	deliveries, err := store.Pending(ctx, target)
	if err != nil {
		return 0, err
	}
	if len(deliveries) == 0 {
		return 0, nil
	}
	wb, err := workbuddy.Open()
	if err != nil {
		return 0, err
	}
	messages := make([]ledger.Message, 0, len(deliveries))
	ids := make([]int64, 0, len(deliveries))
	for _, delivery := range deliveries {
		messages = append(messages, delivery.Message)
		ids = append(ids, delivery.ID)
	}
	if _, err := wb.WriteHistory(project, pair.Workbuddy, title, messages, time.Now()); err != nil {
		return 0, err
	}
	if err := store.AcknowledgeBatch(ctx, target, ids); err != nil {
		return 0, err
	}
	return int64(len(deliveries)), nil
}

// ensureWorkbuddyPair 为从 WorkBuddy 切出的界面操作校验或改绑项目配对。
func ensureWorkbuddyPair(ctx context.Context, store *ledger.Store, project, session string, needCodex bool) (ledger.Pair, error) {
	pair, err := store.Lookup(ctx, project)
	if errors.Is(err, ledger.ErrNoPair) {
		codexID := ""
		if thread, codexErr := codex.LatestProjectChat(ctx, project); codexErr == nil {
			codexID = thread
		}
		if codexID == "" && needCodex {
			return ledger.Pair{}, errors.New("该项目还没有 Codex 聊天，请先在 Codex 打开这个项目")
		}
		seed := codexID
		if seed == "" {
			seed = session
		}
		pair = ledger.Pair{
			Project:   project,
			Codex:     codexID,
			DSH:       ledger.DerivedDSHSession(project, seed),
			Workbuddy: session,
		}
		if err := store.Bind(ctx, pair); err != nil {
			return ledger.Pair{}, err
		}
		return pair, nil
	}
	if err != nil {
		return pair, err
	}
	if pair.Workbuddy != session {
		if pair.Workbuddy == "" {
			pair.Workbuddy = session
		} else {
			pair.Workbuddy = session
			if pair.Codex == "" {
				pair.DSH = ledger.DerivedDSHSession(project, session)
			}
		}
		if err := store.Bind(ctx, pair); err != nil {
			return pair, err
		}
	}
	if needCodex && pair.Codex == "" {
		thread, err := codex.LatestProjectChat(ctx, project)
		if err != nil {
			return pair, errors.New("该项目还没有 Codex 聊天，请先在 Codex 打开这个项目")
		}
		pair.Codex = thread
		if pair.DSH == "" {
			pair.DSH = ledger.DerivedDSHSession(project, thread)
		}
		if err := store.Bind(ctx, pair); err != nil {
			return pair, err
		}
	}
	return pair, nil
}

// SwitchWorkbuddyToDSH 把选中的 WorkBuddy 会话文字写入配对 DSH 会话并打开 DSH。
func (s *Service) SwitchWorkbuddyToDSH(project, session, title string) (SwitchResult, error) {
	result := SwitchResult{ChatID: session, Title: title}
	if project == "" || session == "" {
		return result, errors.New("请先选择一个会话")
	}
	ctx, cancel := context.WithTimeout(context.Background(), operationTimeout)
	defer cancel()
	store, err := ledger.Open(ctx, s.home)
	if err != nil {
		return result, err
	}
	defer store.Close()
	wb, err := workbuddy.Open()
	if err != nil {
		return result, err
	}
	history, err := wb.ReadHistory(project, session)
	if err != nil {
		return result, fmt.Errorf("读取 WorkBuddy 会话历史: %w", err)
	}
	pair, err := ensureWorkbuddyPair(ctx, store, project, session, false)
	if err != nil {
		return result, err
	}
	source := ledger.Conversation{Project: project, SessionID: session, Client: ledger.ClientWorkbuddy}
	var count int64
	if len(history.Messages) > 0 {
		count, err = store.StageTo(ctx, source, ledger.Conversation{Project: project, Client: ledger.ClientDSH}, history.Messages)
		if err != nil {
			return result, err
		}
	}
	if title == "" {
		title = history.Title
	}
	if err := store.NavigateDSHWithTitle(ctx, pair, title); err != nil {
		return result, err
	}
	if err := openURL(ctx, "dsh://open"); err != nil {
		return result, err
	}
	result.OK = true
	result.Queued = count
	result.ChatID = pair.DSH
	return result, nil
}

// SwitchWorkbuddyToCodex 把选中的 WorkBuddy 会话文字写入配对 Codex 会话并打开 Codex。
func (s *Service) SwitchWorkbuddyToCodex(project, session, title string) (SwitchResult, error) {
	result := SwitchResult{ChatID: session, Title: title}
	if project == "" || session == "" {
		return result, errors.New("请先选择一个会话")
	}
	ctx, cancel := context.WithTimeout(context.Background(), operationTimeout)
	defer cancel()
	store, err := ledger.Open(ctx, s.home)
	if err != nil {
		return result, err
	}
	defer store.Close()
	wb, err := workbuddy.Open()
	if err != nil {
		return result, err
	}
	history, err := wb.ReadHistory(project, session)
	if err != nil {
		return result, fmt.Errorf("读取 WorkBuddy 会话历史: %w", err)
	}
	pair, err := ensureWorkbuddyPair(ctx, store, project, session, true)
	if err != nil {
		return result, err
	}
	source := ledger.Conversation{Project: project, SessionID: session, Client: ledger.ClientWorkbuddy}
	var count int64
	if len(history.Messages) > 0 {
		count, err = store.StageTo(ctx, source, ledger.Conversation{Project: project, Client: ledger.ClientCodex}, history.Messages)
		if err != nil {
			return result, err
		}
	}
	if err := openURL(ctx, "codex://threads/"+url.PathEscape(pair.Codex)); err != nil {
		return result, err
	}
	result.OK = true
	result.Queued = count
	result.ChatID = pair.Codex
	return result, nil
}

func openURL(ctx context.Context, target string) error {
	var command *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		command = exec.CommandContext(ctx, "rundll32.exe", "url.dll,FileProtocolHandler", target)
	case "darwin":
		command = exec.CommandContext(ctx, "open", target)
	default:
		return errors.New("当前平台不支持打开桌面窗口")
	}
	if err := command.Run(); err != nil {
		return fmt.Errorf("打开目标应用: %w", err)
	}
	return nil
}
