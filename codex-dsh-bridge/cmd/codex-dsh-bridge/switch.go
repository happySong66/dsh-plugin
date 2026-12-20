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

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/codex"
	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
)

func executeSwitch(ctx context.Context, store *ledger.Store, cmd command) error {
	switch cmd.action {
	case "switch-dsh":
		conversation := ledger.Conversation{Project: cmd.project, SessionID: cmd.session, Client: "codex"}
		return switchDSH(ctx, store, conversation)
	case "open-codex":
		return openCodex(ctx, store, cmd)
	case "match-codex":
		return matchCodex(ctx, store, cmd)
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

func switchDSH(ctx context.Context, store *ledger.Store, source ledger.Conversation) error {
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
	return json.NewEncoder(os.Stdout).Encode(struct {
		Queued int64 `json:"queued"`
	}{Queued: count})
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
	pair, err := store.EnsureCodexPair(ctx, source)
	if err != nil {
		return 0, err
	}
	if pair.Codex != source.SessionID {
		return 0, errors.New("当前项目已经绑定另一个 Codex 聊天，请从已绑定的聊天切换")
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
