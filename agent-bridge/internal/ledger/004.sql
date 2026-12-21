-- 会话标题与打开请求一起交接，即使聊天内容已导入。
ALTER TABLE dsh_navigation ADD COLUMN title TEXT NOT NULL DEFAULT '';
PRAGMA user_version = 4;
