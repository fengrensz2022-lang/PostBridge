import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalStudioEnv } from '../scripts/local-studio-env';
import { createLocalTtsService } from '../scripts/local-tts';
import { studioAPI } from '../server/studio-api';
import { fileResponse } from '../server/studio-files';
import { segmentSchema, buildOneClickPlan, type Creation, type Asset } from '../lib/studio';

// Use four owned clips for legacy storage tests, never distribute third-party footage.
async function seedLocalFixtures(env:ReturnType<typeof createLocalStudioEnv>){
 for(const [i,name] of ['shot1_bowl','shot2_boil','shot3_wok','shot4_plated'].entries())
  await env.BUCKET!.put('demo/curated/'+name+'.mp4',readFileSync('public/case/clips/0'+(i+1)+'.mp4'),{httpMetadata:{contentType:'video/mp4'}});
}
function temp(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'pb-local-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
test('视频预览支持首段、尾段、末端截断及不可满足的范围', async (t) => {
  const env = createLocalStudioEnv(temp(t));
  const key = 'demo/curated/shot1_bowl.mp4';
  const bytes = readFileSync('public/case/clips/03.mp4');
  await env.BUCKET!.put(key,bytes,{httpMetadata:{contentType:'video/mp4'}});
  const get = (range: string) =>
    fileResponse(
      new Request('http://localhost/video', { headers: { range } }),
      env.BUCKET!,
      key,
      'video/mp4',
    );
  for (const [range, start, end] of [
    ['bytes=0-31', 0, 32],
    ['bytes=-128', bytes.length - 128, bytes.length],
    [`bytes=${bytes.length - 5}-${bytes.length + 30}`, bytes.length - 5, bytes.length],
  ] as const) {
    const r = await get(range);
    assert.equal(r.status, 206);
    assert.equal(r.headers.get('content-range'), `bytes ${start}-${end - 1}/${bytes.length}`);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), bytes.subarray(start, end));
  }
  for (const range of ['bytes=-0', 'bytes=-', 'bytes=5-2', `bytes=${bytes.length}-`]) {
    const r = await get(range);
    assert.equal(r.status, 416);
    assert.equal(r.headers.get('content-range'), 'bytes */' + bytes.length);
  }
});
test('本地索引损坏时保留原始文件', (t) => {
  const path = temp(t),
    db = join(path, 'db.json');
  writeFileSync(db, '{"creations":');
  assert.throws(() => createLocalStudioEnv(path), /停止写入/);
  assert.equal(readFileSync(db, 'utf8'), '{"creations":');
});
test('拒绝空口播、纯中文和超长口播，不发出合成请求', async (t) => {
  const tts = createLocalTtsService(temp(t));
  for (const text of ['', '米粉！', 'a'.repeat(2401)]) assert.equal((await tts.generate({ text })).ok, false);
});
test('短镜头边界校验与超短素材排除', () => {
  const asset: Asset = {
    id: crypto.randomUUID(),
    type: 'video/mp4',
    name: 'shot.mp4',
    size: 1,
    duration: 0.4,
  };
  const c: Creation = { id: crypto.randomUUID(), topic: '螺蛳粉', references: [] };
  const segment = { assetId: asset.id, shotId: '1', caption: 'Rice noodles', start: 1, end: 1.2 };
  assert.ok(segmentSchema.safeParse(segment).success);
  assert.ok(!segmentSchema.safeParse({ ...segment, end: 1.1 }).success);
  assert.throws(() => buildOneClickPlan(c, [asset]), /素材检测/);
});
test('真实示例载入幂等，保留口播修改，删除素材同步更新计划，重启可恢复', async (t) => {
  const path = temp(t);
  let env = createLocalStudioEnv(path);
  await seedLocalFixtures(env);
  const cookie = 'pb_session=' + crypto.randomUUID().replaceAll('-', '').repeat(2);
  async function call(route: string, method = 'POST', payload?: unknown) {
    const r = await studioAPI(
      new Request('http://localhost/api/studio/creations' + route, {
        method,
        headers: { cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
      env,
    );
    const data = await r.json();
    assert.ok(r.ok, JSON.stringify(data).slice(0, 120));
    return data;
  }
  const root = '/' + (await call('', 'POST', { topic: '螺蛳粉', references: [] })).id;
  const first = await call(root + '/load-web-clips');
  assert.equal(first.assets.length, 4);
  assert.deepEqual(
    (await call(root + '/load-web-clips')).assets.map((a: Asset) => a.id).sort(),
    first.assets.map((a: Asset) => a.id).sort(),
  );
  const result = await call(root + '/one-click', 'POST', { voiceover: { text: 'Slurp the noodles!' } });
  assert.equal(result.queued, false);
  assert.equal(result.plan.voiceover.text, 'Slurp the noodles!');
  assert.equal(result.plan.segments.length, 4);
  for (const s of result.plan.segments) {
    assert.match(s.caption, /[a-z]/i);
    assert.doesNotMatch(s.caption, /\p{Script=Han}/u);
  }
  await call(root + '/assets/' + first.assets[0].id, 'DELETE');
  env = createLocalStudioEnv(path);
  const saved = await call(root, 'GET');
  assert.equal(saved.assets.length, 3);
  assert.equal(saved.plan.segments.length, 3);
  assert.equal(saved.plan.voiceover, undefined);
});

test('预编排使用传入的独立口播，关闭配音仍保留字幕和已保存方案', async (t) => {
  const env = createLocalStudioEnv(temp(t));
  await seedLocalFixtures(env);
  const cookie = 'pb_session=' + crypto.randomUUID().replaceAll('-', '').repeat(2);
  async function call(route: string, payload?: unknown) {
    const r = await studioAPI(
      new Request('http://localhost/api/studio/creations' + route, {
        method: payload ? 'POST' : 'GET',
        headers: { cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
      env,
    );
    assert.ok(r.ok);
    return r.json();
  }
  const root = '/' + (await call('', { topic: '螺蛳粉' })).id;
  await call(root + '/load-web-clips', {});
  const text = 'Watch the broth. Take a bite!';
  const result = await call(root + '/one-click', { style: 'tiktok', voiceover: { text } });
  assert.equal(result.plan.voiceover.text, text);
  const check = await call(root + '/one-click', {
    style: 'tiktok',
    script: 'One bite.',
    voiceover: null,
    previewOnly: true,
  });
  assert.equal(check.queued, false);
  assert.equal(check.plan.voiceover, undefined);
  assert.equal(check.plan.segments[0].caption, 'One bite.');
  assert.deepEqual((await call(root)).plan, result.plan);
});

test('大量检测记录不能挤掉正在处理的任务和最近一次成片', async (t) => {
  const { jobsFor } = await import('../server/studio-store');
  const db = createLocalStudioEnv(temp(t)).DB!;
  for (let i = 0; i < 45; i++) {
    const kind = i < 2 ? 'render' : 'inspect';
    await db
      .prepare(
        'INSERT OR REPLACE INTO studio_jobs(id,creation_id,owner,status,data,updated_at) VALUES(?,?,?,?,?,?)',
      )
      .bind(String(i), 'project', 'owner', i === 1 ? 'running' : 'completed', JSON.stringify({ kind }), i)
      .run();
  }
  const jobs = await jobsFor(db, 'project', 'owner');
  assert.equal(jobs.length, 40);
  assert.equal(jobs[0].id, '44');
  assert.deepEqual(
    jobs.filter((j) => j.kind === 'render').map((j) => j.id),
    ['1', '0'],
  );
  assert.deepEqual(await jobsFor(db, 'project', 'someone else'), []);
});

test('空项目不会自动导入素材，老片模式只接收单条本地视频', async (t) => {
  const env = createLocalStudioEnv(temp(t));
  const cookie = 'pb_session=' + crypto.randomUUID().replaceAll('-', '').repeat(2);
  const send = (path: string, body: BodyInit, type = 'application/json') =>
    studioAPI(
      new Request('http://localhost/api/studio/creations' + path, {
        method: 'POST',
        headers: { cookie, 'Content-Type': type },
        body,
      }),
      env,
    );
  const project = await (await send('', JSON.stringify({ topic: '老片出海', recut: true }))).json();
  assert.equal(project.recut, true);
  const path = '/' + project.id;
  assert.equal((await send(path + '/one-click', '{}')).status, 400);
  assert.equal((await send(path + '/load-web-clips', '{}')).status, 400);
  assert.ok((await send(path + '/assets', new Uint8Array([1]), 'video/mp4')).ok);
  assert.equal((await send(path + '/assets', new Uint8Array([2]), 'video/mp4')).status, 400);
});
