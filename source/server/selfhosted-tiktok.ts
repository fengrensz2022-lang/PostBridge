import { cleanText, inspectURL } from './filter';
import { detectLanguage } from './tiktok';
import { safeImage } from './tiktok-media';
import type { TikTokPost } from '../lib/discovery';

export type SelfHostedTikTokResult =
  | { ok: true; posts: TikTokPost[]; queryUsed: string; totalFetched: number; provider: string }
  | { ok: false; reason: string };

function asObj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function parseCount(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return Math.round(raw);
  if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) return Number(raw.trim());
  return undefined;
}

/**
 * Extracts raw TikTok video objects from both:
 * 1) sangzun-han/Tiktok-Api:
 *    - GET /tiktok/search/general -> { data: [{ item: ... }], cursor, has_more, log_pb: { impr_id } }
 *    - GET /tiktok/challenge/:tag/videos -> { itemList: [...], cursor, hasMore }
 * 2) Evil0ctal/Douyin_TikTok_Download_API:
 *    - GET /api/tiktok/web/fetch_search_video -> { data: { data: [{ item: ... }] } } or { data: { item_list: [...] } }
 */
export function extractSelfHostedItems(payload: unknown): {
  items: Record<string, unknown>[];
  nextCursor: string | number | null;
  hasMore: boolean;
  searchId?: string;
} {
  const root = asObj(payload);
  if (!root) return { items: [], nextCursor: null, hasMore: false };
  const nestedData = asObj(root.data);
  const scope = nestedData && !Array.isArray(root.data) ? nestedData : root;

  const items: Record<string, unknown>[] = [];
  const pushCandidate = (entry: unknown) => {
    const e = asObj(entry);
    if (!e) return;
    const item = asObj(e.item) || asObj(e.aweme_info) || (e.id || e.aweme_id || e.video_id ? e : null);
    if (item) items.push(item);
  };

  for (const key of ['itemList', 'item_list', 'aweme_list', 'videos', 'data']) {
    const arr = scope[key];
    if (Array.isArray(arr)) {
      for (const entry of arr) pushCandidate(entry);
      if (items.length) break;
    }
  }
  if (!items.length && Array.isArray(root.data)) {
    for (const entry of root.data) pushCandidate(entry);
  }

  const rawCursor = scope.cursor ?? scope.next_cursor ?? scope.offset ?? root.cursor ?? null;
  const nextCursor =
    typeof rawCursor === 'number' || (typeof rawCursor === 'string' && rawCursor.trim()) ? rawCursor : null;

  const rawHasMore = scope.hasMore ?? scope.has_more ?? root.hasMore ?? root.has_more;
  const hasMore =
    rawHasMore === true || rawHasMore === 1 || rawHasMore === '1'
      ? true
      : rawHasMore === false || rawHasMore === 0 || rawHasMore === '0'
        ? false
        : Boolean(nextCursor);

  const logPb = asObj(scope.log_pb) || asObj(root.log_pb);
  const searchId =
    (typeof logPb?.impr_id === 'string' && logPb.impr_id.trim()) ||
    (typeof scope.search_id === 'string' && scope.search_id.trim()) ||
    undefined;

  return { items, nextCursor, hasMore, searchId };
}

export function normalizeSelfHostedItems(
  rawItems: Record<string, unknown>[],
  fetchedAt = new Date().toISOString(),
): TikTokPost[] {
  const seen = new Set<string>();
  const posts: TikTokPost[] = [];

  for (let i = 0; i < rawItems.length; i++) {
    const r = rawItems[i];
    const id = String(r.id ?? r.aweme_id ?? r.video_id ?? '').trim();
    const author = asObj(r.author);
    const video = asObj(r.video);
    const stats = asObj(r.stats) || asObj(r.statsV2) || asObj(r.statistics);

    const uniqueId =
      (author && typeof author.uniqueId === 'string' && author.uniqueId.trim()) ||
      (author && typeof author.unique_id === 'string' && author.unique_id.trim()) ||
      '';

    if (!id || !/^\d{10,25}$/.test(id) || !uniqueId) continue;
    const link = inspectURL(`https://www.tiktok.com/@${uniqueId}/video/${id}`);
    if (!link || link.platform !== 'TikTok' || seen.has(link.identity)) continue;
    seen.add(link.identity);

    const desc = cleanText(r.desc ?? r.title ?? '', 1000);
    const title = cleanText(desc || `@${uniqueId} on TikTok`, 300);

    const coverCandidate =
      video?.originCover ||
      video?.cover ||
      video?.dynamicCover ||
      (asObj(video?.origin_cover)?.url_list as unknown[] | undefined)?.[0] ||
      (asObj(video?.cover)?.url_list as unknown[] | undefined)?.[0] ||
      r.origin_cover ||
      r.cover;
    const thumbnail = safeImage(coverCandidate);

    const avatarCandidate =
      author?.avatarThumb ||
      author?.avatarMedium ||
      author?.avatarLarger ||
      author?.avatar ||
      (asObj(author?.avatar_thumb)?.url_list as unknown[] | undefined)?.[0];
    const avatar = safeImage(avatarCandidate);

    const viewCount = parseCount(stats?.playCount ?? stats?.play_count ?? r.playCount ?? r.play_count);

    const rawCt = Number(r.createTime ?? r.create_time ?? 0);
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
      metricsSource: viewCount !== undefined ? 'selfhosted-tiktok-api' : undefined,
      mediaCheckedAt: Date.now(),
      coverTrace: thumbnail
        ? { source: 'structured-data', success: true, reason: '' }
        : { source: 'placeholder', success: false, reason: 'selfhosted_cover_empty' },
      avatarTrace: avatar
        ? { source: 'structured-data', success: true, reason: '' }
        : { source: 'placeholder', success: false, reason: 'selfhosted_avatar_empty' },
      metadataStatus: thumbnail || viewCount !== undefined ? 'available' : 'unavailable',
      fetchedAt,
    });
  }

  return posts;
}

export function isAllowedSelfHostedUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'https:') return u.origin + u.pathname.replace(/\/$/, '');
    if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) {
      return u.origin + u.pathname.replace(/\/$/, '');
    }
    return null;
  } catch {
    return null;
  }
}

function toHashtagSlug(term: string): string {
  return term
    .replace(/^#/, '')
    .replace(/\s+/g, '')
    .replace(/[^a-zA-Z0-9\u4e00-\u9fff]/g, '');
}

/**
 * Connects to a self-hosted zero-login TikTok REST API:
 * - sangzun-han/Tiktok-Api:
 *     GET /tiktok/search/general?keyword=...&count=30&offset=...&searchId=...
 *     GET /tiktok/challenge/:tag/videos?count=30&cursor=...
 * - Evil0ctal/Douyin_TikTok_Download_API:
 *     GET /api/tiktok/web/fetch_search_video?keyword=...&count=20&offset=...
 */
export async function searchViaSelfHostedTikTok(
  baseUrlRaw: string,
  keyword: string,
  terms: string[],
  limit = 100,
  fetcher: typeof fetch = fetch,
): Promise<SelfHostedTikTokResult> {
  const baseUrl = isAllowedSelfHostedUrl(baseUrlRaw);
  if (!baseUrl) {
    return {
      ok: false,
      reason: '自托管 TikTok API 地址无效（仅支持 http://localhost / 127.0.0.1 或 https:// 地址）',
    };
  }

  const targetLimit = Math.max(20, Math.min(300, Math.round(limit)));
  const englishTerms = terms.filter((t) => /[a-zA-Z]{2,}/.test(t));
  const queries = [...new Set([...englishTerms.slice(0, 4), keyword.trim()].filter(Boolean))];
  const deadline = Date.now() + 90_000;

  const rawById = new Map<string, Record<string, unknown>>();
  const usedQueries: string[] = [];
  let detectedProvider: 'sangzun' | 'evil0ctal' | null = null;
  let lastError = '';

  const ingest = (items: Record<string, unknown>[]) => {
    let added = 0;
    for (const item of items) {
      const id = String(item.id ?? item.aweme_id ?? item.video_id ?? '').trim();
      if (id && !rawById.has(id)) {
        rawById.set(id, item);
        added++;
      }
    }
    return added;
  };

  // Phase 1: Keyword search (/tiktok/search/general with offset+searchId, or Evil0ctal fallback)
  for (const q of queries) {
    if (rawById.size >= targetLimit || Date.now() >= deadline) break;
    usedQueries.push(q);
    let cursor: string | number = 0;
    let searchId = '';

    for (let page = 0; page < 5; page++) {
      if (rawById.size >= targetLimit || Date.now() >= deadline) break;
      const providersToTry: Array<'sangzun' | 'evil0ctal'> = detectedProvider
        ? [detectedProvider]
        : ['sangzun', 'evil0ctal'];

      let pageItems: Record<string, unknown>[] = [];
      let nextCursor: string | number | null = null;
      let hasMore = false;

      for (const prov of providersToTry) {
        const url =
          prov === 'sangzun'
            ? `${baseUrl}/tiktok/search/general?keyword=${encodeURIComponent(q)}&count=30&offset=${encodeURIComponent(String(cursor))}${searchId ? `&searchId=${encodeURIComponent(searchId)}` : ''}`
            : `${baseUrl}/api/tiktok/web/fetch_search_video?keyword=${encodeURIComponent(q)}&count=20&offset=${encodeURIComponent(String(cursor))}`;
        try {
          const res = await fetcher(url, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(18_000),
          });
          if (!res.ok) {
            lastError = `${prov} HTTP ${res.status}`;
            continue;
          }
          const json = await res.json();
          const extracted = extractSelfHostedItems(json);
          if (extracted.items.length > 0) {
            detectedProvider = prov;
            pageItems = extracted.items;
            nextCursor = extracted.nextCursor;
            hasMore = extracted.hasMore;
            if (!searchId && extracted.searchId) searchId = extracted.searchId;
            break;
          }
        } catch (err: unknown) {
          lastError = `${prov}: ${err instanceof Error ? err.message : String(err)}`;
        }
      }

      if (!pageItems.length) break;
      const added = ingest(pageItems);
      if (!hasMore || nextCursor === null || String(nextCursor) === String(cursor) || added === 0) break;
      cursor = nextCursor;
    }
  }

  // Phase 2: Hashtag top-up via sangzun-han/Tiktok-Api (/tiktok/challenge/:tag/videos) to reach 100-300 items reliably
  if (rawById.size < targetLimit && Date.now() < deadline && detectedProvider !== 'evil0ctal') {
    const tags = [
      ...new Set(queries.map(toHashtagSlug).filter((t) => t.length >= 2 && t.length <= 32)),
    ].slice(0, 3);
    for (const tag of tags) {
      if (rawById.size >= targetLimit || Date.now() >= deadline) break;
      let cursor: string | number = 0;
      for (let page = 0; page < 4; page++) {
        if (rawById.size >= targetLimit || Date.now() >= deadline) break;
        const url = `${baseUrl}/tiktok/challenge/${encodeURIComponent(tag)}/videos?count=30&cursor=${encodeURIComponent(String(cursor))}`;
        try {
          const res = await fetcher(url, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(18_000),
          });
          if (!res.ok) break;
          const json = await res.json();
          const extracted = extractSelfHostedItems(json);
          if (!extracted.items.length) break;
          detectedProvider = 'sangzun';
          const added = ingest(extracted.items);
          if (
            !extracted.hasMore ||
            extracted.nextCursor === null ||
            String(extracted.nextCursor) === String(cursor) ||
            added === 0
          )
            break;
          cursor = extracted.nextCursor;
        } catch {
          break;
        }
      }
    }
  }

  const posts = normalizeSelfHostedItems([...rawById.values()]).slice(0, targetLimit);
  if (!posts.length) {
    return {
      ok: false,
      reason: lastError
        ? `自托管免登录 API 暂未返回数据（${lastError.slice(0, 90)}）`
        : '自托管免登录 API 本次未返回视频',
    };
  }

  return {
    ok: true,
    posts,
    queryUsed: usedQueries.join(' + '),
    totalFetched: rawById.size,
    provider: detectedProvider === 'evil0ctal' ? 'Douyin_TikTok_Download_API' : 'sangzun-han/Tiktok-Api',
  };
}
