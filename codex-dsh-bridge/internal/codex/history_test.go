package codex

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
)

// TestSourceTitle_PrefersCodexName 验证名称优先，旧会话可以使用已有预览。
func TestSourceTitle_PrefersCodexName(t *testing.T) {
	project, err := ledger.ProjectPath(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name string
		want string
	}{
		{name: "修复桥接行为", want: "修复桥接行为"},
		{want: "最初的 Codex 消息"},
	} {
		cwd, err := json.Marshal(project)
		if err != nil {
			t.Fatal(err)
		}
		name, err := json.Marshal(test.name)
		if err != nil {
			t.Fatal(err)
		}
		response := `{"id":1,"result":{"thread":{"id":"codex-test","cwd":` + string(cwd) +
			`,"name":` + string(name) + `,"preview":"最初的 Codex 消息"}}}`
		var commands bytes.Buffer
		client := &server{read: json.NewDecoder(strings.NewReader(response)), write: json.NewEncoder(&commands)}
		source := ledger.Conversation{Project: project, Client: "codex", SessionID: "codex-test"}
		if got, err := client.sourceTitle(source); err != nil || got != test.want {
			t.Errorf("预期标题 %q，得到 %q，错误 %v", test.want, got, err)
		}
	}
}

// TestReadMessages_PaginatesInOrder 验证真实协议结构中的分页游标与消息顺序。
func TestReadMessages_PaginatesInOrder(t *testing.T) {
	replies := strings.NewReader(`{"method":"thread/status/changed","params":{}}
{"id":1,"result":{"data":[{"item":{"type":"userMessage","id":"u1","content":[{"type":"text","text":"用户"},{"type":"image","url":"ignored"},{"type":"text","text":"目标"}]}},{"item":{"type":"reasoning","id":"r1"}}],"nextCursor":"page2"}}
{"id":2,"result":{"data":[{"item":{"type":"agentMessage","id":"a1","text":"下一步"}}],"nextCursor":null}}
`)
	var commands bytes.Buffer
	client := &server{read: json.NewDecoder(replies), write: json.NewEncoder(&commands)}
	messages, err := client.readMessages("thread-fixture")
	if err != nil {
		t.Fatal(err)
	}
	if len(messages) != 2 || messages[0].Role != "user" || messages[0].Text != "用户\n目标" || messages[1].Role != "assistant" || messages[1].ID != "a1" {
		t.Fatalf("消息顺序或角色不正确: %+v", messages)
	}
	if !strings.Contains(commands.String(), `"cursor":"page2"`) || !strings.Contains(commands.String(), `"sortDirection":"asc"`) {
		t.Fatalf("分页请求不正确: %s", &commands)
	}
}
