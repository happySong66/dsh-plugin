package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/codex"
	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
)

func main() {
	// ctx 给整次操作设置截止时间，作用类似 Java 请求级的超时和取消。
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	err := run(ctx, os.Args[1:])
	cancel()
	if err != nil {
		slog.Error("桥接命令失败", "error", err)
		os.Exit(1)
	}
}

type command struct {
	action     string
	project    string
	codex      string
	dsh        string
	workbuddy  string
	client     string
	session    string
	title      string
	to         string
	deliveryID int64
	index      int
	token      string
}

func parseCommand(args []string) (command, error) {
	if len(args) == 0 {
		return command{}, errors.New("用法: codex-dsh-bridge <switch-active|switch-dsh|switch-workbuddy|switch-codex|pair|status|stage|inbox|pending|ack|list-workbuddy-chats> [参数]")
	}
	cmd := command{action: args[0]}
	flags := flag.NewFlagSet(cmd.action, flag.ContinueOnError)
	flags.StringVar(&cmd.project, "project", ".", "项目工作目录")
	switch cmd.action {
	case "pair":
		flags.StringVar(&cmd.codex, "codex", "", "Codex 会话 ID")
		flags.StringVar(&cmd.dsh, "dsh", "", "DSH 会话 ID")
		flags.StringVar(&cmd.workbuddy, "workbuddy", "", "WorkBuddy 会话 ID（可选）")
	case "status", "send-dsh", "dsh-exports", "dsh-target", "active-chat", "list-chats", "list-workbuddy-chats":
	case "finish-navigation", "ack-dsh-title":
		flags.StringVar(&cmd.token, "token", "", "导航请求标记")
	case "finish-dsh-export":
		flags.Int64Var(&cmd.deliveryID, "id", 0, "导出请求 ID")
	case "send-codex", "open-codex", "match-codex":
		flags.StringVar(&cmd.session, "session", os.Getenv("CODEX_THREAD_ID"), "Codex 会话 ID")
	case "switch-dsh":
		flags.StringVar(&cmd.client, "client", "codex", "源客户端 codex 或 workbuddy")
		flags.StringVar(&cmd.session, "session", os.Getenv("CODEX_THREAD_ID"), "源会话 ID")
	case "switch-workbuddy":
		flags.StringVar(&cmd.client, "client", "codex", "源客户端 codex 或 dsh")
		flags.StringVar(&cmd.session, "session", os.Getenv("CODEX_THREAD_ID"), "源会话 ID")
		flags.StringVar(&cmd.title, "title", "", "目标会话标题（可选）")
	case "switch-codex":
		flags.StringVar(&cmd.client, "client", "workbuddy", "源客户端")
		flags.StringVar(&cmd.session, "session", "", "源会话 ID")
		flags.StringVar(&cmd.title, "title", "", "目标会话标题（可选）")
	case "switch-active":
		flags.IntVar(&cmd.index, "index", 0, "会话菜单序号（1 起，0 表示最近一个）")
	case "inbox":
		flags.StringVar(&cmd.client, "client", "", "收件客户端")
	case "stage":
		flags.StringVar(&cmd.client, "client", "", "源客户端")
		flags.StringVar(&cmd.session, "session", "", "源会话 ID")
		flags.StringVar(&cmd.to, "to", "", "目标客户端（可选，默认另一端的旧行为）")
	case "match-workbuddy":
		flags.StringVar(&cmd.client, "client", "dsh", "源客户端")
		flags.StringVar(&cmd.session, "session", "", "源会话 ID")
	case "pending", "ack":
		flags.StringVar(&cmd.client, "client", "", "客户端 codex、dsh 或 workbuddy")
		flags.StringVar(&cmd.session, "session", "", "当前会话 ID")
		if cmd.action == "ack" {
			flags.Int64Var(&cmd.deliveryID, "id", 0, "投递 ID")
		}
	default:
		return command{}, fmt.Errorf("未知命令 %q", cmd.action)
	}
	if err := flags.Parse(args[1:]); err != nil {
		return command{}, fmt.Errorf("解析命令参数: %w", err)
	}
	if flags.NArg() > 0 {
		return command{}, errors.New("请使用命名参数")
	}
	return cmd, nil
}

func run(ctx context.Context, args []string) (err error) {
	if len(args) == 1 && args[0] == "hook" {
		return runHook(ctx)
	}
	cmd, err := parseCommand(args)
	if errors.Is(err, flag.ErrHelp) {
		return nil
	}
	if err != nil {
		return err
	}
	cmd.project, err = ledger.ProjectPath(cmd.project)
	if err != nil {
		return err
	}
	home, err := bridgeHome()
	if err != nil {
		return err
	}
	store, err := ledger.Open(ctx, home)
	if err != nil {
		return err
	}
	// defer 类似 Java 的 finally，返回时关闭连接并保留关闭失败。
	defer func() {
		err = errors.Join(err, store.Close())
	}()
	return execute(ctx, store, cmd)
}

func bridgeHome() (string, error) {
	if home := os.Getenv("CODEX_DSH_BRIDGE_HOME"); home != "" {
		return home, nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("读取用户目录: %w", err)
	}
	return filepath.Join(home, ".codex-dsh-bridge"), nil
}

func execute(ctx context.Context, store *ledger.Store, cmd command) error {
	encode := json.NewEncoder(os.Stdout)
	conversation := ledger.Conversation{Project: cmd.project, Client: cmd.client, SessionID: cmd.session}
	switch cmd.action {
	case "pair":
		pair := ledger.Pair{Project: cmd.project, Codex: cmd.codex, DSH: cmd.dsh, Workbuddy: cmd.workbuddy}
		if err := store.Bind(ctx, pair); err != nil {
			return err
		}
		return encode.Encode(pair)
	case "status":
		pair, err := store.Lookup(ctx, cmd.project)
		if err != nil {
			return err
		}
		return encode.Encode(pair)
	case "stage":
		return stage(ctx, store, conversation, cmd.to)
	case "list-workbuddy-chats":
		return listWorkbuddyChats()
	case "send-codex":
		conversation.Client = "codex"
		return sendCodex(ctx, store, conversation)
	case "send-dsh":
		return store.RequestDSHExport(ctx, cmd.project)
	case "dsh-exports":
		requests, err := store.DSHExports(ctx)
		if err != nil {
			return err
		}
		return encode.Encode(requests)
	case "finish-dsh-export":
		return store.FinishDSHExport(ctx, cmd.deliveryID)
	case "inbox":
		inbox, err := store.Inbox(ctx, cmd.client)
		if err != nil {
			return err
		}
		return encode.Encode(inbox)
	case "pending":
		deliveries, err := store.Pending(ctx, conversation)
		if err != nil {
			return err
		}
		return encode.Encode(deliveries)
	case "ack":
		return acknowledge(ctx, store, conversation, cmd.deliveryID)
	default:
		return executeSwitch(ctx, store, cmd)
	}
}

func acknowledge(ctx context.Context, store *ledger.Store, target ledger.Conversation, id int64) error {
	if id != 0 {
		return store.Acknowledge(ctx, target, id)
	}
	var ids []int64
	if err := json.NewDecoder(os.Stdin).Decode(&ids); err != nil {
		return fmt.Errorf("从标准输入读取投递 ID 数组: %w", err)
	}
	return store.AcknowledgeBatch(ctx, target, ids)
}

func stage(ctx context.Context, store *ledger.Store, source ledger.Conversation, target string) error {
	var messages []ledger.Message
	decoder := json.NewDecoder(os.Stdin)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&messages); err != nil {
		return fmt.Errorf("从标准输入读取消息数组: %w", err)
	}
	if messages == nil {
		return errors.New("消息输入必须是 JSON 数组")
	}
	var trailing json.RawMessage
	if err := decoder.Decode(&trailing); !errors.Is(err, io.EOF) {
		return errors.New("消息数组后存在额外输入")
	}
	if target != "" {
		if target == ledger.ClientWorkbuddy {
			if _, err := ensureWorkbuddyBinding(ctx, store, source.Project, source.Client, source.SessionID); err != nil {
				return err
			}
		}
		return queueMessagesTo(ctx, store, source, ledger.Conversation{Project: source.Project, Client: target}, messages)
	}
	return queueMessages(ctx, store, source, messages)
}

func sendCodex(ctx context.Context, store *ledger.Store, source ledger.Conversation) error {
	pair, err := store.Lookup(ctx, source.Project)
	if err != nil {
		return err
	}
	if source.SessionID == "" || source.SessionID != pair.Codex {
		return errors.New("请在项目配对的 Codex 会话中运行交接")
	}
	messages, err := codex.ReadHistory(ctx, source)
	if err != nil {
		return err
	}
	return queueMessages(ctx, store, source, messages)
}

func queueMessages(ctx context.Context, store *ledger.Store, source ledger.Conversation, messages []ledger.Message) error {
	count, err := store.Stage(ctx, source, messages)
	if err != nil {
		return err
	}
	return encodeQueued(count)
}

func queueMessagesTo(ctx context.Context, store *ledger.Store, source, target ledger.Conversation, messages []ledger.Message) error {
	count, err := store.StageTo(ctx, source, target, messages)
	if err != nil {
		return err
	}
	return encodeQueued(count)
}

func encodeQueued(count int64) error {
	return json.NewEncoder(os.Stdout).Encode(struct {
		Queued int64 `json:"queued"`
	}{Queued: count})
}
