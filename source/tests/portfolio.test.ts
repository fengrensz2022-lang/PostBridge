import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { liveRequest, recordViews, type Settings } from '../server/live';
import type { DB } from '../server/studio-store';
import { cachedAnalysis, cachedDraft, examples, getSnapshot, recipe } from '../lib/portfolio';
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
    PB_ACCESS_CODE: secret(),
    PB_SESSION_SECRET: secret(),
    AI_API_KEY: secret(),
    AI_MODEL: 'contract',
    AI_BASE_URL: 'https://model.invalid',
  };
  let cookie = '';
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
          cookie,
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
  async function unlock() {
    const res = await request('unlock', { code: env.PB_ACCESS_CODE });
    assert.equal(res.status, 200);
    const header = res.headers.get('set-cookie')!;
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Max-Age=3600'])
      assert.ok(header.includes(flag));
    cookie = header.split(';')[0];
    assert.ok(!cookie.includes(env.PB_ACCESS_CODE!));
  }
  return { sql, env, request, unlock };
}

test('Demo separates archived URLs from indexed view samples and preserves evidence', () => {
  assert.equal(new Set(archive.posts.map((p) => p.url)).size, 59);
  assert.equal(examples.filter((e) => archive.posts.some((p) => p.url === e.url)).length, 1);
  const samples = selectTopSamples(examples);
  assert.equal(samples.length, 3);
  assert.equal(cachedAnalysis().formulas.length, 3);
  for (const t of cachedAnalysis().techniques)
    assert.ok(t.evidenceIds?.every((id) => examples.some((p) => p.id === id)));
});
test('10 playable source files and 14 shot recipe use existing assets', () => {
  const plan = editPlanSchema.parse(recipe.plan);
  assert.equal(plan.segments.length, 14);
  assert.equal(new Set(plan.segments.map((s) => s.assetId)).size, 9);
  for (const s of plan.segments) assert.ok(recipe.assets.some((a) => a.id === s.assetId));
  for (let i = 1; i <= 10; i++)
    assert.ok(statSync('public/case/clips/' + String(i).padStart(2, '0') + '.mp4').size > 0);
});
test('anonymous, cross-origin and non-public routes blocked; code rotation invalidates session', async () => {
  const f = fixture();
  assert.equal((await f.request('search', {})).status, 401);
  assert.equal((await f.request('unlock', {}, undefined, 'https://other.invalid')).status, 403);
  await f.unlock();
  assert.equal((await f.request('session')).status, 200);
  assert.equal((await f.request('studio/status')).status, 404);
  f.env.PB_ACCESS_CODE = secret();
  assert.equal((await f.request('session')).status, 401);
});
test('invalid security config or unavailable D1 fails closed', async () => {
  const f = fixture();
  f.env.PB_SESSION_SECRET = 'short';
  assert.equal((await f.request('unlock', {})).status, 503);
  f.env.PB_SESSION_SECRET = secret();
  f.sql.close();
  assert.equal((await f.request('unlock', {})).status, 503);
});
test('sixth unlock attempt blocked in one minute', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const f = fixture();
  for (let n = 0; n < 6; n++)
    assert.equal((await f.request('unlock', { code: 'bad' })).status, n === 5 ? 429 : 401);
});
test('ip, session and total caps each prevent outgoing requests', async () => {
  for (const key of ['PB_PER_MINUTE', 'PB_SESSION_LIMIT', 'PB_GLOBAL_DAILY_LIMIT'] as const) {
    const f = fixture();
    f.env[key] = '0';
    await f.unlock();
    let calls = 0;
    const res = await f.request('creation', brief, async () => {
      calls++;
      return model(cachedDraft('', []));
    });
    assert.equal(res.status, 429);
    assert.equal(calls, 0);
  }
});
test('Worker controls destination and credentials; paid budget spans sessions', async () => {
  const f = fixture();
  f.env.PB_PAID_DAILY_LIMIT = '1';
  await f.unlock();
  const sent: string[] = [];
  const provider: typeof fetch = async (url, init) => {
    sent.push(String(url), new Headers(init?.headers).get('authorization') || '');
    return model(cachedDraft('', []));
  };
  const res = await f.request('creation', brief, provider);
  assert.equal(res.status, 200);
  assert.ok(sent[0].startsWith('https://model.invalid/'));
  assert.ok(sent[1] === 'Bearer ' + f.env.AI_API_KEY);
  assert.ok(!(await res.text()).includes(f.env.AI_API_KEY!));
  await f.unlock();
  assert.equal((await f.request('creation', brief, provider)).status, 429);
  assert.equal(sent.length, 2);
});
test('trend contract and provider credential echo rejection', async () => {
  const f = fixture();
  await f.unlock();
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
  await f.unlock();
  const e = examples[0];
  const res = await f.request('search', { keyword: '螺蛳粉', terms: ['luosifen'], limit: 100 }, async () =>
    Response.json({
      code: 0,
      data: {
        videos: [
          { video_id: e.id, title: e.title, author: { unique_id: e.username }, play_count: e.viewCount },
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
