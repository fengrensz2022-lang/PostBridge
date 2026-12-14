import { inspectURL } from './filter';
import { readLimitedHTML } from './tiktok-media';
export type Snapshot = { collectedAt: number; views: number; source: string };
export function parseMetrics(html: string, url: string): { views: number; source: string } | null {
  const identity = inspectURL(url)?.identity,
    id = identity?.split(':')[1];
  if (!id) return null;
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/SIGI_STATE|__UNIVERSAL_DATA_FOR_REHYDRATION__|application\/ld\+json/i.test(m[1])) continue;
    try {
      const d = JSON.parse(m[2]);
      const item: any =
        d?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct || d?.ItemModule?.[id];
      const v = item?.stats?.playCount ?? item?.statsV2?.playCount;
      if (String(item?.id) === id && /^[0-9]+$/.test(String(v)) && Number.isSafeInteger(Number(v)))
        return { views: Number(v), source: 'tiktok-item-stats' };
      const nodes = Array.isArray(d) ? d : d?.['@graph'] || [d];
      for (const n of nodes) {
        if (
          n?.['@type'] !== 'VideoObject' ||
          ![n.url, n['@id'], n.embedUrl].some(
            (u) => typeof u === 'string' && inspectURL(u)?.identity === identity,
          )
        )
          continue;
        for (const s of [n.interactionStatistic].flat()) {
          const type = s?.interactionType?.['@type'] || s?.interactionType;
          const count = s?.userInteractionCount;
          if (
            /(?:^|\/)WatchAction$/.test(type) &&
            /^[0-9]+$/.test(String(count)) &&
            Number.isSafeInteger(Number(count))
          )
            return { views: Number(count), source: 'tiktok-ld-watch-action' };
        }
      }
    } catch {}
  }
  return null;
}
export function dailyGrowth(rows: Snapshot[], now = Date.now()) {
  const sorted = [...rows].sort((a, b) => b.collectedAt - a.collectedAt),
    latest = sorted[0];
  if (!latest || now - latest.collectedAt > 7200000) return null;
  const target = latest.collectedAt - 86400000;
  const old = sorted
    .filter((r) => Math.abs(r.collectedAt - target) <= 3600000)
    .sort((a, b) => Math.abs(a.collectedAt - target) - Math.abs(b.collectedAt - target))[0];
  if (!old || latest.views < old.views) return null;
  return { value: latest.views - old.views, from: old.collectedAt, to: latest.collectedAt };
}
export async function fetchMetrics(url: string, fetcher: typeof fetch = fetch) {
  const u = inspectURL(url);
  if (u?.platform !== 'TikTok' || u.validation !== 'recognized') return { reason: 'invalid_video_url' };
  try {
    const r = await fetcher(u.url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(6500),
      headers: { Accept: 'text/html' },
    });
    if (!r.ok) return { reason: 'http_' + r.status };
    const parsed = parseMetrics(await readLimitedHTML(r), u.url);
    return parsed
      ? { ...parsed, collectedAt: Date.now(), reason: '' }
      : { reason: 'matching_video_stats_unavailable' };
  } catch {
    return { reason: 'network_or_timeout' };
  }
}
