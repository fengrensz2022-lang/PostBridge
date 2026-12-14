import { inspectURL } from './filter';
export type MediaTrace = {
  source: 'oembed' | 'og:image' | 'structured-data' | 'placeholder';
  success: boolean;
  reason: string;
};
export type MediaInfo = {
  thumbnail?: string;
  avatar?: string;
  coverTrace: MediaTrace;
  avatarTrace: MediaTrace;
  checkedAt: number;
};
export function safeImage(raw: unknown): string | undefined {
  try {
    const u = new URL(String(raw));
    return u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      /(^|\.)(tiktokcdn(?:-[a-z0-9-]+)?\.com|tiktokcdn\.us|tiktok\.com|tiktokv\.com|tikwm\.com|byteoversea\.com|ibytedtos\.com|muscdn\.com|byteimg\.com)$/.test(
        u.hostname,
      )
      ? u.href
      : undefined;
  } catch {
    return undefined;
  }
}
export const missing = (reason: string): MediaTrace => ({ source: 'placeholder', success: false, reason });
const found = (source: MediaTrace['source']): MediaTrace => ({ source, success: true, reason: '' });
const decode = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const image = (v: any): string | undefined =>
  safeImage(
    typeof v === 'string' ? v : Array.isArray(v) ? v[0] : v?.url || v?.urlList?.[0] || v?.url_list?.[0],
  );
/** Only the matching video and its explicitly linked author are accepted, not recommended items. */
export function parsePageMedia(html: string, url: string): Partial<MediaInfo> {
  const identity = inspectURL(url)?.identity,
    id = identity?.split(':')[1];
  const out: Partial<MediaInfo> = {};
  const metas: Record<string, string> = {};
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const attrs: Record<string, string> = {};
    for (const a of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
      attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3]);
    const name = attrs.property || attrs.name;
    if (name && attrs.content) metas[name.toLowerCase()] = attrs.content;
  }
  const set = (cover: unknown, avatar: unknown, source: MediaTrace['source']) => {
    const c = image(cover),
      a = image(avatar);
    if (c && !out.thumbnail) {
      out.thumbnail = c;
      out.coverTrace = found(source);
    }
    if (a && !out.avatar) {
      out.avatar = a;
      out.avatarTrace = found(source);
    }
  };
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/application\/ld\+json|__UNIVERSAL_DATA_FOR_REHYDRATION__|SIGI_STATE/i.test(match[1])) continue;
    try {
      const data = JSON.parse(match[2]);
      const item =
        data?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct ||
        data?.ItemModule?.[id || ''];
      if (item && String(item.id) === id) {
        const author = typeof item.author === 'object' ? item.author : data?.UserModule?.users?.[item.author];
        set(
          item.video?.cover || item.video?.originCover || item.video?.dynamicCover,
          author?.avatarLarger || author?.avatarMedium || author?.avatarThumb,
          'structured-data',
        );
      }
      const nodes = Array.isArray(data) ? data : Array.isArray(data?.['@graph']) ? data['@graph'] : [data];
      for (const n of nodes) {
        if (n?.['@type'] !== 'VideoObject') continue;
        const same = [n.url, n['@id'], n.embedUrl, n.mainEntityOfPage?.['@id'], n.mainEntityOfPage].some(
          (u) => typeof u === 'string' && inspectURL(u)?.identity === identity,
        );
        if (same) set(n.thumbnailUrl, n.author?.image, 'structured-data');
      }
    } catch {
      /* Non-JSON and unrelated scripts are never executed. */
    }
  }
  if (!out.thumbnail && identity && inspectURL(metas['og:url'] || '')?.identity === identity)
    set(metas['og:image:secure_url'] || metas['og:image'] || metas['twitter:image'], undefined, 'og:image');
  return out;
}
export async function readLimitedHTML(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '',
    size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 2000000) {
      await reader.cancel();
      throw Error('page_too_large');
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}
