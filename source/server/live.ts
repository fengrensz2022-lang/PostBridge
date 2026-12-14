import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { createAPI, type Env } from './api';
import { MemoryCache } from './cache';
import { searchViaTikwm } from './tikwm-search';
import type { DB } from './studio-store';
import { dailyGrowth } from './metrics';
import type { DiscoveryData } from '../lib/discovery';
export type Settings = Env & {
  DB: DB;
  PB_ACCESS_CODE?: string;
  PB_SESSION_SECRET?: string;
  PB_PER_MINUTE?: string;
  PB_SESSION_LIMIT?: string;
  PB_GLOBAL_DAILY_LIMIT?: string;
  PB_PAID_DAILY_LIMIT?: string;
};
const cache = new MemoryCache();
const noStore = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { ...noStore, ...headers } });
class Denied extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const offline = () => new Denied(503, '体验站安全配置暂不可用，已暂停外部调用。');
const quota = () => new Denied(429, '体验次数已达上限，请稍后再试。');
function limit(value: string | undefined, fallback: number) {
  if (!value) return fallback;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0 || n > 1000000) throw offline();
  return n;
}
// Atomic across Worker isolates. A missing database must never disable the budget.
export function d1Counter(db: DB) {
  return async (key: string, ttl: number) => {
    const row = await db
      .prepare(
        'INSERT INTO pb_quota(bucket,hits,expires_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 RETURNING hits',
      )
      .bind(key, Math.floor(Date.now() / 1000) + ttl)
      .first();
    if (!Number.isSafeInteger(row?.hits) || row.hits < 1) throw offline();
    return row.hits as number;
  };
}
export async function recordViews(data: DiscoveryData, db: DB) {
  const rows = data.posts
    .filter(
      (p) => Number.isSafeInteger(p.viewCount) && p.viewCount! >= 0 && Number.isSafeInteger(p.metricsAt),
    )
    .map((p) => [p.id, p.metricsAt, p.viewCount, p.metricsSource || 'provider']);
  if (!rows.length) return;
  const encoded = JSON.stringify(rows);
  await db
    .prepare(
      `INSERT OR IGNORE INTO metrics(video_id,collected_at,views,source) SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),json_extract(value,'$[3]') FROM json_each(?)`,
    )
    .bind(encoded)
    .run();
  const history = await db
    .prepare(
      `SELECT video_id,views,source,collected_at AS collectedAt FROM metrics WHERE video_id IN (SELECT json_extract(value,'$[0]') FROM json_each(?)) AND collected_at BETWEEN ? AND ?`,
    )
    .bind(encoded, Date.now() - 27 * 3600000, Date.now() - 22 * 3600000)
    .all();
  for (const post of data.posts) {
    if (post.viewCount === undefined || !post.metricsAt) continue;
    const delta = dailyGrowth([
      { views: post.viewCount, collectedAt: post.metricsAt, source: post.metricsSource || 'provider' },
      ...history.results.filter((r: any) => r.video_id === post.id),
    ]);
    if (delta) Object.assign(post, { dailyGrowth: delta.value, growthFrom: delta.from, growthTo: delta.to });
  }
}
const hmac = (key: string, v: string) => createHmac('sha256', key).update(v).digest('hex');
const equal = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a, 'ascii'), Buffer.from(b, 'ascii'));
async function input(req: Request, max: number) {
  if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
    throw new Denied(415, '需要 JSON 请求。');
  const reader = req.body?.getReader();
  if (!reader) throw new Denied(400, '请求不能为空。');
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new Denied(413, '请求过长。');
    }
    chunks.push(value);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error();
    return body;
  } catch {
    throw new Denied(400, '请求格式无效。');
  }
}
export async function liveRequest(req: Request, env: Settings, send: typeof fetch = fetch) {
  try {
    const url = new URL(req.url),
      path = url.pathname,
      post = req.method === 'POST';
    const allowed = post
      ? ['/api/unlock', '/api/logout', '/api/search', '/api/analyze-trends', '/api/creation']
      : ['/api/session', '/api/status', '/api/media'];
    if (!allowed.includes(path) || !['GET', 'POST'].includes(req.method))
      return json({ error: '接口未开放。' }, 404);
    const local = url.protocol === 'http:' && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(url.host);
    if (post && req.headers.get('origin') !== (local ? 'http://' : 'https://') + url.host)
      return json({ error: '请求来源不符。' }, 403);
    const attrs = '; HttpOnly; Path=/; SameSite=Strict' + (local ? '' : '; Secure');
    if (path === '/api/logout')
      return json({ ok: true }, 200, { 'Set-Cookie': 'pb_access=; Max-Age=0' + attrs });
    const code = env.PB_ACCESS_CODE,
      secret = env.PB_SESSION_SECRET;
    if (!code || code.length < 12 || code.length > 128 || !secret || secret.length < 32 || secret === code)
      throw offline();
    const count = d1Counter(env.DB);
    const now = Math.floor(Date.now() / 1000),
      minute = Math.floor(now / 60),
      day = Math.floor(now / 86400);
    const address = hmac(secret, req.headers.get('cf-connecting-ip') || 'shared').slice(0, 24);
    const sign = (claim: string) => hmac(secret, code + '|' + claim);
    async function check(key: string, max: number, ttl = 120) {
      let hits;
      try {
        hits = await count('pb:v1:' + key, ttl);
      } catch {
        throw offline();
      }
      if (hits > max) throw quota();
    }
    if (path === '/api/unlock') {
      await check('unlock:' + minute + ':' + address, 5);
      const body = await input(req, 1024);
      if (typeof body.code !== 'string' || !equal(hmac(secret, body.code), hmac(secret, code)))
        throw new Denied(401, '体验码不正确。');
      const claim = now + 3600 + '.' + randomUUID();
      return json({ ok: true }, 200, {
        'Set-Cookie': 'pb_access=' + claim + '.' + sign(claim) + '; Max-Age=3600' + attrs,
      });
    }
    const token = req.headers
      .get('cookie')
      ?.match(/(?:^|;\s*)pb_access=(\d{10})\.([a-f0-9-]{36})\.([a-f0-9]{64})(?:;|$)/);
    if (!token || +token[1] <= now || !equal(token[3], sign(token[1] + '.' + token[2])))
      throw new Denied(401, '请输入有效体验码。');
    if (path === '/api/session') return json({ ok: true });
    if (post) {
      await check('ip:' + minute + ':' + address, limit(env.PB_PER_MINUTE, 8));
      await check('pass:' + token[2], limit(env.PB_SESSION_LIMIT, 20), 7200);
    } else await check('read:' + minute + ':' + address, 180);
    const body = post ? await input(req, path === '/api/analyze-trends' ? 64000 : 32000) : undefined;
    if (path === '/api/search') {
      body.platform = 'TikTok';
      body.limit = [100, 200, 300].includes(body.limit) ? body.limit : 100;
    }
    const paidCap = limit(env.PB_PAID_DAILY_LIMIT, 40),
      allCap = limit(env.PB_GLOBAL_DAILY_LIMIT, 1000);
    const deadline = AbortSignal.timeout(105000);
    let stopped: Denied | undefined;
    const outbound: typeof fetch = async (target, opts) => {
      if (stopped) throw stopped;
      const u = new URL(target instanceof Request ? target.url : String(target));
      if (u.protocol !== 'https:' || u.username || u.password) throw offline();
      const paid = u.hostname === 'api.tavily.com' || u.pathname.endsWith('/chat/completions');
      try {
        await check('all:' + day, allCap, 172800);
        if (paid) await check('paid:' + day, paidCap, 172800);
      } catch (e) {
        stopped = e instanceof Denied ? e : offline();
        throw stopped;
      }
      return send(target, {
        ...opts,
        cache: 'no-store',
        redirect: opts?.redirect === 'manual' ? 'manual' : 'error',
        signal: AbortSignal.any([deadline, req.signal, ...(opts?.signal ? [opts.signal] : [])]),
      });
    };
    const settings: Env = {
      AI_API_KEY: env.AI_API_KEY,
      AI_BASE_URL: env.AI_BASE_URL,
      AI_MODEL: env.AI_MODEL,
      TAVILY_API_KEY: env.TAVILY_API_KEY,
      SEARCH_DAILY_LIMIT: env.SEARCH_DAILY_LIMIT,
      TIKTOK_API_URL: env.TIKTOK_API_URL?.startsWith('https://') ? env.TIKTOK_API_URL : undefined,
    };
    const api = createAPI({
      cache,
      fetcher: outbound,
      tikwmSearch: (q, terms, n) => searchViaTikwm(q, terms, n, outbound),
    });
    // Only a new request with known headers enters the local-compatible core.
    const clean = new Request(url, {
      method: req.method,
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': address },
      body: post ? JSON.stringify(body) : undefined,
    });
    const result = await api(clean, settings);
    if (stopped) throw stopped;
    if (path === '/api/media') {
      const type = result.headers.get('Content-Type') || '';
      if (!result.ok || !/^image\/(jpeg|png|webp|avif|gif)(;|$)/i.test(type))
        return json({ error: '图片暂不可用。' }, 415);
      return new Response(result.body, { headers: { ...noStore, 'Content-Type': type } });
    }
    const raw = await result.text();
    if (
      [code, secret, env.AI_API_KEY, env.TAVILY_API_KEY, env.TIKTOK_API_URL].some(
        (v) => v && (raw.includes(v) || raw.includes(JSON.stringify(v).slice(1, -1))),
      )
    )
      return json({ error: '服务返回了不可公开的字段。' }, 502);
    if (!result.ok && result.status >= 500)
      return json(
        {
          error:
            path === '/api/search'
              ? '暂时未能取得真实搜索结果，请稍后重试或查看静态案例。'
              : '生成服务暂不可用，请联系演示者。',
        },
        result.status,
      );
    if (path !== '/api/search' || !result.ok)
      return new Response(raw, {
        status: result.status,
        headers: { ...noStore, 'Content-Type': 'application/json' },
      });
    const data = JSON.parse(raw) as DiscoveryData;
    try {
      await recordViews(data, env.DB);
    } catch {
      data.warnings.push('本次未写入播放历史，暂无增量。');
    }
    return json(data);
  } catch (e) {
    const err = e instanceof Denied ? e : offline();
    return json({ error: err.message }, err.status, err.status === 429 ? { 'Retry-After': '60' } : {});
  }
}
