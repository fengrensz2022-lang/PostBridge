import { parseMetrics } from './metrics';
import { safeImage, parsePageMedia, readLimitedHTML, missing } from './tiktok-media';
import { digest, type CacheStore } from './cache';
import { cleanText, inspectURL } from './filter';
import { isRelevant } from './search-terms';
import { discoveryTerms, type ContentLanguage, type DiscoveryData, type TikTokPost } from '../lib/discovery';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function detectLanguage(input: string): ContentLanguage {
  const text = input.toLowerCase().replace(/https?:\/\/\S+|[@#][\p{L}\p{N}_]+/gu, ' ');
  const han = (text.match(/[\u3400-\u9fff]/g) || []).length;
  const letters = (text.match(/[a-záéíóúñü]/g) || []).length;
  if (han >= 6 && han / Math.max(1, han + letters) > 0.35) return 'zh';
  const words = new Set(text.match(/[a-záéíóúñü]+/g) || []);
  const count = (list: string) => list.split(' ').filter((w) => words.has(w)).length;
  const es = count(
    'el la los las una uno unos unas de del que para por con este esta estos estas muy más pero como cómo mi mis su sus me gusta receta fideos sopa comida probar chino china delicioso',
  );
  const en = count(
    'the this that these those a an and with for from to of is are was it my your you i in on but try trying make making recipe noodles soup food delicious chinese',
  );
  if (es >= 4 && es >= en + 2) return 'es';
  if (en >= 4 && en >= es + 2) return 'en';
  return 'unknown';
}
export function isFoodRelevant(keyword: string, terms: string[], title: string, summary: string) {
  const text = title + ' ' + summary;
  if (!text.trim()) return true;
  if (/川菜/.test(keyword))
    return /川菜|川味|川食|四川|成都|sichuan|szechuan|szechwan|chengdu|mapo tofu|mala/i.test(text);
  if (/中式早餐/.test(keyword))
    return /中式早餐|中国早餐|中國早餐|早餐|早饭|早飯|早點|早点|chinese.{0,50}(?:breakfast|morning)|china.{0,50}breakfast|breakfast.{0,50}(?:china|chinese)|zaocan/i.test(
      text,
    );
  if (/中国街头美食/.test(keyword))
    return /中国.{0,30}(?:街头|美食|小吃)|中國.{0,30}(?:街頭|美食|小吃)|街头美食|街頭美食|chinese.{0,60}(?:street|snack|market)|china.{0,60}(?:street|snack|market)|(?:street food|night market).{0,60}(?:china|chinese)|chinesestreetfood/i.test(
      text,
    );
  if (/螺[蛳螄丝]粉|luosifen/i.test(keyword))
    return /螺[蛳螄丝]粉|luo\s?si\s?fen|snail.{0,35}(?:noodle|soup)|(?:noodle|soup).{0,35}snail/i.test(text);
  if (/火锅/.test(keyword)) return /火锅|火鍋|hot\s?pot|huoguo/i.test(text);
  if (/饺子/.test(keyword)) return /饺|餃|dumpling|jiaozi/i.test(text);
  if (/煎饼/.test(keyword)) return /煎饼|煎餅|jianbing|chinese.{0,20}crepe/i.test(text);
  return isRelevant(keyword, terms.join(' '), title, summary);
}

/** Follow up to 2 redirects only while staying strictly on tiktok.com. */
async function fetchTikTokPage(url: string, fetcher: typeof fetch): Promise<Response> {
  let current = url;
  for (let hop = 0; hop < 3; hop++) {
    const r = await fetcher(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(7000),
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get('location');
      if (!loc) return r;
      try {
        const next = new URL(loc, current);
        if (next.protocol === 'https:' && /(^|\.)tiktok\.com$/i.test(next.hostname)) {
          current = next.href;
          continue;
        }
      } catch {}
    }
    return r;
  }
  return new Response(null, { status: 502 });
}

/**
 * Fallback real metadata lookup via public TikWM API when direct TikTok HTML
 * is blocked by WAF/VPN IP throttling. Returns real cover, avatar, play_count,
 * author nickname, title, and create_time.
 */
async function fetchTikwmMeta(
  postUrl: string,
  fetcher: typeof fetch,
): Promise<
  | {
      ok: true;
      thumbnail?: string;
      avatar?: string;
      authorName?: string;
      title?: string;
      viewCount?: number;
      publishedAt?: string;
    }
  | { ok: false }
> {
  try {
    const r = await fetcher('https://www.tikwm.com/api/?url=' + encodeURIComponent(postUrl), {
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA },
    });
    if (!r.ok) return { ok: false };
    const json = (await r.json()) as {
      code?: number;
      data?: {
        cover?: string;
        origin_cover?: string;
        play_count?: number;
        create_time?: number;
        title?: string;
        author?: { avatar?: string; nickname?: string };
      };
    };
    if (json?.code !== 0 || !json.data) return { ok: false };
    const d = json.data;
    const views =
      typeof d.play_count === 'number' && Number.isFinite(d.play_count) && d.play_count >= 0
        ? Math.round(d.play_count)
        : undefined;
    const publishedAt =
      typeof d.create_time === 'number' && d.create_time > 1_000_000_000
        ? new Date(d.create_time * 1000).toISOString()
        : undefined;
    return {
      ok: true,
      thumbnail: safeImage(d.cover) || safeImage(d.origin_cover),
      avatar: safeImage(d.author?.avatar),
      authorName: typeof d.author?.nickname === 'string' ? cleanText(d.author.nickname, 120) : undefined,
      title: typeof d.title === 'string' && d.title.trim() ? cleanText(d.title, 300) : undefined,
      viewCount: views,
      publishedAt,
    };
  } catch {
    return { ok: false };
  }
}

export async function enrichPost(
  post: TikTokPost,
  cache: CacheStore,
  fetcher: typeof fetch,
  includePage = true,
  tikwmGate?: () => Promise<boolean>,
): Promise<TikTokPost> {
  const key = await digest('tiktok-media-v5:' + post.id);
  let meta = await cache.get<Partial<TikTokPost>>(key);
  const freshWindow =
    meta?.thumbnail && (meta.viewCount !== undefined || !includePage)
      ? 3600000
      : meta?.thumbnail
        ? 600000
        : 30000;
  if (!meta || !meta.mediaCheckedAt || Date.now() - meta.mediaCheckedAt > freshWindow) {
    meta = {
      metadataStatus: 'unavailable',
      mediaCheckedAt: Date.now(),
      coverTrace: missing('not_found'),
      avatarTrace: missing('not_found'),
    };
    const reasons: string[] = [];

    const oembedTask = (async () => {
      try {
        const r = await fetcher('https://www.tiktok.com/oembed?url=' + encodeURIComponent(post.url), {
          signal: AbortSignal.timeout(7000),
          redirect: 'manual',
          headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA },
        });
        if (r.ok) {
          const d = (await r.json()) as Record<string, unknown>;
          if (d.provider_name === 'TikTok' && d.type === 'video') {
            return {
              ok: true as const,
              title: cleanText(d.title, 300),
              authorName: cleanText(d.author_name, 120),
              thumbnail: safeImage(d.thumbnail_url),
              avatar: safeImage(d.author_avatar_url),
            };
          }
          reasons.push('oembed_invalid_payload');
        } else reasons.push('oembed_http_' + r.status);
      } catch {
        reasons.push('oembed_network_timeout_or_invalid_json');
      }
      return { ok: false as const };
    })();

    const pageTask = includePage
      ? (async () => {
          try {
            const r = await fetchTikTokPage(post.url, fetcher);
            if (r.ok && (r.headers.get('content-type') || '').includes('text/html')) {
              const html = await readLimitedHTML(r);
              const page = parsePageMedia(html, post.url);
              const metric = parseMetrics(html, post.url);
              if (!page.thumbnail && !page.avatar) reasons.push('page_no_matching_media');
              return { ok: true as const, page, metric };
            } else reasons.push('page_http_' + r.status + '_or_not_html');
          } catch {
            reasons.push('page_network_timeout_or_size_limit');
          }
          return { ok: false as const };
        })()
      : Promise.resolve({ ok: false as const });

    const [oe, pg] = await Promise.all([oembedTask, pageTask]);
    if (oe.ok) {
      meta.metadataStatus = 'available';
      if (oe.title) {
        meta.title = oe.title;
        meta.language = detectLanguage(oe.title);
      }
      if (oe.authorName) meta.authorName = oe.authorName;
      if (oe.thumbnail) {
        meta.thumbnail = oe.thumbnail;
        meta.coverTrace = { source: 'oembed', success: true, reason: '' };
      }
      if (oe.avatar) {
        meta.avatar = oe.avatar;
        meta.avatarTrace = { source: 'oembed', success: true, reason: '' };
      }
    }
    if (pg.ok) {
      if (pg.metric) {
        meta.viewCount = pg.metric.views;
        meta.metricsAt = Date.now();
        meta.metricsSource = pg.metric.source;
      }
      if (!meta.thumbnail && pg.page.thumbnail) {
        meta.thumbnail = pg.page.thumbnail;
        meta.coverTrace = pg.page.coverTrace;
      }
      if (!meta.avatar && pg.page.avatar) {
        meta.avatar = pg.page.avatar;
        meta.avatarTrace = pg.page.avatarTrace;
      }
    }

    // Fallback to TikWM real metadata API when direct TikTok scraping was blocked by VPN/WAF
    if (includePage && tikwmGate && (!meta.thumbnail || meta.viewCount === undefined)) {
      const allowed = await tikwmGate();
      if (allowed) {
        const tw = await fetchTikwmMeta(post.url, fetcher);
        if (tw.ok) {
          if (tw.viewCount !== undefined && meta.viewCount === undefined) {
            meta.viewCount = tw.viewCount;
            meta.metricsAt = Date.now();
            meta.metricsSource = 'tikwm-api';
          }
          if (tw.thumbnail && !meta.thumbnail) {
            meta.thumbnail = tw.thumbnail;
            meta.coverTrace = { source: 'structured-data', success: true, reason: '' };
          }
          if (tw.avatar && !meta.avatar) {
            meta.avatar = tw.avatar;
            meta.avatarTrace = { source: 'structured-data', success: true, reason: '' };
          }
          if (tw.authorName && !meta.authorName) meta.authorName = tw.authorName;
          if (tw.publishedAt && !meta.publishedAt) meta.publishedAt = tw.publishedAt;
          if (tw.title && (!meta.title || /on tiktok$/i.test(post.title))) {
            meta.title = tw.title;
            meta.language = detectLanguage(tw.title);
          }
        }
      }
    }

    if (!meta.thumbnail)
      meta.coverTrace = missing(reasons.join(';') || 'cover_field_missing_or_untrusted_url');
    if (!meta.avatar) meta.avatarTrace = missing(reasons.join(';') || 'author_avatar_not_provided');
    if (meta.thumbnail || meta.avatar || meta.viewCount !== undefined) meta.metadataStatus = 'available';
    await cache.set(key, meta);
  }
  const result = { ...post, ...meta };
  logMedia(result);
  return result;
}
export function logMedia(p: TikTokPost) {
  console.info(
    'PostBridge media',
    JSON.stringify({
      id: p.id,
      cover: p.coverTrace || missing('batch_time_budget'),
      avatar: p.avatarTrace || missing('batch_time_budget'),
    }),
  );
}
export async function searchTikTok(
  keyword: string,
  terms: string[],
  services: {
    cache: CacheStore;
    fetcher: typeof fetch;
    skipOriginal?: boolean;
    query: (query: string) => Promise<{ raw: unknown[]; cached: boolean }>;
  },
): Promise<DiscoveryData> {
  const { cache, fetcher, query } = services;
  const fetchedAt = new Date().toISOString();
  const diagnostics = {
    keyword,
    expandedTerms: terms,
    expandedCount: terms.length,
    raw: 0,
    filtered: 0,
    duplicates: 0,
    pending: 0,
    valid: 0,
    requests: 0,
    cacheHits: 0,
    queries: [] as string[],
    metadataAvailable: 0,
    metadataFailed: 0,
    metadataSkipped: 0,
    urlPassed: 0,
    unique: 0,
    reasons: { invalidUrl: 0, unrelated: 0, malformed: 0 },
    perQuery: [] as { query: string; raw: number; status: string }[],
  };
  const warnings: string[] = [],
    posts: TikTokPost[] = [],
    pendingResults: { url: string; title: string }[] = [];
  const seen = new Set<string>();
  const queries = [...new Set([...(services.skipOriginal ? [] : [keyword]), ...terms].filter(Boolean))];
  let successes = 0;
  let lastError: unknown;
  async function run(text: string) {
    diagnostics.queries.push(text);
    try {
      const { raw, cached } = await query(text);
      diagnostics.perQuery.push({
        query: text,
        raw: raw.length,
        status: cached ? 'cached' : raw.length ? 'ok' : 'api_empty',
      });
      successes++;
      if (cached) diagnostics.cacheHits++;
      else diagnostics.requests++;
      diagnostics.raw += raw.length;
      for (const value of raw) {
        if (!value || typeof value !== 'object') {
          diagnostics.filtered++;
          diagnostics.reasons.malformed++;
          continue;
        }
        const item = value as Record<string, unknown>;
        let link = inspectURL(String(item.url || ''));
        if (link?.platform === 'TikTok' && link.validation === 'pending')
          link = (await resolvePost(link.url, fetcher, cache)) || link;
        const title = cleanText(item.title, 300),
          summary = cleanText(item.content, 1000);
        if (!link || link.platform !== 'TikTok') {
          diagnostics.filtered++;
          diagnostics.reasons.invalidUrl++;
          continue;
        }
        diagnostics.urlPassed++;
        if (!isFoodRelevant(keyword, terms, title, summary)) {
          diagnostics.filtered++;
          diagnostics.reasons.unrelated++;
          continue;
        }
        if (seen.has(link.identity)) {
          diagnostics.duplicates++;
          continue;
        }
        seen.add(link.identity);
        if (link.validation === 'pending') {
          diagnostics.pending++;
          pendingResults.push({ url: link.url, title });
          continue;
        }
        posts.push({
          id: link.identity,
          url: link.url,
          title,
          summary,
          score: typeof item.score === 'number' && Number.isFinite(item.score) ? item.score : 0,
          // A platform, topic, username or language does not establish an author's location.
          region: 'unknown',
          language: detectLanguage(title + ' ' + summary.slice(0, 450)),
          username: new URL(link.url).pathname.match(/^\/@([^/]+)\//)?.[1],
          metadataStatus: 'unavailable',
          fetchedAt,
        });
      }
    } catch (error) {
      lastError = error;
      diagnostics.perQuery.push({ query: text, raw: 0, status: 'request_failed' });
      warnings.push(error instanceof Error ? error.message : '部分搜索未完成，请稍后重试。');
    }
  }
  await pool(queries, 4, run);
  if (!successes) {
    console.info('PostBridge recall failed', JSON.stringify(diagnostics));
    throw lastError || new Error('搜索未完成');
  }
  // Sort by relevance FIRST so top-ranked posts always get full cover + viewCount enrichment.
  posts.sort((a, b) => b.score - a.score);
  const indexed = posts.map((p, idx) => ({ post: p, idx }));
  const enriched: TikTokPost[] = [];
  const deadline = Date.now() + 55000;

  // Polite serialized TikWM gate: max 12 fallback calls spaced 1100ms apart so TikWM free tier never rate-limits.
  let tikwmUsed = 0;
  let tikwmQueue: Promise<void> = Promise.resolve();
  let lastTikwmAt = 0;
  const tikwmGate = async (): Promise<boolean> => {
    if (tikwmUsed >= 12 || Date.now() >= deadline - 4000) return false;
    let granted = false;
    tikwmQueue = tikwmQueue.then(async () => {
      if (tikwmUsed >= 12 || Date.now() >= deadline - 4000) return;
      const wait = Math.max(0, lastTikwmAt + 1100 - Date.now());
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (Date.now() >= deadline - 4000) return;
      tikwmUsed++;
      lastTikwmAt = Date.now();
      granted = true;
    });
    await tikwmQueue;
    return granted;
  };

  await pool(indexed, 3, async ({ post: p, idx }) => {
    if (Date.now() >= deadline) {
      diagnostics.metadataSkipped++;
      p.mediaCheckedAt = Date.now();
      p.coverTrace = missing('batch_time_budget');
      p.avatarTrace = missing('batch_time_budget');
      logMedia(p);
      enriched.push(p);
      return;
    }
    // Top 18 get full parallel oEmbed + HTML page + TikWM WAF fallback; rest get lightweight oEmbed cover.
    enriched.push(await enrichPost(p, cache, fetcher, idx < 18, idx < 18 ? tikwmGate : undefined));
  });
  diagnostics.valid = enriched.length;
  diagnostics.metadataAvailable = enriched.filter((p) => p.metadataStatus === 'available').length;
  diagnostics.metadataFailed = enriched.length - diagnostics.metadataAvailable - diagnostics.metadataSkipped;
  diagnostics.unique = seen.size;
  console.info('PostBridge recall', JSON.stringify(diagnostics));
  if (pendingResults.length) warnings.push(`${pendingResults.length} 条链接格式待验证，未计入有效内容。`);
  return {
    posts: enriched.sort((a, b) => b.score - a.score),
    expandedTerms: terms,
    fetchedAt,
    cached: false,
    warnings,
    pendingResults,
    diagnostics,
  };
}
export function validatedTerms(value: unknown, keyword: string): string[] {
  if (value === undefined) return discoveryTerms(keyword).terms;
  if (!Array.isArray(value) || value.length > 8 || value.some((v) => typeof v !== 'string' || v.length > 100))
    throw new Error('最多填写 8 个搜索词，每个不超过 100 字。');
  return [...new Set((value as string[]).map((v) => v.trim()).filter(Boolean))];
}
export async function pool<T>(items: T[], concurrency: number, work: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++];
        await work(item);
      }
    }),
  );
}
export async function resolvePost(url: string, fetcher: typeof fetch, cache: CacheStore) {
  const key = await digest('redirect-v1:' + url);
  const saved = await cache.get<{ url: string | null }>(key);
  if (saved) return saved.url ? inspectURL(saved.url) : null;
  let current = url;
  try {
    for (let i = 0; i < 3; i++) {
      const c = inspectURL(current);
      if (!c || c.platform !== 'TikTok') break;
      if (c.validation === 'recognized') {
        await cache.set(key, { url: c.url });
        return c;
      }
      const r = await fetcher(current, {
        method: 'HEAD',
        redirect: 'manual',
        signal: AbortSignal.timeout(2500),
      });
      const location = r.headers.get('location');
      if (r.status < 300 || r.status >= 400 || !location) break;
      current = new URL(location, current).href;
    }
  } catch {}
  await cache.set(key, { url: null });
  return null;
}
