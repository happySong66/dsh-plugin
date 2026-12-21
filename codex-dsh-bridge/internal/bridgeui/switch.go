package bridgeui

import (
	"context"
	"errors"
	"fmt"
	"os/exec"
	"runtime"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/codex"
	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
)

// SwitchToDSH 把选中的 Codex 会话转到配对的 DSH 对话，返回本次转送的条数。
func (s *Service) SwitchToDSH(project, session, title string) (SwitchResult, error) {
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

	if err := rebindSession(ctx, store, project, session); err != nil {
		return result, err
	}
	history, err := codex.ReadChatHistory(ctx, ledger.Conversation{
		Project: project, SessionID: session, Client: "codex",
	})
	if err != nil {
		return result, fmt.Errorf("读取会话历史: %w", err)
	}
	if len(history.Messages) == 0 {
		return result, errors.New("这个会话还没有可交接的文字")
	}
	pair, err := store.Lookup(ctx, project)
	if err != nil {
		return result, err
	}
	count, err := store.Stage(ctx, ledger.Conversation{Project: project, SessionID: session, Client: "codex"}, history.Messages)
	if err != nil {
		return result, err
	}
	if err := store.NavigateDSHWithTitle(ctx, pair, history.Title); err != nil {
		return result, err
	}
	if err := openDSH(ctx); err != nil {
		return result, err
	}
	result.OK = true
	result.Queued = count
	return result, nil
}

// rebindSession 把项目当前 Codex 会话改为选中的会话，并切到该会话专属的 DSH 会话。
// 这样不同 Codex 聊天不会被塞进同一个 DSH 会话；同一会话再次切换仍回到原 DSH 会话。
func rebindSession(ctx context.Context, store *ledger.Store, project, session string) error {
	want := ledger.Pair{Project: project, Codex: session, DSH: ledger.DerivedDSHSession(project, session)}
	pair, err := store.Lookup(ctx, project)
	if errors.Is(err, ledger.ErrNoPair) {
		// 首次切换也立即建立配对，SwitchToDSH 随后会按它登记导航。
		return store.Bind(ctx, want)
	}
	if err != nil {
		return err
	}
	if pair == want {
		return nil
	}
	return store.Bind(ctx, want)
}

// openDSH 用系统默认方式打开 DSH 的切换链接。
func openDSH(ctx context.Context) error {
	var command *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		command = exec.CommandContext(ctx, "rundll32.exe", "url.dll,FileProtocolHandler", "dsh://open")
	case "darwin":
		command = exec.CommandContext(ctx, "open", "dsh://open")
	default:
		return errors.New("当前平台不支持打开 DSH")
	}
	if err := command.Run(); err != nil {
		return fmt.Errorf("打开 DSH: %w", err)
	}
	return nil
}
