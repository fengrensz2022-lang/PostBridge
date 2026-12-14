import { Orchestrator } from './studio-agent';
import type { DB } from './studio-store';
import { putState } from './studio-store';
import { dailyGrowth, fetchMetrics } from './metrics';
import type { TikTokPost } from '../lib/discovery';
import { pool } from './tiktok';
export async function snapshotPosts(db: DB | undefined, posts: TikTokPost[]) {
  if (!db) return posts;
  const stmts = posts
    .slice(0, 150)
    .flatMap((p) => [
      db.prepare('INSERT OR IGNORE INTO tracked_videos(video_id,url) VALUES(?,?)').bind(p.id, p.url),
      ...(p.viewCount !== undefined && p.metricsAt
        ? [
            db
              .prepare('INSERT OR IGNORE INTO metrics(video_id,collected_at,views,source) VALUES(?,?,?,?)')
              .bind(p.id, p.metricsAt, p.viewCount, p.metricsSource || 'tiktok-item-stats'),
          ]
        : []),
    ]);
  for (let i = 0; i < stmts.length; i += 40) await db.batch(stmts.slice(i, i + 40));
  return Promise.all(
    posts.map(async (p) => {
      const r = await db
        .prepare(
          'SELECT views,collected_at AS collectedAt,source FROM metrics WHERE video_id=? ORDER BY collected_at DESC LIMIT 80',
        )
        .bind(p.id)
        .all();
      const last = r.results[0],
        growth = await new Orchestrator({ calculate_daily_growth: async (rows) => dailyGrowth(rows) }).run(
          'calculate_daily_growth',
          r.results,
        );
      const { dailyGrowth: _old, growthFrom: _f, growthTo: _t, ...base } = p;
      return {
        ...base,
        ...(last ? { viewCount: last.views, metricsAt: last.collectedAt, metricsSource: last.source } : {}),
        ...(growth ? { dailyGrowth: growth.value, growthFrom: growth.from, growthTo: growth.to } : {}),
      };
    }),
  );
}
export async function refreshMetrics(db: DB) {
  const now = Date.now();
  const lock = await db
    .prepare(
      "INSERT INTO studio_state(id,data,updated_at) VALUES('metrics-refresh','{}',?) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at WHERE studio_state.updated_at<? RETURNING id",
    )
    .bind(now, now - 3600000)
    .first();
  if (!lock) return { skipped: true, reason: 'hourly_cooldown' };
  const rows = await db
    .prepare('SELECT video_id,url FROM tracked_videos ORDER BY checked_at ASC LIMIT 30')
    .all();
  let success = 0;
  const reasons: Record<string, number> = {};
  await pool(rows.results, 3, async (r) => {
    const m = await new Orchestrator({ fetch_video_metrics: (url) => fetchMetrics(url) }).run(
      'fetch_video_metrics',
      r.url,
    );
    if ('views' in m && m.views !== undefined) {
      await db
        .prepare('INSERT OR IGNORE INTO metrics(video_id,collected_at,views,source) VALUES(?,?,?,?)')
        .bind(r.video_id, m.collectedAt, m.views, m.source)
        .run();
      success++;
    } else reasons[m.reason] = (reasons[m.reason] || 0) + 1;
    await db
      .prepare('UPDATE tracked_videos SET checked_at=?,reason=? WHERE video_id=?')
      .bind(Date.now(), m.reason, r.video_id)
      .run();
  });
  await db
    .prepare('DELETE FROM metrics WHERE collected_at<?')
    .bind(now - 30 * 86400000)
    .run();
  const report = { checked: rows.results.length, success, reasons, at: now };
  await putState(db, 'metrics-report', report);
  return report;
}
