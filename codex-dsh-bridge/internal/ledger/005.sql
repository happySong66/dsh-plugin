-- WorkBuddy 成为第三个客户端：项目配对增加 workbuddy 会话，
-- 消息显式记录目标客户端，不再依赖「另一端」的二端假设。
ALTER TABLE pairs ADD COLUMN workbuddy TEXT NOT NULL DEFAULT '';

CREATE TABLE messages_next (
    id INTEGER PRIMARY KEY,
    project TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('codex', 'dsh', 'workbuddy')),
    source_session TEXT NOT NULL,
    target_client TEXT NOT NULL CHECK (target_client IN ('codex', 'dsh', 'workbuddy')),
    target_session TEXT NOT NULL,
    source_message TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    text TEXT NOT NULL,
    received_at TEXT,
    UNIQUE (project, source, source_session, target_client, target_session, source_message)
);

INSERT INTO messages_next (id, project, source, source_session, target_client, target_session, source_message, role, text, received_at)
SELECT id, project, source, source_session,
       CASE WHEN source = 'codex' THEN 'dsh' ELSE 'codex' END,
       target_session, source_message, role, text, received_at
FROM messages;

DROP TABLE messages;
ALTER TABLE messages_next RENAME TO messages;

PRAGMA user_version = 5;
