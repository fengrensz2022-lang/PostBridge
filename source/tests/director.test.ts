import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { direct } from '../server/director';
import { editPlanSchema, type Asset, type Creation } from '../lib/studio';
import { exportRecipe, importRecipe } from '../lib/recipe';
import { timeline, subtitles } from '../services/renderer/vertical.mjs';
import { scoreFrames } from '../services/renderer/moments.mjs';

const c: Creation = { topic: '螺蛳粉', id: randomUUID(), references: [] };
const clip = (name: string, duration = 12, description = ''): Asset => ({
  id: randomUUID(),
  size: 1314,
  type: 'video/mp4',
  name,
  duration,
  description,
});
const run = (a: Asset[], script = '') => direct(c, a, {}, { script });
test('explicit notes carry real anchors, order and custom lines', async () => {
  const first = clip('b', 12, '开场 4 秒 浇汤 口播：Watch the broth!');
  const last = clip('a', 13, '结尾 10 秒');
  const p = await run([last, clip('c'), first]);
  assert.equal(p.segments[0].caption, 'Watch the broth!');
  assert.ok(p.segments[0].start < 4 && p.segments[0].end > 4);
  assert.equal(p.segments.at(-1)?.assetId, last.id);
  assert.ok(p.segments.at(-1)!.start > 7);
});
test('new or old clips can start a short, non-overlapping edit', async () => {
  for (const n of [0.6, 1, 3.9, 4, 5, 7.99, 8, 10, 600]) {
    const p = await run([clip('a', n)]);
    editPlanSchema.parse(p);
    p.segments.forEach((s, i) => {
      assert.ok(s.end <= n + 0.001);
      if (i) assert.ok(p.segments[i - 1].end <= s.start + 0.001);
    });
  }
  await assert.rejects(run([]), /检测/);
});
test('script is not padded with unrelated copy', async () => {
  const p = await run([clip('a'), clip('b'), clip('c')], 'Look closer. Try this.');
  assert.equal(
    p.segments
      .map((s) => s.caption)
      .filter(Boolean)
      .join(' '),
    'Look closer. Try this.',
  );
});
test('recipe rebinds fresh upload ids, rejects missing, ambiguous and trimmed clips', async () => {
  const a = clip('a'),
    p = await run([a]);
  const data = JSON.parse(exportRecipe(p, [a]));
  const b = clip('a');
  assert.equal(importRecipe(data, [b]).segments[0].assetId, b.id);
  for (const invalid of [[], [a, b], [clip('a', 1)], [{ ...a, size: 12 }]])
    assert.throws(() => importRecipe(data, invalid));
});
test('frame clock respects speed, protects safe text and trims to frame', () => {
  const t = timeline([{ start: 2, end: 5, speed: 1.5, caption: '{bad} test 中文', role: 'hook' }]);
  assert.equal(t[0].frames, 60);
  assert.equal(t[0].end, 2);
  const ass = subtitles(t);
  assert.doesNotMatch(ass, /中文|\{bad\}/);
  assert.match(ass, /0:00:02.00/);
});
test('sampling keeps multiple separated candidate moments and real face timestamps', () => {
  const b = Buffer.alloc(160 * 284 * 12, 100);
  const faces = Array(12).fill(null);
  faces[9] = faces[10] = [0.4, 0.3, 0.66];
  const list = scoreFrames(b, 3, faces);
  assert.ok(list.some((v) => v.face === 0.66 && v.t === 3.5));
  assert.ok(list.length <= 6);
});
test('explicit hook outranks motion hints and a single pin keeps its original time', async () => {
  const first = clip('b', 12, '开场 9.2 秒');
  const p = await run([clip('a', 12, '浇汤'), first]);
  assert.equal(p.segments[0].assetId, first.id);
  const solo = await run([first]);
  assert.ok(solo.segments[0].start <= 9.2 && solo.segments[0].end > 9.2);
});

test('老片重剪按片长分配互不重叠的镜头，保留英语脚本', async () => {
  for (const duration of [0.6, 2.9, 6, 15, 60, 599.9]) {
    const source = clip('old.mp4', duration);
    source.moments = [{ t: 0.12, score: 0.8, x: 0.3, y: 0.5, face: 0 }];
    const plan = await direct({ ...c, recut: true }, [source], {}, { script: 'Taste the noodles.' });
    assert.ok(editPlanSchema.safeParse(plan).success);
    if (duration >= 6) assert.ok(plan.segments.length >= 3);
    let end = 0;
    for (const s of plan.segments) {
      assert.ok(s.start >= end && s.end <= duration);
      assert.equal(s.assetId, source.id);
      end = s.end;
    }
    assert.equal(
      plan.segments
        .map((s) => s.caption)
        .filter(Boolean)
        .join(' '),
      'Taste the noodles.',
    );
  }
});
test('老片重剪拒绝混入其他原片', async () => {
  await assert.rejects(direct({ ...c, recut: true }, [clip('x'), clip('y')], {}, {}), /一条原片/);
});
