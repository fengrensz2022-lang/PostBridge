import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { liveRequest, recordViews, type Settings } from '../server/live';
import type { DB } from '../server/studio-store';
import { cachedAnalysis, cachedDraft, examples, getSnapshot, recipe, snapshot } from '../lib/portfolio';
import { selectTopSamples } from '../lib/trend-playbook';
import { emptyBrief } from '../lib/creation';
import { editPlanSchema } from '../lib/studio';
import archive from '../public/case/search-archive.json';
import { localSettings } from '../scripts/local-settings';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalStudioEnv } from '../scripts/local-studio-env';
import { importLuosifen } from '../scripts/local-luosifen';

const origin = 'https://portfolio.invalid';
const brief = { ...emptyBrief, topic: '螺蛳粉', content: '螺蛳粉', useCase: 'TikTok', references: [] };
const secret = () => randomBytes(24).toString('hex');
const model = (output: unknown) =>
  Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(output) } }] });
function fixture() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync('cloudflare/migrations/0001_portfolio.sql', 'utf8'));
  const db = {
    prepare(q: string) {
      const st = sql.prepare(q);
      return {
        bind(...v: (number | string)[]) {
          return {
            first: async () => st.get(...v),
            run: async () => st.run(...v),
            all: async () => ({ results: st.all(...v) }),
          };
        },
      };
    },
  } as unknown as DB;
  const env: Settings = {
    DB: db,
    PB_SESSION_SECRET: secret(),
    AI_API_KEY: secret(),
    AI_MODEL: 'contract',
    AI_BASE_URL: 'https://model.invalid',
  };
  function request(
    path: string,
    body?: unknown,
    upstream: typeof fetch = async () => {
      throw Error('No network in tests');
    },
    from = origin,
  ) {
    return liveRequest(
      new Request(origin + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          origin: from,
          'cf-connecting-ip': '192.0.2.1',
          'content-type': 'application/json',
          'X-PB-AI-Base-URL': 'https://client.invalid',
          'X-PB-AI-Key': 'client-override',
        },
        body: JSON.stringify(body),
      }),
      env,
      upstream,
    );
  }
  return { sql, env, request };
}

test('Demo preserves 100 unique posts and ties analysis to the ten highest counts', () => {
  assert.equal(new Set(archive.posts.map(p => p.url)).size, 59);
  assert.equal(examples.length, 100);
  assert.equal(new Set(examples.map(p => p.id)).size, 100);
  for (const p of examples) {
    const id = p.id.split(':')[1];
    assert.equal(p.url, 'https://www.tiktok.com/@' + p.username + '/video/' + id);
    assert.equal(p.metricsSource, p.url);
    assert.ok(Number.isSafeInteger(p.viewCount) && p.viewCount! >= 0);
    assert.ok(Number.isFinite(Date.parse(p.fetchedAt)));
    assert.equal(p.thumbnail, 'covers/' + id + '.jpg');
    assert.ok(statSync('public/case/' + p.thumbnail).size > 0);
  }
  const samples = selectTopSamples(examples);
  const analysis = cachedAnalysis();
  assert.equal(analysis.sampleCount, 10);
  assert.deepEqual(analysis.techniques.map(t=>t.evidenceIds.length),[5,6,6,4]);
  assert.deepEqual(samples.map(s => s.id), snapshot.posts.map(id => 'TikTok:' + id));
  assert.equal(analysis.topViews, Math.max(...examples.map(p => p.viewCount!)));
  for (const t of analysis.techniques) {
    assert.ok(t.evidenceIds.length && t.evidenceIds.every(id => samples.some(p => p.id === id)));
    assert.equal(t.hitRate, t.evidenceIds.length * 10);
  }
  for (const f of analysis.formulas) {
    const draft = cachedDraft(f.title, examples.slice(0,3));
    assert.equal(draft.insights.length, 6);
    assert.ok(draft.insights.every(i => i.analysis.length >= 45 && i.recommendation.length >= 25));
    assert.ok(draft.insights.some(i => i.basis === 'reference'));
    assert.equal(draft.culturalGlossary?.length, 4);
    assert.equal(draft.hookAlternatives?.length, 3);
  }
});
test('10 playable source files and 14 shot recipe use existing assets', () => {
  const plan = editPlanSchema.parse(recipe.plan);
  assert.equal(plan.segments.length, 14);
  assert.equal(new Set(plan.segments.map((s) => s.assetId)).size, 9);
  for (const s of plan.segments) assert.ok(recipe.assets.some((a) => a.id === s.assetId));
  for (let i = 1; i <= 10; i++)
    assert.ok(statSync('public/case/clips/' + String(i).padStart(2, '0') + '.mp4').size > 0);
});
test('Live is public, without session endpoints or cross-origin writes', async () => {
  const f = fixture();
  const status = await f.request('status');
  assert.equal(status.status, 200);
  assert.equal(status.headers.has('set-cookie'), false);
  assert.equal((await f.request('search', {}, undefined, 'https://other.invalid')).status, 403);
  for (const path of ['session', 'studio/status', 'local-settings', 'unlock', 'logout'])
    assert.equal((await f.request(path, ['unlock','logout'].includes(path) ? {} : undefined)).status, 404);
});
test('invalid security config or unavailable D1 fails closed', async () => {
  const f = fixture();
  f.env.PB_SESSION_SECRET = 'short';
  assert.equal((await f.request('status')).status, 503);
  f.env.PB_SESSION_SECRET = secret();
  f.sql.close();
  assert.equal((await f.request('status')).status, 503);
});
test('ip and total caps each prevent outgoing requests', async () => {
  for (const key of ['PB_PER_MINUTE', 'PB_GLOBAL_DAILY_LIMIT'] as const) {
    const f = fixture();
    f.env[key] = '0';
    let calls = 0;
    const res = await f.request('creation', brief, async () => {
      calls++;
      return model(cachedDraft('', []));
    });
    assert.equal(res.status, 429);
    assert.equal(calls, 0);
  }
});
test('Worker controls destination and credentials; paid budget spans requests', async () => {
  const f = fixture();
  f.env.PB_PAID_DAILY_LIMIT = '1';
  const sent: string[] = [];
  const provider: typeof fetch = async (url, init) => {
    assert.equal(init?.redirect,'manual');
    sent.push(String(url), new Headers(init?.headers).get('authorization') || '');
    return model(cachedDraft('', []));
  };
  const res = await f.request('creation', brief, provider);
  assert.equal(res.status, 200);
  assert.ok(sent[0].startsWith('https://model.invalid/'));
  assert.ok(sent[1] === 'Bearer ' + f.env.AI_API_KEY);
  assert.ok(!(await res.text()).includes(f.env.AI_API_KEY!));
  assert.equal((await f.request('creation', brief, provider)).status, 429);
  assert.equal(sent.length, 2);
});
test('trend contract and provider credential echo rejection', async () => {
  const f = fixture();
  const res = await f.request(
    'analyze-trends',
    { keyword: '螺蛳粉', samples: selectTopSamples(examples) },
    async () => model(cachedAnalysis()),
  );
  assert.equal(res.status, 200);
  const draft = structuredClone(cachedDraft('', []));
  draft.copy.caption.target = f.env.AI_API_KEY!;
  const leak = await f.request('creation', brief, async () => model(draft));
  assert.equal(leak.status, 502);
  assert.ok(!(await leak.text()).includes(f.env.AI_API_KEY!));
});
test('TikWM response contract through Live writes observed metrics', async () => {
  const f = fixture();
  const e = examples[0];
  const res = await f.request('search', { keyword: '螺蛳粉', terms: ['luosifen'], limit: 100 }, async () =>
    Response.json({
      code: 0,
      data: {
        videos: [
          { video_id: e.id.split(':')[1], title: e.title, author: { unique_id: e.username }, play_count: e.viewCount },
        ],
        hasMore: false,
      },
    }),
  );
  assert.equal(res.status, 200);
  assert.equal((await res.json()).posts[0].viewCount, e.viewCount);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM metrics').get()?.n, 1);
});
test('D1 metrics skip missing counts and require comparable prior observations', async () => {
  const f = fixture();
  const data = getSnapshot();
  const now = Date.now();
  data.posts = [
    { ...examples[0], metricsAt: now - 86400000 },
    { ...examples[1], viewCount: undefined, metricsAt: now },
  ];
  await recordViews(data, f.env.DB);
  await recordViews(data, f.env.DB);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM metrics').get()?.n, 1);
  assert.equal(data.posts[0].dailyGrowth, undefined);
  data.posts[0].metricsAt = now;
  await recordViews(data, f.env.DB);
  assert.equal(data.posts[0].dailyGrowth, 0);
});

test('local settings persist in Node memory, support reset and never return keys', async () => {
  const cfg = localSettings({}, '3030'),
    origin = 'http://localhost:3030';
  const save = (settings: unknown, source = origin) =>
    cfg.configure(
      new Request(origin + '/api/local-settings', {
        method: 'POST',
        headers: { origin: source, 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings }),
      }),
    );
  const settings = {
    aiKey: secret(),
    tavilyKey: secret(),
    aiBaseUrl: 'https://model.invalid',
    aiModel: 'test',
    tiktokApiUrl: '',
  };
  assert.equal((await save(settings, 'https://untrusted.invalid')).status, 403);
  assert.equal((await save(settings)).status, 200);
  assert.ok(cfg.env().AI_API_KEY === settings.aiKey);
  const info = await (await cfg.configure(new Request(origin + '/api/local-settings'))).text();
  assert.ok(!info.includes(settings.aiKey) && !info.includes(settings.tavilyKey));
  assert.equal((await save({ ...settings, aiKey: '', aiBaseUrl: 'https://other.invalid' })).status, 400);
  await save(null);
  assert.ok(!cfg.env().AI_API_KEY);
});

test('local project import populates ten videos with matching frames in a disposable store', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-case-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = createLocalStudioEnv(dir);
  const result = await importLuosifen(env.DB!, env.BUCKET!, 'local-test');
  assert.equal(result.plan?.segments.length, 14);
  const { readdirSync } = await import('node:fs');
  const files = readdirSync(join(dir, 'bucket'), { recursive: true, encoding: 'utf8' });
  const frames = files.filter((f) => f.endsWith('.jpg'));
  assert.equal(frames.length, 10);
  for (const frame of frames) {
    const path=join(dir,'bucket',frame);
    assert.equal(readFileSync(path).readUInt16BE(),0xffd8);
    assert.equal(readFileSync(path.slice(0,-4)).toString('ascii',4,8),'ftyp');
  }
});

test('four tracks survive edit, storage and export across three angles', async () => {
  const { subtitles, localPlan } = await import('../lib/shot-plan');
  const { parseCreationResult } = await import('../lib/creation');
  for(const mode of ['subtitles','chinese','english','asmr'] as const) {
    for (const formula of snapshot.analysis.formulas) {
      const draft=cachedDraft(formula.title,examples.slice(0,2),mode);
      const restored=parseCreationResult(JSON.parse(JSON.stringify(draft)),examples);
      const shots=restored.filming.shots;
      assert.equal(shots.length,7);
      assert.ok(shots.every(s=>s.label && s.purpose));
      assert.ok(shots.every(s=>s.sourceQuote && s.sourceId && s.transition && s.camera && s.scale && s.rationale));
      assert.equal(shots.at(-1)?.timing.split('–')[1],formula.duration);
      assert.equal(!!subtitles(shots), mode==='subtitles'||mode==='chinese');
      assert.equal(shots.some(s=>s.voice),mode==='chinese'||mode==='english');
      assert.equal(shots.some(s=>s.subtitle),mode==='subtitles'||mode==='chinese');
      if(mode==='asmr')assert.deepEqual(draft.copy.narration,{target:'',zh:''});
    }
    const local=localPlan({...brief,creationMode:mode},examples.slice(0,1));
    assert.equal(parseCreationResult(local,examples).filming.shots.length,7);
    const f=fixture();
    const res=await f.request('creation',{...brief,creationMode:mode},async()=>model(local));
    assert.equal(res.status,200);
    assert.equal((await res.json()).result.creationMode,mode);
  }
});
test('public fallback validates topic and video id and never reuses example posts',async()=>{
  const {publicSearch}=await import('../server/public-search');
  const fake:typeof fetch=async(target)=>{
    const u=new URL(String(target));
    if(u.hostname==='www.bing.com') return new Response('');
    const id=u.pathname.split('/').pop();
    const itemStruct={id,desc:'luosifen',author:{uniqueId:'test'},stats:{playCount:123}};
    const data={__DEFAULT_SCOPE__:{'webapp.video-detail':{itemInfo:{itemStruct}}}};
    return new Response('<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">'+JSON.stringify(data)+'</script>');
  };
  assert.equal(await publicSearch('火锅',[],fake),null);
  const data=await publicSearch('螺蛳粉',[],fake);
  assert.ok(data?.posts.length && data.posts.every(p=>p.viewCount===123));
  assert.ok(data.diagnostics.hasMore);
  const more=await publicSearch('螺蛳粉',[],fake,data.diagnostics.checkedIds);
  assert.ok(more?.posts.length && more.posts.every(p=>!data.posts.some(r=>r.id===p.id)));
  assert.equal(await publicSearch('螺蛳粉',[],async()=>new Response('',{status:403})),null);
  const verify=await publicSearch('单测菜',[],async target=>{
    const url=new URL(String(target));
    if(url.hostname==='www.bing.com')return new Response('ourl="https://www.tiktok.com/@fixture/video/7350856994200390958" alt="单测菜"');
    if(url.hostname==='www.tikwm.com')return Response.json({code:0,data:{id:'7350856994200390958',title:'单测菜',author:{unique_id:'fixture'},play_count:123}});
    return new Response('<html></html>');
  });
  assert.equal(verify?.posts[0].viewCount,123);
});
test('no lifetime visitor counter, security burst resets and daily caps are explicit',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const f=fixture();
  for(let minute=0;minute<3;minute++){
    for(let hit=0;hit<8;hit++)assert.equal((await f.request('creation',brief,async()=>model(cachedDraft('',[])))).status,200);
    const blocked=await f.request('creation',brief);
    assert.equal(blocked.status,429);
    assert.match((await blocked.json()).error,/短时间/);
    t.mock.timers.tick(60000);
  }
  f.env.PB_GLOBAL_DAILY_LIMIT='0';
  const daily=await f.request('creation',brief);
  assert.equal(daily.status,429);
  assert.match((await daily.json()).error,/全站/);
});

test('Pages preflight and DeepSeek-only production configuration',async()=>{
  const f=fixture();
  const from='https://fengrensz2022-lang.github.io';
  delete f.env.PB_SESSION_SECRET;
  delete f.env.AI_API_KEY;
  f.env.DEEPSEEK_API_KEY=secret();
  const preflight=(origin:string,headers='content-type')=>liveRequest(new Request('https://portfolio.invalid/api/creation',{
    method:'OPTIONS',headers:{origin,'access-control-request-method':'POST','access-control-request-headers':headers}
  }),f.env);
  assert.equal((await preflight(from)).status,204);
  assert.equal((await preflight(from+'.invalid')).status,403);
  assert.equal((await preflight(from,'x-pb-ai-key')).status,403);
  const status=await f.request('status',undefined,undefined,from);
  assert.equal(status.headers.get('access-control-allow-origin'),from);
  assert.equal((await status.json()).creation,true);
  let authorized=false;
  const r=await f.request('creation',brief,async(_,opts)=>{
    authorized=new Headers(opts?.headers).get('authorization')==='Bearer '+f.env.DEEPSEEK_API_KEY;
    return model(cachedDraft('',[]));
  },from);
  assert.equal(authorized,true);
  assert.equal(r.status,200);
  assert.equal(r.headers.get('access-control-allow-origin'),from);
  assert.ok(!(await r.text()).includes(f.env.DEEPSEEK_API_KEY));
  f.env.PB_PAID_DAILY_LIMIT='1';
  const id=crypto.randomUUID();
  const blocked=await f.request('direct',{topic:'螺蛳粉',music:false,recut:true,clips:[{id,duration:10,moments:[]}]},undefined,from);
  assert.equal(blocked.status,429);
  assert.equal(blocked.headers.get('access-control-allow-origin'),from);
  assert.ok(blocked.headers.get('retry-after'));
});

test('shot matching accepts descriptions, validates clip bounds and consumes the shared budget',async()=>{
  const f=fixture(),id=crypto.randomUUID();
  f.env.PB_PAID_DAILY_LIMIT='2';
  const info={topic:'螺蛳粉',music:false,recut:false,match:true,
    storyboard:[{action:'夹米粉',timing:'0–2s',audio:'原声'}],
    clips:[{id,duration:3,moments:[],description:'夹起米粉',frame:'must not forward'}]};
  let sent='';
  const upstream=(end:number):typeof fetch=>async(_,opts)=>{
    sent=String(opts?.body);
    return model({segments:[{shotId:'1',assetId:id,start:0,end,caption:'Rice noodles'}]});
  };
  const r=await f.request('direct',info,upstream(2));
  assert.equal(r.status,200);
  assert.equal((await r.json()).plan.segments[0].assetId,id);
  assert.ok(sent.includes('夹起米粉')&&!sent.includes('must not forward'));
  assert.equal((await f.request('direct',info,upstream(4))).status,502);
  assert.equal((await f.request('direct',info,upstream(2))).status,429);
});
