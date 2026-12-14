import { cleanText, inspectURL } from './filter';
import { detectLanguage } from './tiktok';
import { safeImage } from './tiktok-media';
import type { TikTokPost } from '../lib/discovery';

export type TikwmSearchResult =
  { ok: true; posts: TikTokPost[]; queryUsed: string; totalFetched: number } | { ok: false; reason: string };

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function asObj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

export function normalizeTikwmSearchVideos(
  rawVideos: unknown[],
  fetchedAt = new Date().toISOString(),
): TikTokPost[] {
  const seen = new Set<string>();
  const posts: TikTokPost[] = [];

  for (let i = 0; i < rawVideos.length; i++) {
    const r = asObj(rawVideos[i]);
    if (!r) continue;
    const videoId = String(r.video_id ?? r.aweme_id ?? r.id ?? '').trim();
    const author = asObj(r.author);
    const uniqueId =
      (author && typeof author.unique_id === 'string' && author.unique_id.trim()) ||
      (author && typeof author.uniqueId === 'string' && author.uniqueId.trim()) ||
      '';

    if (!videoId || !/^\d{10,25}$/.test(videoId) || !uniqueId) continue;
    const link = inspectURL(`https://www.tiktok.com/@${uniqueId}/video/${videoId}`);
    if (!link || link.platform !== 'TikTok' || seen.has(link.identity)) continue;
    seen.add(link.identity);

    const desc = cleanText(r.title ?? r.desc ?? '', 1000);
    const title = cleanText(desc || `@${uniqueId} on TikTok`, 300);
    const thumbnail = safeImage(r.origin_cover || r.cover || r.ai_dynamic_cover);
    const avatar = safeImage(author?.avatar);

    const rawViews = Number(r.play_count ?? r.playCount);
    const viewCount = Number.isFinite(rawViews) && rawViews >= 0 ? Math.round(rawViews) : undefined;

    const rawCt = Number(r.create_time ?? r.createTime ?? 0);
    const publishedAt =
      Number.isFinite(rawCt) && rawCt > 1_000_000_000 ? new Date(rawCt * 1000).toISOString() : undefined;

    const authorName = cleanText(author?.nickname || uniqueId, 120) || undefined;

    posts.push({
      id: link.identity,
      url: link.url,
      title,
      summary: desc,
      score: Math.max(0.05, 1 - i * 0.0025),
      region: 'unknown',
      language: detectLanguage(`${title} ${desc.slice(0, 450)}`),
      username: uniqueId,
      authorName,
      thumbnail,
      avatar,
      viewCount,
      publishedAt,
      metricsAt: viewCount !== undefined ? Date.now() : undefined,
      metricsSource: viewCount !== undefined ? 'tikwm-api' : undefined,
      mediaCheckedAt: Date.now(),
      coverTrace: thumbnail
        ? { source: 'structured-data', success: true, reason: '' }
        : { source: 'placeholder', success: false, reason: 'tikwm_cover_empty' },
      avatarTrace: avatar
        ? { source: 'structured-data', success: true, reason: '' }
        : { source: 'placeholder', success: false, reason: 'tikwm_avatar_empty' },
      metadataStatus: thumbnail || viewCount !== undefined ? 'available' : 'unavailable',
      fetchedAt,
    });
  }

  return posts;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type TikwmPayload = {
  code?: number;
  msg?: string;
  data?: { videos?: unknown[]; cursor?: number; hasMore?: boolean };
};

async function fetchTikwmPage(
  query: string,
  cursor: number,
  fetcher: typeof fetch,
  delayMs: number,
): Promise<{ payload: TikwmPayload | null; error: string; blocked: boolean }> {
  const params = new URLSearchParams({
    keywords: query,
    count: '30',
    cursor: String(cursor),
    web: '1',
    hd: '1',
  });

  // 1) Preferred: POST form with Android mobile Chrome UA
  const strategies: Array<() => Promise<Response>> = [
    () =>
      fetcher('https://www.tikwm.com/api/feed/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Cookie: 'current_language=en',
          'User-Agent': MOBILE_UA,
          Accept: 'application/json, text/javascript, */*; q=0.01',
          'X-Requested-With': 'XMLHttpRequest',
          Origin: 'https://www.tikwm.com',
          Referer: 'https://www.tikwm.com/',
        },
        body: params.toString(),
        signal: AbortSignal.timeout(8_000),
      }),
    // 2) Fallback: GET with desktop UA (same pattern verified working on residential IPs)
    () =>
      fetcher(`https://www.tikwm.com/api/feed/search?${params.toString()}`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': DESKTOP_UA,
          Referer: 'https://www.tikwm.com/',
        },
        signal: AbortSignal.timeout(8_000),
      }),
  ];

  let lastError = '';
  let blockedCount = 0;

  for (const runReq of strategies) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await runReq();
        if (res.status === 403 || res.status === 401) {
          lastError = `HTTP ${res.status}`;
          blockedCount++;
          break;
        }
        if (!res.ok) {
          lastError = `HTTP ${res.status}`;
          break;
        }
        const json = (await res.json()) as TikwmPayload;
        if (json.code === -1 && /limit|free/i.test(json.msg || '') && attempt === 0) {
          await sleep(Math.max(1200, delayMs));
          continue;
        }
        if (json.code !== 0 && !Array.isArray(json.data?.videos)) {
          lastError = json.msg || `code=${json.code}`;
          break;
        }
        return { payload: json, error: '', blocked: false };
      } catch (err: unknown) {
        lastError = err instanceof Error ? err.message : String(err);
        break;
      }
    }
  }

  return { payload: null, error: lastError, blocked: blockedCount >= strategies.length };
}

/**
 * Zero-login paginated TikWM POST search across primary + expanded terms (100-300 real TikTok videos).
 * Fast-fails immediately (<2s) when blocked by Cloudflare 403 so fallback engines run without hitting timeouts.
 */
export async function searchViaTikwm(
  keyword: string,
  terms: string[],
  limit = 100,
  fetcher: typeof fetch = fetch,
  delayMs = 1150,
): Promise<TikwmSearchResult> {
  const targetLimit = Math.max(20, Math.min(300, Math.round(limit)));
  const englishTerms = terms.filter((t) => /[a-zA-Z]{2,}/.test(t));
  const queryPool: string[] = [];
  for (const q of [...englishTerms, keyword]) {
    const clean = q.trim();
    if (clean && !queryPool.includes(clean)) queryPool.push(clean);
  }
  const queries = queryPool.slice(0, targetLimit >= 200 ? 6 : 4);
  const maxPagesPerQuery = targetLimit >= 200 ? 3 : 2;
  const maxRequests = targetLimit >= 200 ? 15 : 10;
  const deadline = Date.now() + 24_000;

  const rawById = new Map<string, Record<string, unknown>>();
  const usedQueries: string[] = [];
  let requestCount = 0;
  let lastError = '';

  outer: for (const q of queries) {
    if (rawById.size >= targetLimit || requestCount >= maxRequests || Date.now() >= deadline) break;
    usedQueries.push(q);
    let cursor = 0;

    for (let page = 0; page < maxPagesPerQuery; page++) {
      if (rawById.size >= targetLimit || requestCount >= maxRequests || Date.now() >= deadline) break;
      if (requestCount > 0 && delayMs > 0) await sleep(delayMs);
      requestCount++;

      const { payload, error, blocked } = await fetchTikwmPage(q, cursor, fetcher, delayMs);
      if (error) lastError = error;

      // Fast-fail immediately if Cloudflare/WAF blocks the IP so we never waste 15+ seconds
      if (blocked && rawById.size === 0) break outer;

      const videos = payload?.data?.videos;
      if (!Array.isArray(videos) || videos.length === 0) break;

      let added = 0;
      for (const v of videos) {
        const obj = asObj(v);
        const vid = String(obj?.video_id ?? obj?.aweme_id ?? obj?.id ?? '').trim();
        if (obj && vid && !rawById.has(vid)) {
          rawById.set(vid, obj);
          added++;
        }
      }

      const nextCursor = Number(payload?.data?.cursor ?? 0);
      if (!payload?.data?.hasMore || !Number.isFinite(nextCursor) || nextCursor <= cursor || added === 0) {
        break;
      }
      cursor = nextCursor;
    }
  }

  const posts = normalizeTikwmSearchVideos([...rawById.values()]).slice(0, targetLimit);
  if (!posts.length) {
    console.warn('[PostBridge/TikWM] 免登录多页深采未返回数据:', lastError || 'empty');
    return {
      ok: false,
      reason: lastError
        ? `TikWM 免登录接口暂未返回数据（${lastError.slice(0, 80)}）`
        : 'TikWM 免登录接口本次未返回视频',
    };
  }

  return {
    ok: true,
    posts,
    queryUsed: usedQueries.join(' + '),
    totalFetched: rawById.size,
  };
}
