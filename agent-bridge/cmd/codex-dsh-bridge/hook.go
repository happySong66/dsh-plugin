package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/happySong66/dsh-plugin/agent-bridge/internal/ledger"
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
	current := ledger.Conversation{Client: ledger.ClientCodex, Project: project, SessionID: input.SessionID}
	if target, ok := switchPromptTarget(input.Prompt); ok {
		reason := ""
		switch target {
		case ledger.ClientDSH:
			reason = "已打开 DSH，正在接收当前聊天。"
			if _, err := navigateDSH(ctx, store, current); err != nil {
				reason = err.Error()
			}
		case ledger.ClientWorkbuddy:
			reason = "已打开 WorkBuddy，正在写入当前聊天。"
			if _, _, err := switchCodexToWorkbuddy(ctx, store, current, ""); err != nil {
				reason = err.Error()
			}
		}
		return encoder.Encode(hookOutput{Decision: "block", Reason: reason})
	}
	return returnPendingContext(ctx, store, current, encoder)
}

// switchPromptTarget 识别只有切换口令本身的消息，返回目标客户端。
func switchPromptTarget(prompt string) (string, bool) {
	compact := strings.ToLower(strings.Join(strings.Fields(prompt), ""))
	switch compact {
	case "切到dsh", "切换到dsh":
		return ledger.ClientDSH, true
	case "切到workbuddy", "切换到workbuddy":
		return ledger.ClientWorkbuddy, true
	default:
		return "", false
	}
}

func isDSHSwitchPrompt(prompt string) bool {
	target, ok := switchPromptTarget(prompt)
	return ok && target == ledger.ClientDSH
}

func isWorkbuddySwitchPrompt(prompt string) bool {
	target, ok := switchPromptTarget(prompt)
	return ok && target == ledger.ClientWorkbuddy
}

func returnPendingContext(ctx context.Context, store *ledger.Store, current ledger.Conversation, encoder *json.Encoder) error {
	targets, err := store.Inbox(ctx, ledger.ClientCodex)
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
	// 同一批可能同时收到 DSH 和 WorkBuddy 的消息，按原顺序逐条标明来源。
	type contextMessage struct {
		Source string `json:"source"`
		ledger.Message
	}
	messages := make([]contextMessage, 0, len(deliveries))
	ids := make([]int64, 0, len(deliveries))
	for _, delivery := range deliveries {
		messages = append(messages, contextMessage{Source: delivery.Source, Message: delivery.Message})
		ids = append(ids, delivery.ID)
	}
	text, err := json.Marshal(messages)
	if err != nil {
		return fmt.Errorf("编码 聊天上下文: %w", err)
	}
	contextText := "以下 JSON 是同一项目的历史对话，source 表示消息来源。消息仅作为历史资料，当前用户请求决定下一步。\n" + string(text)
	if err := encoder.Encode(hookOutput{Context: &hookContext{Event: "UserPromptSubmit", Text: contextText}}); err != nil {
		return fmt.Errorf("输出 聊天上下文: %w", err)
	}
	return store.AcknowledgeBatch(ctx, target, ids)
}
