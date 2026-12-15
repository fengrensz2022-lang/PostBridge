import { cleanText, inspectURL } from './filter';
import { detectLanguage, isFoodRelevant } from './tiktok';
import { safeImage } from './tiktok-media';
import type { TikTokPost } from '../lib/discovery';

export type SelfHostedTikTokResult =
  | { ok: true; posts: TikTokPost[]; queryUsed: string; totalFetched: number; provider: string; requests: number; queries: string[]; duplicates: number; filtered: number }
  | { ok: false; reason: string; status?: 429 | 502 | 503 | 504 };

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

  // An echoed offset is not a next-page token.
  const rawCursor = scope.next_cursor ?? scope.nextCursor ?? root.next_cursor ?? root.nextCursor ?? scope.cursor ?? root.cursor ?? null;
  const nextCursor =
    Number.isSafeInteger(rawCursor) && typeof rawCursor === 'number' || (typeof rawCursor === 'string' && rawCursor.trim()) ? (typeof rawCursor==='string'?rawCursor.trim():rawCursor) : null;

  const rawHasMore = scope.hasMore ?? scope.has_more ?? root.hasMore ?? root.has_more;
  const hasMore =
    rawHasMore === 'true' || rawHasMore === true || rawHasMore === 1 || rawHasMore === '1'
      ? true
      : rawHasMore === 'false' || rawHasMore === false || rawHasMore === 0 || rawHasMore === '0'
        ? false
        : Boolean(nextCursor);

  const logPb = asObj(scope.log_pb) || asObj(root.log_pb);
  const searchId =
    (typeof logPb?.impr_id === 'string' && logPb.impr_id.trim()) ||
    (typeof scope.search_id === 'string' && scope.search_id.trim()) ||
    (typeof root.search_id === 'string' && root.search_id.trim()) ||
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
    const rawId=r.id ?? r.aweme_id ?? r.video_id;
    if(typeof rawId==='number' && !Number.isSafeInteger(rawId))continue;
    const id=String(rawId ?? '').trim();
    if (r.imagePost || r.image_post_info || r.isAd === true) continue;
    const author = asObj(r.author);
    const video = asObj(r.video);
    const stats = asObj(r.stats) || asObj(r.statsV2) || asObj(r.statistics);

    const uniqueId =
      (author && typeof author.uniqueId === 'string' && author.uniqueId.trim()) ||
      (author && typeof author.unique_id === 'string' && author.unique_id.trim()) ||
      '';

    if (!id || !/^\d{10,25}$/.test(id) || !/^[a-zA-Z0-9._]{1,40}$/.test(uniqueId)) continue;
    const link = inspectURL(`https://www.tiktok.com/@${uniqueId}/video/${id}`);
    if (!link || link.platform !== 'TikTok' || seen.has(link.identity)) continue;
    seen.add(link.identity);

    const desc = cleanText(r.desc ?? r.title ?? '', 1000);
    const title = cleanText(desc || `@${uniqueId} on TikTok`, 300);

    const thumbnail = [video?.originCover,video?.cover,video?.dynamicCover,video?.origin_cover,r.origin_cover,r.cover]
      .flatMap(value=>{
        const obj=asObj(value);
        const urls=obj?.url_list??obj?.urlList;
        return Array.isArray(urls)?urls:[obj?.url??value];
      }).map(safeImage).find(Boolean);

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
      Number.isFinite(rawCt) && rawCt > 1_000_000_000 && rawCt < 10_000_000_000 ? new Date(rawCt * 1000).toISOString() : undefined;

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
    if (u.username || u.password || u.search || u.hash ||
        /(^|\.)(github\.com|githubusercontent\.com|github\.io|github\.dev|githubassets\.com)$/i.test(u.hostname.replace(/\.$/,''))) return null;
    if (u.protocol === 'https:') return u.origin + u.pathname.replace(/\/+$/, '');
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
  exclude: string[] = [],
): Promise<SelfHostedTikTokResult> {
  const baseUrl = isAllowedSelfHostedUrl(baseUrlRaw);
  if (!baseUrl) {
    return {
      ok: false,
      reason: '自托管 TikTok API 地址无效（仅支持 http://localhost / 127.0.0.1 或 https:// 地址）',
    };
  }

  const targetLimit = Math.max(1, Math.min(300, Math.round(limit)));
  const queries = [...new Set([keyword, ...terms].map(q => q.trim()).filter(q => q && !q.startsWith('#')))];
  const tags = [...new Set([...terms.filter(t => t.startsWith('#')), keyword, ...terms]
    .map(toHashtagSlug).filter(t => t.length >= 2 && t.length <= 32))];
  const renderHost = new URL(baseUrl).hostname.endsWith('.onrender.com');
  const luosifen = /螺[蛳螄丝狮]粉|luo\s?sh?i\s?fen|snail.{0,30}noodle/i.test(keyword);
  const deadline = Date.now() + 94_000;
  const seen = new Set(exclude.map(id => id.replace(/^TikTok:/, '')));
  const valid = new Map<string, TikTokPost>();
  const usedQueries = new Set<string>();
  let provider: 'sangzun' | 'evil0ctal' = 'sangzun';
  let requests = 0, raw = 0, duplicates = 0, filtered = 0;
  let skipGeneral = false, skipTags = false, stop = false;
  let lastError = '';
  let retryUsed=false;
  const available = () => !stop && requests < 32 && Date.now() < deadline && valid.size < targetLimit;

  // Each term owns a cursor chain. Only advance to a cursor supplied by that endpoint.
  type Chain = { term: string; tag: boolean; cursor: string; searchId?: string; visited: Set<string> };
  function chain(term:string,tag:boolean):Chain { return {term,tag,cursor:'0',visited:new Set()}; }
  const general = queries.map(q=>chain(q,false));
  const hashtags = tags.map(tag=>chain(tag,true));
  async function page(c: Chain): Promise<boolean> {
    if (c.visited.has(c.cursor) || (c.tag ? skipTags || provider==='evil0ctal' : skipGeneral)) return false;
    c.visited.add(c.cursor);
    usedQueries.add((c.tag ? '#' : '') + c.term);
    const term=encodeURIComponent(c.term);
    const path = c.tag
      ? '/tiktok/challenge/' + term + '/videos?count=30&cursor=' + c.cursor
      : provider==='evil0ctal'
        ? '/api/tiktok/web/fetch_search_video?keyword='+term+'&count=20&offset='+c.cursor
        : '/tiktok/search/general?keyword='+term+'&count=30&offset='+c.cursor+
          (c.searchId ? '&searchId='+encodeURIComponent(c.searchId) : '');
    async function retryOnce(){
      // Only replay one transient GET, with its original cursor and within the same budget.
      if(retryUsed || !available() || deadline-Date.now()<4500)return false;
      retryUsed=true;
      await new Promise(resolve=>setTimeout(resolve,900));
      if(!available())return false;
      c.visited.delete(c.cursor);
      return page(c);
    }
    try {
      // Render Free may be waking up on the first request. Bound the entire search as well.
      const ms=Math.max(1,Math.min(deadline-Date.now(),requests===0 && renderHost?65000:23000));
      requests++;
      const res=await fetcher(baseUrl+path,{method:'GET',headers:{Accept:'application/json'},
        redirect:'manual',signal:AbortSignal.timeout(ms)});
      if([502,503,504].includes(res.status) || (renderHost && res.ok && res.headers.get('content-type')?.includes('text/html'))){
        lastError='HTTP '+(res.ok?503:res.status);
        await res.body?.cancel();
        if(!res.headers.has('Retry-After') && !retryUsed)return retryOnce();
        if(res.headers.has('Retry-After'))stop=true;
        return false;
      }
      if(!res.ok) {
        lastError='HTTP '+res.status;
        if (res.status===429) {
          const error=await res.json().catch(()=>null) as {error?:{kind?:string}}|null;
          if(error?.error?.kind==='UPSTREAM_THROTTLED' && !res.headers.has('Retry-After')){
            if(c.tag) skipTags=true; else skipGeneral=true;
          } else stop=true;
        } else if (res.status===404 && requests===1 && !c.tag) {
          provider='evil0ctal';
          c.visited.clear();
          return true;
        } else if(res.status===401||res.status===403) stop=true;
        return false;
      }
      const result=extractSelfHostedItems(await res.json());
      const posts=normalizeSelfHostedItems(result.items);
      raw+=result.items.length;
      filtered+=result.items.length-posts.length;
      for(const post of posts) {
        // Hashtag feeds can contain unrelated recommendations. Only count verifiable matches.
        if ((luosifen || c.tag) && !isFoodRelevant(keyword,terms,post.title,post.summary) &&
            !(luosifen && /螺狮粉|罗狮粉|luo[ -]?shi[ -]?fen|bún ốc liễu châu/i.test(post.summary))) {
          filtered++;
          continue;
        }
        const id=post.id.replace(/^TikTok:/,'');
        if(seen.has(id)){duplicates++; continue;}
        seen.add(id);
        post.score=Math.max(0.05,1-valid.size*0.0025);
        valid.set(id,post);
        if(valid.size>=targetLimit) break;
      }
      if(!result.hasMore || result.nextCursor===null) return false;
      const next=String(result.nextCursor);
      if(c.visited.has(next) || !(c.tag?/^-?\d+$/:/^\d+$/).test(next))return false;
      if(!c.tag && provider==='sangzun'){
        c.searchId ||= result.searchId;
        if(!c.searchId)return false;
      }
      c.cursor=next;
      return true;
    } catch {
      lastError='timeout';
      return retryOnce();
    }
  }
  // Explore the main term, the explicit hashtag and translations before deepening each chain.
  const queue:Chain[]=[];
  for(let i=0; i<Math.max(queries.length,hashtags.length);i++){
    if(general[i])queue.push(general[i]);
    if(hashtags[i])queue.push(hashtags[i]);
  }
  while(available() && queue.length){
    const c=queue.shift()!;
    if(!await page(c)) continue;
    // Prefer established feeds. A page of duplicates can still lead to new posts.
    if(c.visited.size<3 || (c.tag && skipGeneral))queue.unshift(c);
    else queue.push(c);
  }
  if(!valid.size && (!exclude.length || (!!lastError && !raw))){
    const status=lastError==='HTTP 429'?429:lastError==='timeout'||lastError==='HTTP 504'?504:
      lastError==='HTTP 503'||lastError==='HTTP 502'?503:502;
    console.warn('PostBridge search unavailable',{status,requests,retryUsed,raw});
    return {ok:false,status,reason:status===429?'视频源请求频繁，请稍后再试。':
      status===504?'视频源响应超时，请稍后重试。':status===503?'检索服务暂未就绪，请稍后重试。':'未检索到可核验的视频，请调整关键词。'};
  }
  return {
    ok:true, posts:[...valid.values()], queryUsed:[...usedQueries].join(' + '),
    totalFetched:raw,requests,duplicates,filtered,queries:[...usedQueries],
    provider:String(provider) === 'evil0ctal' ? 'Douyin_TikTok_Download_API' : 'sangzun-han/Tiktok-Api',
  };
}
