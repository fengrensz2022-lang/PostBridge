import { cleanText, inspectURL } from '../server/filter';
import { detectLanguage } from '../server/tiktok';
import { safeImage } from '../server/tiktok-media';
import type { TikTokPost } from '../lib/discovery';

function asObj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function parseCount(raw: unknown): number | undefined {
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

/** Extract raw TikTok video item objects from TikTok Web Search API or SSR hydration payloads. */
export function extractTikTokItemsFromPayload(payload: unknown): Record<string, unknown>[] {
  const root = asObj(payload);
  if (!root) return [];
  const out: Record<string, unknown>[] = [];

  // 1) /api/search/general/full/ -> { data: [{ type: 1, item: { id, desc, author, video, stats } }] }
  if (Array.isArray(root.data)) {
    for (const entry of root.data) {
      const e = asObj(entry);
      if (!e) continue;
      const item =
        asObj(e.item) || asObj(e.aweme_info) || (e.id && (e.video || e.stats || e.author) ? e : null);
      if (item) out.push(item);
    }
  }

  // 2) /api/search/item/full/ or /api/recommend/item_list/ -> { item_list: [...] } or { itemList: [...] }
  const listCandidate = Array.isArray(root.item_list)
    ? root.item_list
    : Array.isArray(root.itemList)
      ? root.itemList
      : Array.isArray(root.aweme_list)
        ? root.aweme_list
        : null;
  if (listCandidate) {
    for (const entry of listCandidate) {
      const item = asObj(entry);
      if (item) out.push(item);
    }
  }

  // 3) SSR SIGI_STATE -> { ItemModule: { [id]: { ... } } }
  const itemModule = asObj(root.ItemModule);
  if (itemModule) {
    for (const val of Object.values(itemModule)) {
      const item = asObj(val);
      if (item) out.push(item);
    }
  }

  // 4) SSR __UNIVERSAL_DATA_FOR_REHYDRATION__ -> __DEFAULT_SCOPE__
  const scope = asObj(root.__DEFAULT_SCOPE__);
  if (scope) {
    for (const section of Object.values(scope)) {
      const sec = asObj(section);
      if (!sec) continue;
      const nested = extractTikTokItemsFromPayload(sec);
      if (nested.length) out.push(...nested);
    }
  }

  return out;
}

export function normalizePlaywrightTikTokItems(
  rawItems: Record<string, unknown>[],
  fetchedAt = new Date().toISOString(),
): TikTokPost[] {
  const seen = new Set<string>();
  const posts: TikTokPost[] = [];

  for (let i = 0; i < rawItems.length; i++) {
    const r = rawItems[i];
    const id =
      r.id !== undefined && r.id !== null ? String(r.id).trim() : r.aweme_id ? String(r.aweme_id).trim() : '';
    const author = asObj(r.author);
    const video = asObj(r.video);
    const stats = asObj(r.stats) || asObj(r.statsV2) || asObj(r.statistics);

    const uniqueId =
      (author && typeof author.uniqueId === 'string' && author.uniqueId.trim()) ||
      (author && typeof author.unique_id === 'string' && author.unique_id.trim()) ||
      (typeof r.author === 'string' ? r.author.replace(/^@/, '').trim() : '');

    if (!id || !/^\d{10,25}$/.test(id) || !uniqueId) continue;
    const candidateUrl = `https://www.tiktok.com/@${uniqueId}/video/${id}`;
    const link = inspectURL(candidateUrl);
    if (!link || link.platform !== 'TikTok' || seen.has(link.identity)) continue;
    seen.add(link.identity);

    const desc = cleanText(r.desc || r.title || '', 1000);
    const title = cleanText(desc || `@${uniqueId} on TikTok`, 300);

    const coverCandidate =
      video?.originCover ||
      video?.cover ||
      video?.dynamicCover ||
      (asObj(video?.origin_cover)?.url_list as unknown[] | undefined)?.[0] ||
      (asObj(video?.cover)?.url_list as unknown[] | undefined)?.[0] ||
      r.cover;
    const thumbnail = safeImage(coverCandidate);

    const avatarCandidate =
      author?.avatarThumb ||
      author?.avatarMedium ||
      author?.avatarLarger ||
      (asObj(author?.avatar_thumb)?.url_list as unknown[] | undefined)?.[0];
    const avatar = safeImage(avatarCandidate);

    const viewCount = parseCount(stats?.playCount ?? stats?.play_count ?? r.playCount ?? r.plays ?? r.views);

    const rawCt = Number(r.createTime ?? r.create_time ?? 0);
    const publishedAt =
      Number.isFinite(rawCt) && rawCt > 1_000_000_000 ? new Date(rawCt * 1000).toISOString() : undefined;

    const authorName = cleanText(author?.nickname || uniqueId, 120) || undefined;

    posts.push({
      id: link.identity,
      url: link.url,
      title,
      summary: desc,
      score: Math.max(0.05, 1 - i * 0.003),
      region: 'unknown',
      language: detectLanguage(`${title} ${desc.slice(0, 450)}`),
      username: uniqueId,
      authorName,
      thumbnail,
      avatar,
      viewCount,
      publishedAt,
      metricsAt: viewCount !== undefined ? Date.now() : undefined,
      metricsSource: viewCount !== undefined ? 'playwright-browser' : undefined,
      mediaCheckedAt: Date.now(),
      coverTrace: thumbnail
        ? { source: 'structured-data', success: true, reason: '' }
        : { source: 'placeholder', success: false, reason: 'playwright_cover_empty' },
      avatarTrace: avatar
        ? { source: 'structured-data', success: true, reason: '' }
        : { source: 'placeholder', success: false, reason: 'playwright_avatar_empty' },
      metadataStatus: thumbnail || viewCount !== undefined ? 'available' : 'unavailable',
      fetchedAt,
    });
  }

  return posts;
}
