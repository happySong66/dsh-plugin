package ledger

import (
	"context"
	"database/sql"
	_ "embed"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	_ "modernc.org/sqlite"
)

//go:embed 001.sql
var schema string

//go:embed 002.sql
var exportSchema string

//go:embed 003.sql
var navigationSchema string

//go:embed 004.sql
var navigationTitleSchema string

// Store 管理桥接工具自己的 SQLite 账本，相当于 Java 中持有 DataSource 的存储类。
type Store struct {
	db *sql.DB
}

// ErrNoPair 表示该项目还没有绑定会话。
var ErrNoPair = errors.New("项目还没有配对")

// Pair 表示一个项目目录以及两个显式绑定的会话 ID。
type Pair struct {
	Project string `json:"project"`
	Codex   string `json:"codex"`
	DSH     string `json:"dsh"`
}

// Conversation 定位一个源端会话，目标端由账本中的项目配对解析。
type Conversation struct {
	Project   string `json:"project"`
	Client    string `json:"client"`
	SessionID string `json:"sessionId"`
}

// Message 是源端适配器按原始顺序提交的文字消息，ID 在该会话内保持稳定。
type Message struct {
	ID   string `json:"id"`
	Role string `json:"role"`
	Text string `json:"text"`
}

// Delivery 是目标端待处理的一条消息，ID 也用于提交回执。
type Delivery struct {
	ID            int64   `json:"id"`
	TargetSession string  `json:"targetSession"`
	Message       Message `json:"message"`
}

// Open 打开独立账本，首次使用时自动建立桥接工具自己的表。
func Open(ctx context.Context, home string) (*Store, error) {
	// := 声明局部变量并推断类型，类似 Java 中的 var。error 是普通返回值。
	if err := os.MkdirAll(home, 0700); err != nil {
		return nil, fmt.Errorf("创建账本目录: %w", err)
	}
	path, err := filepath.Abs(filepath.Join(home, "ledger.sqlite"))
	if err != nil {
		return nil, fmt.Errorf("解析账本路径: %w", err)
	}
	uri := url.URL{Scheme: "file", Path: filepath.ToSlash(path), RawQuery: "_pragma=busy_timeout(3000)"}
	if runtime.GOOS == "windows" {
		uri.Path = "/" + uri.Path
	}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return nil, fmt.Errorf("打开桥接账本: %w", err)
	}
	db.SetMaxOpenConns(1)
	store := &Store{db: db}
	if err := store.initialize(ctx); err != nil {
		return nil, errors.Join(err, store.Close())
	}
	return store, nil
}

func (s *Store) initialize(ctx context.Context) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("开启账本初始化事务: %w", err)
	}
	var version int
	if err := tx.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		return rollback(tx, fmt.Errorf("读取账本版本: %w", err))
	}
	migrations := []string{schema, exportSchema, navigationSchema, navigationTitleSchema}
	if version < 0 || version > len(migrations) {
		return rollback(tx, fmt.Errorf("不支持的账本版本 %d", version))
	}
	for _, migration := range migrations[version:] {
		if _, err := tx.ExecContext(ctx, migration); err != nil {
			return rollback(tx, fmt.Errorf("初始化账本: %w", err))
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("提交账本初始化: %w", err)
	}
	return nil
}

// Close 关闭账本连接。
func (s *Store) Close() error {
	if err := s.db.Close(); err != nil {
		return fmt.Errorf("关闭账本: %w", err)
	}
	return nil
}

// ProjectPath 解析已存在项目目录的绝对路径和符号链接，供两个客户端共同查找配对。
func ProjectPath(path string) (string, error) {
	if strings.TrimSpace(path) == "" {
		return "", errors.New("需要项目目录")
	}
	absolute, err := filepath.Abs(path)
	if err != nil {
		return "", fmt.Errorf("解析项目绝对路径: %w", err)
	}
	realPath, err := filepath.EvalSymlinks(absolute)
	if err != nil {
		return "", fmt.Errorf("解析项目目录: %w", err)
	}
	info, err := os.Stat(realPath)
	if err != nil {
		return "", fmt.Errorf("检查项目目录: %w", err)
	}
	if !info.IsDir() {
		return "", errors.New("项目路径必须是目录")
	}
	if runtime.GOOS == "windows" {
		return strings.ToLower(realPath), nil
	}
	return realPath, nil
}

// Bind 保存项目的显式配对，已有配对只能通过再次主动调用此方法更改。
func (s *Store) Bind(ctx context.Context, pair Pair) error {
	if strings.TrimSpace(pair.Project) == "" || strings.TrimSpace(pair.Codex) == "" || strings.TrimSpace(pair.DSH) == "" {
		return errors.New("配对需要项目目录和两端会话 ID")
	}
	_, err := s.db.ExecContext(ctx, `INSERT INTO pairs (project, codex, dsh) VALUES (?, ?, ?)
		ON CONFLICT(project) DO UPDATE SET codex = excluded.codex, dsh = excluded.dsh`,
		pair.Project, pair.Codex, pair.DSH)
	if err != nil {
		return fmt.Errorf("保存项目配对: %w", err)
	}
	return nil
}

// Lookup 返回项目当前绑定的两个会话。
func (s *Store) Lookup(ctx context.Context, project string) (Pair, error) {
	pair := Pair{Project: project}
	row := s.db.QueryRowContext(ctx, "SELECT codex, dsh FROM pairs WHERE project = ?", project)
	if err := row.Scan(&pair.Codex, &pair.DSH); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return Pair{}, fmt.Errorf("%w: %s", ErrNoPair, project)
		}
		return Pair{}, fmt.Errorf("读取项目配对: %w", err)
	}
	return pair, nil
}

func rollback(tx *sql.Tx, cause error) error {
	if err := tx.Rollback(); err != nil && !errors.Is(err, sql.ErrTxDone) {
		return errors.Join(cause, fmt.Errorf("回滚账本事务: %w", err))
	}
	return cause
}
