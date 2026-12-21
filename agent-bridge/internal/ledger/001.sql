-- 每个工作目录绑定一对会话。
CREATE TABLE IF NOT EXISTS pairs (
    project TEXT PRIMARY KEY,
    codex TEXT NOT NULL,
    dsh TEXT NOT NULL
);

-- 每条源消息按首次入队的顺序投递，回执只影响当前会话对。
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY,
    project TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('codex', 'dsh')),
    source_session TEXT NOT NULL,
    target_session TEXT NOT NULL,
    source_message TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    text TEXT NOT NULL,
    received_at TEXT,
    UNIQUE (project, source, source_session, target_session, source_message)
);

PRAGMA user_version = 1;
