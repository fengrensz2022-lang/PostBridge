import { cleanText, inspectURL } from '../server/filter';
import { detectLanguage } from '../server/tiktok';
import { safeImage } from '../server/tiktok-media';
import type { TikTokPost } from '../lib/discovery';

function parsePlayCount(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return Math.round(raw);
  if (typeof raw === 'string') {
    const s = raw.trim().replace(/,/g, '').toUpperCase();
    if (/^\d+$/.test(s)) return Number(s);
    const m = s.match(/^(\d+(?:\.\d+)?)\s*([KMB])$/);
    if (m) {
      const mult = m[2] === 'B' ? 1e9 : m[2] === 'M' ? 1e6 : 1e3;
      return Math.round(Number(m[1]) * mult);
    }
  }
  return undefined;
}

export function normalizeOpenCliOutput(
  rawStdout: string,
  fetchedAt = new Date().toISOString(),
): TikTokPost[] {
  const trimmed = rawStdout.trim();
  if (!trimmed) return [];
  // Strip any leading non-JSON log lines if OpenCLI printed notices before JSON
  const jsonStart = Math.min(...[trimmed.indexOf('{'), trimmed.indexOf('[')].filter((i) => i >= 0));
  if (!Number.isFinite(jsonStart)) return [];
  const parsed = JSON.parse(trimmed.slice(jsonStart)) as unknown;

  let rows: unknown[] = [];
  if (Array.isArray(parsed)) {
    rows = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (obj.ok === false) {
      const errObj = (obj.error && typeof obj.error === 'object' ? obj.error : {}) as Record<string, unknown>;
      throw new Error(String(errObj.code || errObj.message || 'OPENCLI_ERROR'));
    }
    if (Array.isArray(obj.data)) rows = obj.data;
    else if (
      obj.data &&
      typeof obj.data === 'object' &&
      Array.isArray((obj.data as Record<string, unknown>).items)
    ) {
      rows = (obj.data as Record<string, unknown>).items as unknown[];
    } else if (Array.isArray(obj.items)) {
      rows = obj.items;
    }
  }

  const seen = new Set<string>();
  const posts: TikTokPost[] = [];
  for (let i = 0; i < rows.length; i++) {
    const item = rows[i];
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const rawAuthor = typeof r.author === 'string' ? r.author.replace(/^@/, '').trim() : '';
    const rawId = r.id !== undefined && r.id !== null ? String(r.id).trim() : '';
    const candidateUrl =
      typeof r.url === 'string' && r.url.trim()
        ? r.url.trim()
        : rawAuthor && rawId
          ? `https://www.tiktok.com/@${rawAuthor}/video/${rawId}`
          : '';
    const link = inspectURL(candidateUrl);
    if (!link || link.platform !== 'TikTok' || seen.has(link.identity)) continue;
    seen.add(link.identity);

    const title =
      cleanText(r.title || r.desc || '', 300) || (rawAuthor ? `@${rawAuthor} on TikTok` : 'TikTok 视频');
    const summary = cleanText(r.desc || r.title || '', 1000);
    const thumbnail = safeImage(r.cover || r.thumbnail || r.originCover);
    const avatar = safeImage(r.avatar || r.authorAvatar || r.author_avatar);
    const viewCount = parsePlayCount(r.plays ?? r.playCount ?? r.play_count ?? r.views);
    const ct =
      typeof r.createTime === 'number'
        ? r.createTime
        : typeof r.create_time === 'number'
          ? r.create_time
          : undefined;
    const publishedAt = ct && ct > 1_000_000_000 ? new Date(ct * 1000).toISOString() : undefined;
    const authorName = cleanText(r.authorName || r.nickname || rawAuthor, 120) || undefined;
    const username = rawAuthor || new URL(link.url).pathname.match(/^\/@([^/]+)\//)?.[1];

    posts.push({
      id: link.identity,
      url: link.url,
      title,
      summary,
      score: Math.max(0.1, 1 - i * 0.015),
      region: 'unknown',
      language: detectLanguage(`${title} ${summary.slice(0, 450)}`),
      username,
      authorName,
      thumbnail,
      avatar,
      viewCount,
      publishedAt,
      metricsAt: viewCount !== undefined ? Date.now() : undefined,
      metricsSource: viewCount !== undefined ? 'opencli-browser' : undefined,
      mediaCheckedAt: Date.now(),
      coverTrace: thumbnail
        ? { source: 'structured-data', success: true, reason: '' }
        : { source: 'placeholder', success: false, reason: 'opencli_cover_empty' },
      avatarTrace: avatar
        ? { source: 'structured-data', success: true, reason: '' }
        : { source: 'placeholder', success: false, reason: 'opencli_avatar_empty' },
      metadataStatus: thumbnail || viewCount !== undefined ? 'available' : 'unavailable',
      fetchedAt,
    });
  }
  return posts;
}
