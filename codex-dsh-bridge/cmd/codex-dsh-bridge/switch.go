package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"runtime"
	"time"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/codex"
	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/workbuddy"
)

func executeSwitch(ctx context.Context, store *ledger.Store, cmd command) error {
	switch cmd.action {
	case "active-chat":
		active, err := codex.LatestChat(ctx)
		if err != nil {
			return err
		}
		return json.NewEncoder(os.Stdout).Encode(active)
	case "list-chats":
		chats, err := codex.RecentChats(ctx, 20)
		if err != nil {
			return err
		}
		return json.NewEncoder(os.Stdout).Encode(chats)
	case "switch-active":
		chat, err := selectChat(ctx, cmd.index)
		if err != nil {
			return err
		}
		conversation := ledger.Conversation{Project: chat.Project, SessionID: chat.ID, Client: ledger.ClientCodex}
		return switchDSHCodex(ctx, store, conversation)
	case "switch-dsh":
		if cmd.client == ledger.ClientWorkbuddy {
			source := ledger.Conversation{Project: cmd.project, SessionID: cmd.session, Client: ledger.ClientWorkbuddy}
			count, _, err := switchWorkbuddyToDSH(ctx, store, source, cmd.title, false)
			if err != nil {
				return err
			}
			return encodeQueued(count)
		}
		if cmd.client != "" && cmd.client != ledger.ClientCodex {
			return fmt.Errorf("不支持从 %q 切到 DSH", cmd.client)
		}
		conversation := ledger.Conversation{Project: cmd.project, SessionID: cmd.session, Client: ledger.ClientCodex}
		return switchDSHCodex(ctx, store, conversation)
	case "switch-workbuddy":
		return switchWorkbuddyCommand(ctx, store, cmd)
	case "switch-codex":
		if cmd.client != "" && cmd.client != ledger.ClientWorkbuddy {
			return fmt.Errorf("不支持从 %q 切到 Codex", cmd.client)
		}
		if cmd.session == "" {
			return errors.New("需要 WorkBuddy 会话 ID")
		}
		source := ledger.Conversation{Project: cmd.project, SessionID: cmd.session, Client: ledger.ClientWorkbuddy}
		count, _, err := switchWorkbuddyToCodex(ctx, store, source, cmd.title, false)
		if err != nil {
			return err
		}
		return encodeQueued(count)
	case "open-codex":
		return openCodex(ctx, store, cmd)
	case "match-codex":
		return matchCodex(ctx, store, cmd)
	case "match-workbuddy":
		return matchWorkbuddy(ctx, store, cmd)
	case "dsh-target":
		target, err := store.LatestNavigation(ctx)
		if err != nil {
			return err
		}
		return json.NewEncoder(os.Stdout).Encode(target)
	case "finish-navigation":
		return store.FinishNavigation(ctx, cmd.token)
	case "ack-dsh-title":
		return store.AcknowledgeDSHTitle(ctx, cmd.token)
	default:
		return fmt.Errorf("未知命令 %q", cmd.action)
	}
}

func switchWorkbuddyCommand(ctx context.Context, store *ledger.Store, cmd command) error {
	source := ledger.Conversation{Project: cmd.project, SessionID: cmd.session, Client: cmd.client}
	var count int64
	var err error
	switch cmd.client {
	case ledger.ClientCodex, "":
		if cmd.client == "" {
			source.Client = ledger.ClientCodex
		}
		count, _, err = switchCodexToWorkbuddy(ctx, store, source, cmd.title)
	case ledger.ClientDSH:
		count, _, err = switchDSHToWorkbuddy(ctx, store, source, cmd.title)
	default:
		return fmt.Errorf("不支持从 %q 切到 WorkBuddy", cmd.client)
	}
	if err != nil {
		return err
	}
	return encodeQueued(count)
}

// selectChat 按菜单序号选择会话；index<=0 时取最近更新的会话。
func selectChat(ctx context.Context, index int) (codex.Chat, error) {
	if index <= 0 {
		active, err := codex.LatestChat(ctx)
		if err != nil {
			return codex.Chat{}, err
		}
		return codex.Chat{ID: active.SessionID, Project: active.Project}, nil
	}
	chats, err := codex.RecentChats(ctx, 20)
	if err != nil {
		return codex.Chat{}, err
	}
	if index > len(chats) {
		return codex.Chat{}, fmt.Errorf("序号 %d 超出范围（共 %d 个会话）", index, len(chats))
	}
	return chats[index-1], nil
}

// switchDSHCodex 处理 Codex → DSH：读取 Codex 历史，登记 DSH 导航并打开 DSH。
func switchDSHCodex(ctx context.Context, store *ledger.Store, source ledger.Conversation) error {
	if source.SessionID == "" {
		thread, err := projectCodexThread(ctx, store, source.Project)
		if err != nil {
			return err
		}
		source.SessionID = thread
	}
	count, err := navigateDSH(ctx, store, source)
	if err != nil {
		return err
	}
	return encodeQueued(count)
}

// bindDerivedPair 把项目绑定到当前 Codex 会话及其专属的派生 DSH / WorkBuddy 会话。
func bindDerivedPair(ctx context.Context, store *ledger.Store, project, codexSession string) error {
	return store.Bind(ctx, ledger.Pair{
		Project:   project,
		Codex:     codexSession,
		DSH:       ledger.DerivedDSHSession(project, codexSession),
		Workbuddy: ledger.DerivedWorkBuddySession(project, codexSession),
	})
}

func projectCodexThread(ctx context.Context, store *ledger.Store, project string) (string, error) {
	pair, err := store.Lookup(ctx, project)
	if errors.Is(err, ledger.ErrNoPair) {
		return codex.LatestProjectChat(ctx, project)
	}
	if err != nil {
		return "", err
	}
	return pair.Codex, nil
}

func navigateDSH(ctx context.Context, store *ledger.Store, source ledger.Conversation) (int64, error) {
	if source.SessionID == "" {
		return 0, errors.New("无法从当前 Codex 聊天识别会话")
	}
	history, err := codex.ReadChatHistory(ctx, source)
	if err != nil {
		return 0, err
	}
	if len(history.Messages) == 0 {
		return 0, errors.New("当前 Codex 聊天还没有可交接的文字")
	}
	pair, err := store.Lookup(ctx, source.Project)
	if errors.Is(err, ledger.ErrNoPair) {
		pair, err = store.EnsureCodexPair(ctx, source)
	}
	if err != nil {
		return 0, err
	}
	if pair.Codex != source.SessionID {
		// 只有换到另一个 Codex 会话才改绑到该会话的派生 DSH / WorkBuddy 会话。
		// 同一个 Codex 会话保留已有配对，避免把旧 DSH 会话的待收消息和「切回 Codex」入口丢掉。
		if err := bindDerivedPair(ctx, store, source.Project, source.SessionID); err != nil {
			return 0, err
		}
		pair, err = store.Lookup(ctx, source.Project)
		if err != nil {
			return 0, err
		}
	}
	count, err := store.Stage(ctx, source, history.Messages)
	if err != nil {
		return 0, err
	}
	if err := store.NavigateDSHWithTitle(ctx, pair, history.Title); err != nil {
		return 0, err
	}
	if err := openDesktop(ctx, "dsh://open"); err != nil {
		return 0, err
	}
	return count, nil
}

// ensureWorkbuddyBinding 在项目还没有 WorkBuddy 会话时按源会话登记一个派生 ID；
// 如果已绑定的 WorkBuddy 会话被用户删除，则换绑到一个新的会话 ID。
func ensureWorkbuddyBinding(ctx context.Context, store *ledger.Store, project, sourceClient, sourceSession string) (ledger.Pair, error) {
	pair, err := store.Lookup(ctx, project)
	if err != nil {
		return pair, err
	}
	if pair.Workbuddy == "" {
		canonical := pair.Codex
		if canonical == "" {
			canonical = pair.DSH
		}
		if canonical == "" {
			canonical = sourceSession
		}
		_, pair, err = store.BindWorkbuddyIfEmpty(ctx, project, ledger.DerivedWorkBuddySession(project, canonical))
		if err != nil {
			return pair, err
		}
		if pair.Workbuddy == "" {
			return pair, errors.New("无法为项目登记 WorkBuddy 会话")
		}
	}
	wb, err := workbuddy.Open()
	if err != nil {
		return pair, err
	}
	return wb.HealDeletedBinding(ctx, store, project)
}

// flushWorkbuddy 把账本里发给 WorkBuddy 的待收消息写成原生 message 行并回执。
func flushWorkbuddy(ctx context.Context, store *ledger.Store, project, title string) (int64, ledger.Pair, error) {
	pair, err := store.Lookup(ctx, project)
	if err != nil {
		return 0, pair, err
	}
	if pair.Workbuddy == "" {
		return 0, pair, errors.New("项目还没有绑定 WorkBuddy 会话")
	}
	target := ledger.Conversation{Project: project, Client: ledger.ClientWorkbuddy, SessionID: pair.Workbuddy}
	deliveries, err := store.Pending(ctx, target)
	if err != nil {
		return 0, pair, err
	}
	if len(deliveries) == 0 {
		return 0, pair, nil
	}
	wb, err := workbuddy.Open()
	if err != nil {
		return 0, pair, err
	}
	messages := make([]ledger.Message, 0, len(deliveries))
	ids := make([]int64, 0, len(deliveries))
	for _, delivery := range deliveries {
		messages = append(messages, delivery.Message)
		ids = append(ids, delivery.ID)
	}
	added, err := wb.WriteHistory(project, pair.Workbuddy, title, messages, time.Now())
	if err != nil {
		return 0, pair, err
	}
	if err := store.AcknowledgeBatch(ctx, target, ids); err != nil {
		return 0, pair, err
	}
	if added < len(deliveries) {
		// 少数消息可能已在之前的尝试中写入文件但尚未回执，仍按已处理批次计数。
		return int64(len(deliveries)), pair, nil
	}
	return int64(added), pair, nil
}

func openWorkbuddy(ctx context.Context, sessionID string) error {
	return openDesktop(ctx, "workbuddy://chat/"+url.PathEscape(sessionID))
}

// switchCodexToWorkbuddy 读取 Codex 历史并直接写入 WorkBuddy 原生会话。
func switchCodexToWorkbuddy(ctx context.Context, store *ledger.Store, source ledger.Conversation, title string) (int64, string, error) {
	if source.SessionID == "" {
		thread, err := projectCodexThread(ctx, store, source.Project)
		if err != nil {
			return 0, "", err
		}
		source.SessionID = thread
	}
	if source.SessionID == "" {
		return 0, "", errors.New("无法从当前 Codex 聊天识别会话")
	}
	history, err := codex.ReadChatHistory(ctx, source)
	if err != nil {
		return 0, "", err
	}
	if len(history.Messages) == 0 {
		return 0, "", errors.New("当前 Codex 聊天还没有可交接的文字")
	}
	pair, err := store.Lookup(ctx, source.Project)
	if errors.Is(err, ledger.ErrNoPair) {
		pair, err = store.EnsureCodexPair(ctx, source)
		if err == nil && pair.Workbuddy == "" {
			_, pair, err = store.BindWorkbuddyIfEmpty(ctx, source.Project, ledger.DerivedWorkBuddySession(source.Project, source.SessionID))
		}
	}
	if err != nil {
		return 0, "", err
	}
	if pair.Codex != source.SessionID {
		if err := bindDerivedPair(ctx, store, source.Project, source.SessionID); err != nil {
			return 0, "", err
		}
		pair, err = store.Lookup(ctx, source.Project)
		if err != nil {
			return 0, "", err
		}
	}
	if pair.Workbuddy == "" {
		_, pair, err = store.BindWorkbuddyIfEmpty(ctx, source.Project, ledger.DerivedWorkBuddySession(source.Project, source.SessionID))
		if err != nil {
			return 0, "", err
		}
	}
	wb, err := workbuddy.Open()
	if err != nil {
		return 0, pair.Workbuddy, err
	}
	pair, err = wb.HealDeletedBinding(ctx, store, source.Project)
	if err != nil {
		return 0, pair.Workbuddy, err
	}
	if _, err := store.StageTo(ctx, source, ledger.Conversation{Project: source.Project, Client: ledger.ClientWorkbuddy}, history.Messages); err != nil {
		return 0, pair.Workbuddy, err
	}
	if title == "" {
		title = history.Title
	}
	count, pair, err := flushWorkbuddy(ctx, store, source.Project, title)
	if err != nil {
		return count, pair.Workbuddy, err
	}
	if err := openWorkbuddy(ctx, pair.Workbuddy); err != nil {
		return count, pair.Workbuddy, err
	}
	return count, pair.Workbuddy, nil
}

// switchDSHToWorkbuddy 把 DSH 插件已入账的历史写入 WorkBuddy 并打开会话。
func switchDSHToWorkbuddy(ctx context.Context, store *ledger.Store, source ledger.Conversation, title string) (int64, string, error) {
	pair, err := store.Lookup(ctx, source.Project)
	if err != nil {
		return 0, "", err
	}
	if pair.DSH != source.SessionID {
		return 0, "", errors.New("当前 DSH 会话与项目配对不符")
	}
	pair, err = ensureWorkbuddyBinding(ctx, store, source.Project, ledger.ClientDSH, source.SessionID)
	if err != nil {
		return 0, "", err
	}
	count, pair, err := flushWorkbuddy(ctx, store, source.Project, title)
	if err != nil {
		return count, pair.Workbuddy, err
	}
	wb, openErr := workbuddy.Open()
	if openErr != nil {
		return count, pair.Workbuddy, openErr
	}
	if count == 0 && !wb.SessionExists(pair.Workbuddy) {
		return 0, pair.Workbuddy, errors.New("当前 DSH 会话还没有可交接的文字")
	}
	if err := openWorkbuddy(ctx, pair.Workbuddy); err != nil {
		return count, pair.Workbuddy, err
	}
	return count, pair.Workbuddy, nil
}

// ensureWorkbuddySource 校验/登记 WorkBuddy 源会话的项目绑定。
func ensureWorkbuddySource(ctx context.Context, store *ledger.Store, source ledger.Conversation, rebind bool, needCodex bool) (ledger.Pair, error) {
	pair, err := store.Lookup(ctx, source.Project)
	if errors.Is(err, ledger.ErrNoPair) {
		codexID := ""
		if thread, codexErr := codex.LatestProjectChat(ctx, source.Project); codexErr == nil {
			codexID = thread
		}
		if codexID == "" && needCodex {
			return ledger.Pair{}, errors.New("该项目还没有 Codex 聊天，请先在 Codex 打开这个项目")
		}
		seed := codexID
		if seed == "" {
			seed = source.SessionID
		}
		pair = ledger.Pair{
			Project:   source.Project,
			Codex:     codexID,
			DSH:       ledger.DerivedDSHSession(source.Project, seed),
			Workbuddy: source.SessionID,
		}
		if err := store.Bind(ctx, pair); err != nil {
			return ledger.Pair{}, err
		}
		return pair, nil
	}
	if err != nil {
		return pair, err
	}
	if pair.Workbuddy == "" {
		// 已有配对但还没绑定 WorkBuddy：认定为当前会话。
		pair.Workbuddy = source.SessionID
		if err := store.Bind(ctx, pair); err != nil {
			return pair, err
		}
		return pair, nil
	}
	if pair.Workbuddy != source.SessionID {
		if !rebind {
			return pair, errors.New("当前项目已绑定另一个 WorkBuddy 会话，请从桌面应用切换")
		}
		pair.Workbuddy = source.SessionID
		if pair.Codex == "" {
			pair.DSH = ledger.DerivedDSHSession(source.Project, source.SessionID)
		}
		if err := store.Bind(ctx, pair); err != nil {
			return pair, err
		}
	}
	if needCodex && pair.Codex == "" {
		thread, err := codex.LatestProjectChat(ctx, source.Project)
		if err != nil {
			return pair, errors.New("该项目还没有 Codex 聊天，请先在 Codex 打开这个项目")
		}
		pair.Codex = thread
		if pair.DSH == "" {
			pair.DSH = ledger.DerivedDSHSession(source.Project, thread)
		}
		if err := store.Bind(ctx, pair); err != nil {
			return pair, err
		}
	}
	return pair, nil
}

// switchWorkbuddyToDSH 读取 WorkBuddy 会话历史并交给 DSH。
func switchWorkbuddyToDSH(ctx context.Context, store *ledger.Store, source ledger.Conversation, title string, rebind bool) (int64, string, error) {
	if source.SessionID == "" {
		return 0, "", errors.New("需要 WorkBuddy 会话 ID")
	}
	wb, err := workbuddy.Open()
	if err != nil {
		return 0, "", err
	}
	history, err := wb.ReadHistory(source.Project, source.SessionID)
	if err != nil {
		return 0, "", err
	}
	pair, err := ensureWorkbuddySource(ctx, store, source, rebind, false)
	if err != nil {
		return 0, "", err
	}
	if pair.DSH == "" {
		return 0, "", errors.New("项目还没有 DSH 会话")
	}
	var count int64
	if len(history.Messages) > 0 {
		count, err = store.StageTo(ctx, source, ledger.Conversation{Project: source.Project, Client: ledger.ClientDSH}, history.Messages)
		if err != nil {
			return 0, "", err
		}
	}
	if title == "" {
		title = history.Title
	}
	if err := store.NavigateDSHWithTitle(ctx, pair, title); err != nil {
		return count, pair.DSH, err
	}
	if err := openDesktop(ctx, "dsh://open"); err != nil {
		return count, pair.DSH, err
	}
	return count, pair.DSH, nil
}

// switchWorkbuddyToCodex 读取 WorkBuddy 会话历史并交给 Codex。
func switchWorkbuddyToCodex(ctx context.Context, store *ledger.Store, source ledger.Conversation, title string, rebind bool) (int64, string, error) {
	if source.SessionID == "" {
		return 0, "", errors.New("需要 WorkBuddy 会话 ID")
	}
	wb, err := workbuddy.Open()
	if err != nil {
		return 0, "", err
	}
	history, err := wb.ReadHistory(source.Project, source.SessionID)
	if err != nil {
		return 0, "", err
	}
	pair, err := ensureWorkbuddySource(ctx, store, source, rebind, true)
	if err != nil {
		return 0, "", err
	}
	var count int64
	if len(history.Messages) > 0 {
		count, err = store.StageTo(ctx, source, ledger.Conversation{Project: source.Project, Client: ledger.ClientCodex}, history.Messages)
		if err != nil {
			return 0, "", err
		}
	}
	_ = title
	if err := openDesktop(ctx, "codex://threads/"+url.PathEscape(pair.Codex)); err != nil {
		return count, pair.Codex, err
	}
	return count, pair.Codex, nil
}

func listWorkbuddyChats() error {
	wb, err := workbuddy.Open()
	if err != nil {
		return err
	}
	sessions, err := wb.ListSessions(50)
	if err != nil {
		return err
	}
	return json.NewEncoder(os.Stdout).Encode(sessions)
}

// matchWorkbuddy 确保 DSH 会话已配对，并在需要时为项目登记 WorkBuddy 目标。
func matchWorkbuddy(ctx context.Context, store *ledger.Store, cmd command) error {
	if cmd.client != "" && cmd.client != ledger.ClientDSH {
		return fmt.Errorf("不支持为 %q 准备 WorkBuddy 交接", cmd.client)
	}
	if cmd.session == "" {
		return errors.New("需要 DSH 会话 ID")
	}
	pair, err := store.Lookup(ctx, cmd.project)
	if errors.Is(err, ledger.ErrNoPair) {
		codexID := ""
		if thread, codexErr := codex.LatestProjectChat(ctx, cmd.project); codexErr == nil {
			codexID = thread
		}
		seed := codexID
		if seed == "" {
			seed = cmd.session
		}
		pair = ledger.Pair{
			Project:   cmd.project,
			Codex:     codexID,
			DSH:       cmd.session,
			Workbuddy: ledger.DerivedWorkBuddySession(cmd.project, seed),
		}
		if err := store.Bind(ctx, pair); err != nil {
			return err
		}
	} else if err != nil {
		return err
	} else {
		if pair.DSH != cmd.session {
			return errors.New("当前 DSH 会话与项目配对不符")
		}
		if pair.Workbuddy == "" {
			seed := pair.Codex
			if seed == "" {
				seed = cmd.session
			}
			_, pair, err = store.BindWorkbuddyIfEmpty(ctx, cmd.project, ledger.DerivedWorkBuddySession(cmd.project, seed))
			if err != nil {
				return err
			}
		}
	}
	if wb, openErr := workbuddy.Open(); openErr == nil {
		pair, err = wb.HealDeletedBinding(ctx, store, cmd.project)
		if err != nil {
			return err
		}
	}
	return json.NewEncoder(os.Stdout).Encode(pair)
}

func openCodex(ctx context.Context, store *ledger.Store, cmd command) error {
	pair, err := store.Lookup(ctx, cmd.project)
	if err != nil {
		return err
	}
	if cmd.session != pair.DSH {
		return errors.New("当前 DSH 会话与项目配对不符")
	}
	return openDesktop(ctx, "codex://threads/"+url.PathEscape(pair.Codex))
}

func matchCodex(ctx context.Context, store *ledger.Store, cmd command) error {
	pair, err := store.Lookup(ctx, cmd.project)
	if errors.Is(err, ledger.ErrNoPair) {
		thread, lookupErr := codex.LatestProjectChat(ctx, cmd.project)
		if lookupErr != nil {
			return lookupErr
		}
		pair, err = store.EnsurePair(ctx, ledger.Pair{Project: cmd.project, Codex: thread, DSH: cmd.session})
	}
	if err != nil {
		return err
	}
	if pair.DSH != cmd.session {
		return errors.New("当前项目已绑定另一个 DSH 会话，请从已绑定的会话切换")
	}
	return nil
}

func openDesktop(ctx context.Context, target string) error {
	var command *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		command = exec.CommandContext(ctx, "open", target)
	case "windows":
		command = exec.CommandContext(ctx, "rundll32.exe", "url.dll,FileProtocolHandler", target)
	default:
		return errors.New("当前平台不支持桌面窗口切换")
	}
	if err := command.Run(); err != nil {
		return fmt.Errorf("打开目标应用: %w", err)
	}
	return nil
}
