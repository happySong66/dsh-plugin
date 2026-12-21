-- 最近一次显式切换由 DSH 界面领取。
CREATE TABLE dsh_navigation (
    slot INTEGER PRIMARY KEY CHECK (slot = 1),
    token TEXT NOT NULL,
    project TEXT NOT NULL,
    session_id TEXT NOT NULL
);
PRAGMA user_version = 3;
