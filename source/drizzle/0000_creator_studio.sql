CREATE TABLE creations (id TEXT PRIMARY KEY, owner TEXT NOT NULL, topic TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE metrics (video_id TEXT NOT NULL, collected_at INTEGER NOT NULL, views INTEGER NOT NULL, source TEXT NOT NULL, PRIMARY KEY(video_id,collected_at));
--> statement-breakpoint
CREATE TABLE tracked_videos (video_id TEXT PRIMARY KEY, url TEXT NOT NULL, checked_at INTEGER NOT NULL DEFAULT 0, reason TEXT);
--> statement-breakpoint
CREATE TABLE studio_jobs (id TEXT PRIMARY KEY, creation_id TEXT NOT NULL, owner TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE studio_assets (id TEXT PRIMARY KEY, creation_id TEXT NOT NULL, owner TEXT NOT NULL, data TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE studio_state (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX metrics_time ON metrics(collected_at);
--> statement-breakpoint
CREATE INDEX jobs_status ON studio_jobs(status, updated_at);
