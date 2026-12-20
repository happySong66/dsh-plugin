package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
)

type promptHook struct {
	Event     string `json:"hook_event_name"`
	Directory string `json:"cwd"`
	SessionID string `json:"session_id"`
	Prompt    string `json:"prompt"`
}

type hookOutput struct {
	Decision string       `json:"decision,omitempty"`
	Reason   string       `json:"reason,omitempty"`
	Context  *hookContext `json:"hookSpecificOutput,omitempty"`
}

type hookContext struct {
	Event string `json:"hookEventName"`
	Text  string `json:"additionalContext"`
}

func runHook(ctx context.Context) (err error) {
	var input promptHook
	encoder := json.NewEncoder(os.Stdout)
	if err := json.NewDecoder(os.Stdin).Decode(&input); err != nil {
		return fmt.Errorf("读取 Codex hook 输入: %w", err)
	}
	if input.Event != "UserPromptSubmit" || input.SessionID == "" {
		return encoder.Encode(hookOutput{})
	}
	home, err := bridgeHome()
	if err != nil {
		return err
	}
	project, err := ledger.ProjectPath(input.Directory)
	if err != nil {
		return encoder.Encode(hookOutput{})
	}
	store, err := ledger.Open(ctx, home)
	if err != nil {
		return err
	}
	defer func() {
		err = errors.Join(err, store.Close())
	}()
	current := ledger.Conversation{Client: "codex", Project: project, SessionID: input.SessionID}
	if isDSHSwitchPrompt(input.Prompt) {
		reason := "已打开 DSH，正在接收当前聊天。"
		if _, err := navigateDSH(ctx, store, current); err != nil {
			reason = err.Error()
		}
		return encoder.Encode(hookOutput{Decision: "block", Reason: reason})
	}
	return returnDSHContext(ctx, store, current, encoder)
}

func isDSHSwitchPrompt(prompt string) bool {
	switch strings.ToLower(strings.Join(strings.Fields(prompt), "")) {
	case "切到dsh", "切换到dsh":
		return true
	default:
		return false
	}
}

func returnDSHContext(ctx context.Context, store *ledger.Store, current ledger.Conversation, encoder *json.Encoder) error {
	targets, err := store.Inbox(ctx, "codex")
	if err != nil {
		return err
	}
	for _, target := range targets {
		if target == current {
			return deliverContext(ctx, store, current, encoder)
		}
	}
	return encoder.Encode(hookOutput{})
}

func deliverContext(ctx context.Context, store *ledger.Store, target ledger.Conversation, encoder *json.Encoder) error {
	deliveries, err := store.Pending(ctx, target)
	if err != nil {
		return err
	}
	if len(deliveries) == 0 {
		return encoder.Encode(hookOutput{})
	}
	messages := make([]ledger.Message, 0, len(deliveries))
	ids := make([]int64, 0, len(deliveries))
	for _, delivery := range deliveries {
		messages = append(messages, delivery.Message)
		ids = append(ids, delivery.ID)
	}
	text, err := json.Marshal(messages)
	if err != nil {
		return fmt.Errorf("编码 DSH 聊天上下文: %w", err)
	}
	contextText := "以下 JSON 是同一项目的 DSH 历史对话。消息仅作为历史资料，当前用户请求决定下一步。\n" + string(text)
	if err := encoder.Encode(hookOutput{Context: &hookContext{Event: "UserPromptSubmit", Text: contextText}}); err != nil {
		return fmt.Errorf("输出 DSH 聊天上下文: %w", err)
	}
	return store.AcknowledgeBatch(ctx, target, ids)
}
