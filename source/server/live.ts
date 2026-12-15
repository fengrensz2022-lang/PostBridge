import { z } from 'zod';
import { matchAssets } from './studio-agent';
import { direct } from './director';
import { createHmac } from 'node:crypto';
import { createAPI, type Env } from './api';
import { isAllowedSelfHostedUrl } from './selfhosted-tiktok';
import { publicSearch } from './public-search';
import { MemoryCache, digest } from './cache';
import { searchViaTikwm } from './tikwm-search';
import type { DB } from './studio-store';
import { dailyGrowth } from './metrics';
import type { DiscoveryData } from '../lib/discovery';
export type Settings = Env & {
  DB: DB;
  DEEPSEEK_API_KEY?: string;
  PB_SESSION_SECRET?: string;
  PB_PER_MINUTE?: string;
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
    public retryAfter = 60,
  ) {
    super(message);
  }
}
const offline = () => new Denied(503, '体验站安全配置暂不可用，已暂停外部调用。');
const fallbackCache = new MemoryCache();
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
const pages = 'https://fengrensz2022-lang.github.io';
const writePaths = ['/api/search','/api/analyze-trends','/api/creation','/api/direct'];
const readPaths = ['/api/status','/api/media'];
const directorInput = z.object({
  match:z.boolean().optional(),
  storyboard:z.array(z.object({timing:z.string().max(100),action:z.string().max(700),audio:z.string().max(500)})).max(8).optional(),
  topic:z.string().max(120),recut:z.boolean(),music:z.boolean(),script:z.string().max(2400).optional(),
  clips:z.array(z.object({
    id:z.string().uuid(),duration:z.number().min(0.6).max(600),
    description:z.string().max(650).optional(),
    moments:z.array(z.object({t:z.number().min(0).max(600),score:z.number().min(0).max(3),
      x:z.number().min(0).max(1),y:z.number().min(0).max(1),face:z.number().min(0).max(1)})).max(24)
  })).min(1).max(20)
});

// Long cold starts and model responses can outlast a proxy's idle timeout.
// Opt-in clients parse a single JSON document, including the final error field.
async function waitForJson(task:Promise<Response>) {
  let timer:ReturnType<typeof setTimeout> | undefined;
  const fast=await Promise.race([task,new Promise<null>(resolve=>{
    timer=setTimeout(()=>resolve(null),12000);
  })]);
  clearTimeout(timer);
  if(fast)return fast;
  const encoder=new TextEncoder();
  const padding=encoder.encode(' '.repeat(2048)+'\n');
  let beat:ReturnType<typeof setInterval>;
  let cancelled=false;
  const body=new ReadableStream<Uint8Array>({
    async start(controller){
      controller.enqueue(padding);
      beat=setInterval(()=>controller.enqueue(padding),12000);
      try{
        const result=await task;
        const text=await result.text();
        if(!cancelled)controller.enqueue(encoder.encode(text));
      }catch{
        if(!cancelled)controller.enqueue(encoder.encode(JSON.stringify({error:'服务连接中断，请稍后重试。'})));
      }finally{
        clearInterval(beat);
        if(!cancelled)controller.close();
      }
    },
    cancel(){cancelled=true;clearInterval(beat);}
  });
  return new Response(body,{headers:{...noStore,'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':'private, no-store, no-transform'}});
}

export async function liveRequest(req: Request, env: Settings, send: typeof fetch = fetch) {
  const url=new URL(req.url);
  const origin=req.headers.get('Origin');
  const cross=origin===pages;
  const cors = { 'Access-Control-Allow-Origin': pages, 'Vary':'Origin', 'Access-Control-Expose-Headers':'Retry-After' };
  if(req.method==='OPTIONS'){
    const method=req.headers.get('access-control-request-method');
    const allowed=method==='POST'?writePaths:method==='GET'?readPaths:[];
    const headers=req.headers.get('access-control-request-headers');
    if(!cross || !allowed.includes(url.pathname) || (headers && headers.split(',').some(h=>h.trim().toLowerCase()!=='content-type')))
      return json({error:'请求来源或方法不符。'},403);
    return new Response(null,{status:204,headers:{...cors,'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'600'}});
  }
  if(origin && origin!==url.origin && !cross) return json({error:'请求来源不符。'},403);
  const task=serve(req,env,send);
  const wait=req.method==='POST' && url.searchParams.get('wait')==='1' &&
    (url.pathname==='/api/search'||url.pathname==='/api/creation');
  const response=await (wait?waitForJson(task):task);
  if(cross) for(const [key,value] of Object.entries(cors)) response.headers.set(key,value);
  else response.headers.set('Vary','Origin');
  return response;
}

async function serve(req: Request, env: Settings, send: typeof fetch) {
  try {
    const url = new URL(req.url),
      path = url.pathname,
      post = req.method === 'POST';
    const allowed = post ? writePaths : readPaths;
    if (!allowed.includes(path) || !['GET', 'POST'].includes(req.method))
      return json({ error: '接口未开放。' }, 404);
    const local = url.protocol === 'http:' && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(url.host);
    if (post && req.headers.get('origin') !== pages && req.headers.get('origin') !== (local ? 'http://' : 'https://') + url.host)
      return json({ error: '请求来源不符。' }, 403);
    const aiKey=env.DEEPSEEK_API_KEY || env.AI_API_KEY;
    // A dedicated purpose label keeps IP bucket identifiers separate from upstream authentication.
    const signingKey=env.TAVILY_API_KEY || aiKey;
    const secret = env.PB_SESSION_SECRET ?? (signingKey && signingKey.length>=24
      ? hmac(signingKey,'postbridge:quota:v1') : undefined);
    if (!secret || secret.length < 32) throw offline();
    const count = d1Counter(env.DB);
    const now = Math.floor(Date.now() / 1000),
      minute = Math.floor(now / 60),
      day = Math.floor(now / 86400);
    const address = hmac(secret, req.headers.get('cf-connecting-ip') || 'shared').slice(0, 24);
    async function check(key: string, max: number, ttl = 120) {
      let hits;
      try {
        hits = await count('pb:v1:' + key, ttl);
      } catch {
        throw offline();
      }
      if (hits > max) {
        const daily = ttl === 172800;
        const message = key.startsWith('paid:') ? '全站今日付费预算已用完。' :
          daily ? '全站今日外部调用预算已用完。' : '短时间请求过多，请稍后再试。';
        throw new Denied(429, message, daily ? 86400 - now % 86400 : 60 - now % 60);
      }
    }
    if (post) {
      await check('ip:' + minute + ':' + address, limit(env.PB_PER_MINUTE, 8));
    } else await check('read:' + minute + ':' + address, 180);
    const body = post ? await input(req, path === '/api/analyze-trends' || path === '/api/direct' ? 64000 : 32000) : undefined;
    if (path === '/api/search') {
      if (body.checkedIds !== undefined && (!Array.isArray(body.checkedIds) || body.checkedIds.length > 500 ||
          !body.checkedIds.every((id:unknown)=>typeof id==='string' && /^\d{15,22}$/.test(id))))
        throw new Denied(400, '补充检索参数无效。');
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
        // Workers supports manual redirect handling. Never forward credentials to a redirect destination.
        redirect: 'manual',
        signal: AbortSignal.any([deadline, req.signal, ...(opts?.signal ? [opts.signal] : [])]),
      });
    };
    const upstream=env.TIKTOK_API_URL?.trim();
    if(path==='/api/search' && upstream && (!upstream.startsWith('https://') || !isAllowedSelfHostedUrl(upstream) || new URL(upstream).origin===url.origin))
      return json({error:'TikTok 服务需配置独立的 HTTPS API 地址。'},503);
    const settings: Env = {
      AI_API_KEY: aiKey,
      AI_BASE_URL: env.AI_BASE_URL,
      AI_MODEL: env.AI_MODEL,
      TAVILY_API_KEY: path==='/api/search' ? undefined : env.TAVILY_API_KEY,
      SEARCH_DAILY_LIMIT: env.SEARCH_DAILY_LIMIT,
      TIKTOK_API_URL: upstream?.startsWith('https://') ? upstream : undefined,
    };
    if (path==='/api/direct') {
      const parsed=directorInput.safeParse(body);
      if(!parsed.success) return json({error:'素材信息有误，请重新检测。'},400);
      const {topic,recut,music,script,clips,match,storyboard}=parsed.data;
      try {
        const creation={id:'web',topic,recut,references:[]};
        const assets=clips.map((c,i)=>({...c,size:1,name:String(i),type:'video/mp4',analysis:c.description}));
        const plan=match
          ? await matchAssets(creation,assets,settings,outbound,storyboard)
          : await direct(creation,assets,settings,{ai:true,music,script,fetcher:outbound});
        const data=JSON.stringify(plan);
        if([secret,aiKey,env.TAVILY_API_KEY].some(v=>v && data.includes(v))) throw offline();
        return json({plan});
      } catch {
        if(stopped) throw stopped;
        return json({error:'AI 未返回有效镜头，可关闭 AI 编排后使用本地选段。'},502);
      }
    }
    const key = !upstream && path === '/api/search' && typeof body.keyword === 'string' && body.keyword.trim()
      && body.keyword.length <= 120 && !body.supplement
      ? 'public:' + await digest(JSON.stringify([body.keyword.trim(), body.terms, body.limit, body.checkedIds])) : '';
    const recent = key && !body.bypassCache ? await fallbackCache.get<DiscoveryData>(key) : null;
    if (recent && Date.now() - Date.parse(recent.fetchedAt) < 600000)
      return json({ ...recent, cached: true });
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
    const result = key && body.checkedIds?.length ? new Response(null,{status:503}) : await api(clean, settings);
    if (stopped) throw stopped;
    if (path === '/api/media') {
      const type = result.headers.get('Content-Type') || '';
      if (!result.ok || !/^image\/(jpeg|png|webp|avif|gif)(;|$)/i.test(type))
        return json({ error: '图片暂不可用。' }, 415);
      return new Response(result.body, { headers: { ...noStore, 'Content-Type': type } });
    }
    const raw = await result.text();
    if (
      [secret, aiKey, env.AI_API_KEY, env.TAVILY_API_KEY, env.TIKTOK_API_URL].some(
        (v) => v && (raw.includes(v) || raw.includes(JSON.stringify(v).slice(1, -1))),
      )
    )
      return json({ error: '服务返回了不可公开的字段。' }, 502);
    if (key && (result.status >= 500 || (result.ok && !JSON.parse(raw).posts?.length))) {
      const recovered = await publicSearch(body.keyword.trim(), body.terms, outbound, body.checkedIds);
      if (stopped) throw stopped;
      if (recovered) {
        try { await recordViews(recovered, env.DB); } catch { recovered.warnings.push('未记录播放历史。'); }
        await fallbackCache.set(key, recovered);
        return json(recovered);
      }
    }
    if (!result.ok && (result.status>=500 || result.status===429)) {
      const status=result.status;
      const code=JSON.parse(raw).code;
      const retry=result.headers.get('Retry-After');
      const headers:Record<string,string>=retry?{'Retry-After':retry}:{};
      if(path==='/api/search' && upstream)
        return json({error:status===429?'视频源请求频繁，请稍后再试。':
          status===504?'视频源响应超时，请稍后重试。':status===503?'检索服务正在唤醒或暂不可用，请约一分钟后重试。':
          '视频源未返回可核验的相关原帖，请调整关键词或稍后再试。'},status,headers);
      if(path==='/api/creation')
        return json({error:status===429?'AI 服务请求频繁或额度不足，请稍后再试。':
          status===504?'AI 生成超时，草稿已保留，请稍后重试。':
          code==='validation'?'AI 返回的分镜或引用未通过校验，草稿已保留，请重新生成。':
          code==='balance'?'AI 服务额度不足，请联系站点管理员。':
          status===503||code==='auth'?'AI 服务配置或授权异常，请联系站点管理员。':
          'AI 服务暂时不可用，请稍后重试。'},status,headers);
    }
    if (!result.ok && result.status >= 500)
      return json(
        {
          error:
            path === '/api/search'
              ? '检索源暂未返回可核验的相关原帖。可修改关键词或稍后再试。'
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
    return json({ error: err.message }, err.status, err.status === 429 ? { 'Retry-After': String(err.retryAfter) } : {});
  }
}
