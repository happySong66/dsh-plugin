// Package bridgeui 提供桌面界面需要的业务数据，介于前端绑定与内部存储之间。
package bridgeui

// ProjectNode 是会话树里的项目节点，Chats 是该项目下的 Codex 会话。
type ProjectNode struct {
	Path  string     `json:"path"`
	Name  string     `json:"name"`
	Chats []ChatNode `json:"chats"`
}

// ChatNode 是会话树里的会话节点，Messages 默认不加载，选中后才读取。
type ChatNode struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Project   string `json:"project"`
	Paired    bool   `json:"paired"`
	UpdatedAt int64  `json:"updatedAt"`
}

// MessageNode 是会话里的一条文字消息。
type MessageNode struct {
	ID   string `json:"id"`
	Role string `json:"role"`
	Text string `json:"text"`
}

// SearchHit 是一条搜索结果，含命中的会话与上下文片段。
type SearchHit struct {
	ChatID  string `json:"chatId"`
	Project string `json:"project"`
	Title   string `json:"title"`
	Role    string `json:"role"`
	Text    string `json:"text"`
}

// SwitchResult 是一次切换的结果，Queued 是本次转送的消息条数。
type SwitchResult struct {
	OK     bool   `json:"ok"`
	Queued int64  `json:"queued"`
	ChatID string `json:"chatId"`
	Title  string `json:"title"`
	Error  string `json:"error"`
}
