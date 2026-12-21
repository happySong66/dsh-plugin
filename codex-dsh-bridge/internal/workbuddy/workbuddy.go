// Package workbuddy 读写 WorkBuddy 桌面端保存在本机的会话转写。
//
// WorkBuddy 没有像 DSH 那样的进程内会话持久化插件接口，但它本身支持
// 「导入对话」：导入的会话会用带有 importedFrom 标记的原生 message 行保存，
// 打开后就是普通聊天气泡并可以继续对话。这里复用同一套落盘格式：
// 读取时按原生消息提取文字，写入时追加 marked message 行并维护 sessions 索引。
package workbuddy

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/ledger"
)

// Client 是账本里 WorkBuddy 的客户端标识。
const Client = "workbuddy"

// BridgeMarker 写入 providerData.importedFrom，用于区分桥接导入的消息与用户原生消息。
const BridgeMarker = "codex-dsh-bridge"

const messageIDPrefix = "codex-dsh-bridge-"

// ErrUnsupportedFormat 表示本机 WorkBuddy 存储结构和桥接预期不一致，拒绝写入。
var ErrUnsupportedFormat = errors.New("当前 WorkBuddy 存储格式与桥接不兼容")

// ErrSessionBusy 表示目标 WorkBuddy 会话正在回复中，暂时不能安全追加历史。
var ErrSessionBusy = errors.New("WorkBuddy 会话正在运行，请等本轮结束后再切换")

// Store 定位一个 WorkBuddy 配置目录（默认 ~/.workbuddy）及账本数据库。
type Store struct {
	ConfigDir string
	DBPath    string
}

// Session 是会话选择器里的一项 WorkBuddy 本地会话。
type Session struct {
	ID        string `json:"id"`
	Project   string `json:"project"`
	Title     string `json:"title"`
	UpdatedAt int64  `json:"updatedAt"`
}

// History 是一次读取得到的标题和有序文字消息。
type History struct {
	Title    string
	Messages []ledger.Message
}

// Open 按环境变量 WORKBUDDY_CONFIG_DIR 或用户目录定位 WorkBuddy 数据。
func Open() (*Store, error) {
	dir := strings.TrimSpace(os.Getenv("WORKBUDDY_CONFIG_DIR"))
	if dir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return nil, fmt.Errorf("读取用户目录: %w", err)
		}
		dir = filepath.Join(home, ".workbuddy")
	}
	return &Store{ConfigDir: dir, DBPath: filepath.Join(dir, "workbuddy.db")}, nil
}

type contentBlock struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

type transcriptRow struct {
	Type         string          `json:"type"`
	ID           string          `json:"id"`
	SessionID    string          `json:"sessionId"`
	Cwd          string          `json:"cwd"`
	Role         string          `json:"role"`
	Timestamp    int64           `json:"timestamp"`
	ParentID     string          `json:"parentId"`
	CustomTitle  string          `json:"customTitle"`
	AiTitle      string          `json:"aiTitle"`
	Content      json.RawMessage `json:"content"`
	Meta         map[string]any  `json:"meta"`
	ProviderData map[string]any  `json:"providerData"`
}

type parsedTranscript struct {
	Cwd         string
	SessionID   string
	Title       string
	Rows        []transcriptRow
	LastID      string
	LastTime    int64
	MessageIDs  map[string]bool
	BridgeCount int
}

func parseContent(raw json.RawMessage) []contentBlock {
	if len(raw) == 0 {
		return nil
	}
	var blocks []contentBlock
	if err := json.Unmarshal(raw, &blocks); err == nil {
		return blocks
	}
	var text string
	if err := json.Unmarshal(raw, &text); err == nil && text != "" {
		return []contentBlock{{Type: "text", Text: text}}
	}
	return nil
}

func joinBlocks(blocks []contentBlock) string {
	parts := make([]string, 0, len(blocks))
	for _, block := range blocks {
		if (block.Type == "input_text" || block.Type == "output_text" || block.Type == "text") && block.Text != "" {
			parts = append(parts, block.Text)
		}
	}
	return strings.Join(parts, "\n")
}

func flagSet(value any) bool {
	flag, ok := value.(bool)
	return ok && flag
}

func providerString(provider map[string]any, key string) string {
	value, _ := provider[key].(string)
	return value
}

var reminderPattern = regexp.MustCompile(`(?s)<system-reminder\b[^>]*>.*?</system-reminder>`)

// cleanUserText 提取 WorkBuddy 用户消息里真正的输入文字。
// 会话记录里的用户消息通常包含系统上下文提醒和 <user_query> 包裹。
func cleanUserText(text string) string {
	if start := strings.Index(text, "<user_query>"); start >= 0 {
		rest := text[start+len("<user_query>"):]
		if end := strings.Index(rest, "</user_query>"); end >= 0 {
			return strings.TrimSpace(rest[:end])
		}
	}
	cleaned := reminderPattern.ReplaceAllString(text, "")
	cleaned = strings.TrimSpace(cleaned)
	if cleaned == "/compact" {
		return ""
	}
	return cleaned
}

func isBridgeRow(row transcriptRow) bool {
	if providerString(row.ProviderData, "importedFrom") == BridgeMarker {
		return true
	}
	return strings.HasPrefix(row.ID, messageIDPrefix)
}

func isInternalMessage(row transcriptRow) bool {
	provider := row.ProviderData
	if flagSet(provider["isMeta"]) || flagSet(provider["isCompactInternal"]) || flagSet(provider["skipRun"]) {
		return true
	}
	if providerString(provider, "agent") == "compact" || providerString(provider, "hookStatus") != "" {
		return true
	}
	return false
}

func parseTranscript(data []byte) (parsedTranscript, error) {
	result := parsedTranscript{MessageIDs: make(map[string]bool)}
	scanner := bufio.NewScanner(strings.NewReader(string(data)))
	scanner.Buffer(make([]byte, 0, 64*1024), 16*1024*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var row transcriptRow
		if err := json.Unmarshal([]byte(line), &row); err != nil {
			return result, fmt.Errorf("解析 WorkBuddy 会话记录: %w", err)
		}
		result.Rows = append(result.Rows, row)
		if row.SessionID != "" && result.SessionID == "" {
			result.SessionID = row.SessionID
		}
		if row.Cwd != "" && result.Cwd == "" {
			result.Cwd = row.Cwd
		}
		if len(row.Meta) > 0 && result.Cwd == "" {
			if cwd, ok := row.Meta["cwd"].(string); ok && cwd != "" {
				result.Cwd = cwd
			}
		}
		if row.Type == "session-meta" {
			if len(row.Meta) > 0 && result.Cwd == "" {
				if cwd, ok := row.Meta["cwd"].(string); ok {
					result.Cwd = cwd
				}
			}
			if row.SessionID != "" {
				result.SessionID = row.SessionID
			}
		}
		if row.Timestamp > result.LastTime {
			result.LastTime = row.Timestamp
		}
		switch row.Type {
		case "custom-title":
			if strings.TrimSpace(row.CustomTitle) != "" {
				result.Title = strings.TrimSpace(row.CustomTitle)
			}
		case "ai-title":
			if result.Title == "" && strings.TrimSpace(row.AiTitle) != "" {
				result.Title = strings.TrimSpace(row.AiTitle)
			}
		case "message":
			if row.ID != "" {
				result.MessageIDs[row.ID] = true
				result.LastID = row.ID
			}
			if isBridgeRow(row) {
				result.BridgeCount++
			}
		}
	}
	if err := scanner.Err(); err != nil {
		return result, fmt.Errorf("读取 WorkBuddy 会话记录: %w", err)
	}
	return result, nil
}

func extractMessages(parsed parsedTranscript, includeBridge bool) []ledger.Message {
	messages := make([]ledger.Message, 0)
	for _, row := range parsed.Rows {
		if row.Type != "message" {
			continue
		}
		if isInternalMessage(row) || (!includeBridge && isBridgeRow(row)) {
			continue
		}
		blocks := parseContent(row.Content)
		text := joinBlocks(blocks)
		if row.Role == "user" {
			text = cleanUserText(text)
		} else if row.Role == "assistant" {
			text = strings.TrimSpace(text)
		} else {
			continue
		}
		if strings.TrimSpace(text) == "" {
			continue
		}
		id := row.ID
		if id == "" {
			id = fmt.Sprintf("workbuddy-%d", row.Timestamp)
		}
		messages = append(messages, ledger.Message{ID: id, Role: row.Role, Text: text})
	}
	return messages
}

// projectDirName 复刻 WorkBuddy 的项目目录命名：路径分隔符转 '-'，去掉首尾 '-'，合并连续 '-'。
func projectDirName(project string) string {
	name := regexp.MustCompile(`[/\\:]`).ReplaceAllString(project, "-")
	name = strings.Trim(name, "-")
	name = regexp.MustCompile(`-+`).ReplaceAllString(name, "-")
	if len(name) > 200 {
		name = strings.TrimRight(name[:200], "-")
	}
	return name
}

func (s *Store) projectsDir() string {
	return filepath.Join(s.ConfigDir, "projects")
}

// findSessionFile 按会话 ID 在 projects 目录下找到转写文件，避免依赖路径大小写。
func (s *Store) findSessionFile(sessionID string) (string, error) {
	if strings.ContainsAny(sessionID, `/\`) || sessionID == "." || sessionID == ".." {
		return "", errors.New("WorkBuddy 会话 ID 不合法")
	}
	entries, err := os.ReadDir(s.projectsDir())
	if err != nil {
		return "", fmt.Errorf("读取 WorkBuddy 项目目录: %w", err)
	}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		path := filepath.Join(s.projectsDir(), entry.Name(), sessionID+".jsonl")
		if info, err := os.Stat(path); err == nil && !info.IsDir() {
			return path, nil
		}
	}
	return "", os.ErrNotExist
}

// SessionExists 判断本地是否已经存在这个 WorkBuddy 会话的转写文件。
func (s *Store) SessionExists(sessionID string) bool {
	if !validSessionID(sessionID) || s.SessionDeleted(sessionID) {
		return false
	}
	_, err := s.findSessionFile(sessionID)
	return err == nil
}

func (s *Store) readTranscriptFile(path string) (parsedTranscript, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return parsedTranscript{}, err
	}
	return parseTranscript(data)
}

// ListSessions 扫描本地 WorkBuddy 会话文件，返回指定数量（<=0 表示不限）的最近会话。
func (s *Store) ListSessions(limit int) ([]Session, error) {
	entries, err := os.ReadDir(s.projectsDir())
	if errors.Is(err, os.ErrNotExist) {
		return []Session{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("读取 WorkBuddy 项目目录: %w", err)
	}
	deleted := s.deletedSessionIDs()
	sessions := make([]Session, 0)
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		dir := filepath.Join(s.projectsDir(), entry.Name())
		files, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, file := range files {
			name := file.Name()
			if file.IsDir() || !strings.HasSuffix(name, ".jsonl") || strings.HasPrefix(name, ".") {
				continue
			}
			sessionID := strings.TrimSuffix(name, ".jsonl")
			if strings.Contains(sessionID, "session-meta") {
				continue
			}
			if deleted[sessionID] {
				continue
			}
			path := filepath.Join(dir, name)
			info, err := os.Stat(path)
			if err != nil || info.Size() == 0 {
				continue
			}
			parsed, err := s.readTranscriptFile(path)
			if err != nil || parsed.Cwd == "" {
				continue
			}
			project, err := ledger.ProjectPath(parsed.Cwd)
			if err != nil {
				continue
			}
			title := parsed.Title
			if title == "" {
				title = sessionID
			}
			updated := parsed.LastTime
			if updated == 0 {
				updated = info.ModTime().UnixMilli()
			}
			sessions = append(sessions, Session{ID: sessionID, Project: project, Title: title, UpdatedAt: updated})
		}
	}
	sort.Slice(sessions, func(i, j int) bool { return sessions[i].UpdatedAt > sessions[j].UpdatedAt })
	if limit > 0 && len(sessions) > limit {
		sessions = sessions[:limit]
	}
	return sessions, nil
}

// ReadHistory 读取指定 WorkBuddy 会话的标题和可导出文字历史，并校验会话属于该项目。
// 桥接自己写入的消息不会出现在结果里，避免切回源客户端时回声。
func (s *Store) ReadHistory(project, sessionID string) (History, error) {
	return s.readHistory(project, sessionID, false)
}

// ReadDisplayHistory 读取用于界面展示的完整文字历史（包括桥接导入的消息）。
func (s *Store) ReadDisplayHistory(project, sessionID string) (History, error) {
	return s.readHistory(project, sessionID, true)
}

func (s *Store) readHistory(project, sessionID string, includeBridge bool) (History, error) {
	if strings.TrimSpace(project) == "" || strings.TrimSpace(sessionID) == "" {
		return History{}, errors.New("项目和会话不能为空")
	}
	if s.SessionDeleted(sessionID) {
		return History{}, errors.New("WorkBuddy 会话已被删除")
	}
	resolved, err := ledger.ProjectPath(project)
	if err != nil {
		return History{}, err
	}
	path, err := s.findSessionFile(sessionID)
	if err != nil {
		return History{}, fmt.Errorf("找不到 WorkBuddy 会话 %s", sessionID)
	}
	parsed, err := s.readTranscriptFile(path)
	if err != nil {
		return History{}, err
	}
	if parsed.Cwd == "" {
		return History{}, errors.New("WorkBuddy 会话缺少项目目录")
	}
	sessionProject, err := ledger.ProjectPath(parsed.Cwd)
	if err != nil {
		return History{}, fmt.Errorf("核对 WorkBuddy 会话目录: %w", err)
	}
	if sessionProject != resolved {
		return History{}, errors.New("WorkBuddy 会话与项目配对不符")
	}
	title := parsed.Title
	if title == "" {
		title = sessionID
	}
	return History{Title: title, Messages: extractMessages(parsed, includeBridge)}, nil
}

// TranscriptPath 返回新建桥接会话时使用的转写文件路径。
func (s *Store) transcriptPath(project, sessionID string) string {
	return filepath.Join(s.projectsDir(), projectDirName(project), sessionID+".jsonl")
}

// RunStamp 用当前时间生成写入用的毫秒时间戳。
func RunStamp(now time.Time) int64 {
	if now.IsZero() {
		now = time.Now()
	}
	return now.UnixMilli()
}
