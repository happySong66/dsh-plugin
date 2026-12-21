-- 等待 DSH 读取的会话，导出完成后移除。
CREATE TABLE IF NOT EXISTS dsh_exports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project TEXT NOT NULL,
    codex TEXT NOT NULL,
    dsh TEXT NOT NULL,
    UNIQUE(project, codex, dsh)
);

PRAGMA user_version = 2;
