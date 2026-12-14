CREATE TABLE IF NOT EXISTS pb_quota(bucket TEXT PRIMARY KEY,hits INTEGER NOT NULL,expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS pb_expiry ON pb_quota(expires_at);
CREATE TABLE IF NOT EXISTS metrics(video_id TEXT NOT NULL,collected_at INTEGER NOT NULL,views INTEGER NOT NULL,source TEXT NOT NULL,PRIMARY KEY(video_id,collected_at));
CREATE INDEX IF NOT EXISTS metrics_time ON metrics(collected_at);
