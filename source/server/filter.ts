import type { Post, Platform } from '../lib/types';
export type Candidate = Pick<Post, 'url' | 'platform' | 'region'> & {
  validation: 'recognized' | 'pending';
  identity: string;
};
export function inspectURL(raw: string): Candidate | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    const h = u.hostname.toLowerCase().replace(/^www\./, '');
    const p = u.pathname;
    let platform: Platform;
    if (['instagram.com', 'm.instagram.com'].includes(h)) platform = 'Instagram';
    else if (['tiktok.com', 'm.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'].includes(h))
      platform = 'TikTok';
    else if (['xiaohongshu.com', 'm.xiaohongshu.com', 'xhslink.com'].includes(h)) platform = '小红书';
    else if (['bilibili.com', 'm.bilibili.com', 'b23.tv'].includes(h)) platform = 'B站';
    else return null;
    let id: string | undefined;
    if (platform === 'Instagram' && !p.startsWith('/share/'))
      id = p.match(/^\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([\w-]+)(?:\/|$)/)?.[1];
    if (platform === 'TikTok')
      id =
        p.match(/^\/(?:@[^/]+\/)?(?:video|photo|v)\/(\d+)(?:\.html|\/|$)/)?.[1] ||
        p.match(/^\/embed\/(?:v2\/)?(\d+)(?:\/|$)/)?.[1];
    if (platform === '小红书') id = p.match(/^\/(?:explore|discovery\/item)\/([a-f\d]{24})(?:\/|$)/i)?.[1];
    if (platform === 'B站') id = p.match(/^\/video\/((?:BV[\w]+|av\d+))(?:\/|$)/i)?.[1];
    const short = ['vm.tiktok.com', 'vt.tiktok.com', 'xhslink.com', 'b23.tv'].includes(h);
    if (!id) {
      if (/^\/explore\/?$/.test(p) || (platform === 'Instagram' && p.startsWith('/explore/'))) return null;
      if (
        p === '/' ||
        /^\/(?:shop|shopping|store|search|tag|tags|discover|popular|topic-detail|accounts|login|about|legal|privacy|terms|user|users|channel|channels|read)(?:\/|$)/i.test(
          p,
        )
      )
        return null;
      if (platform === 'TikTok' && /^\/@[^/]+\/?$/.test(p)) return null;
      if (platform === 'Instagram' && /^\/[^/]+\/?$/.test(p)) return null;
      if (!short && /^\/(?:space|member|bangumi|live)(?:\/|$)/.test(p)) return null;
    }
    // Retain access tokens, remove only known trackers. Unknown platform formats stay available for verification.
    for (const k of [...u.searchParams.keys()])
      if (k.startsWith('utm_') || ['fbclid', 'igsh', 'spm_id_from', 'share_app_id', 'share_iid'].includes(k))
        u.searchParams.delete(k);
    u.hash = '';
    return {
      url: u.toString(),
      platform,
      region: platform === '小红书' || platform === 'B站' ? 'domestic' : 'overseas',
      validation: id ? 'recognized' : 'pending',
      identity: id ? `${platform}:${id}` : `${h}${p.replace(/\/$/, '')}?${u.searchParams.toString()}`,
    };
  } catch {
    return null;
  }
}
// Keep the existing rewrite reference contract: only identifiable posts may be used as references.
export function classifyURL(raw: string): Pick<Post, 'url' | 'platform' | 'region'> | null {
  const c = inspectURL(raw);
  return c?.validation === 'recognized' ? { url: c.url, platform: c.platform, region: c.region } : null;
}
export function cleanText(value: unknown, max: number) {
  return typeof value === 'string'
    ? Array.from(
        value
          .replace(/<[^>]*>/g, '')
          .replace(/\s+/g, ' ')
          .trim(),
      )
        .slice(0, max)
        .join('')
    : '';
}
