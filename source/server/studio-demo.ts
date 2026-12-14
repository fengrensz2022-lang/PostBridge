import { assetKey, outputKey, getCreation, saveCreation, type DB, type Bucket } from './studio-store';
import type { Asset, Creation, StudioJob, EditPlan } from '../lib/studio';

// Curated, public CC BY-SA material only. Never accept a source creation ID from a client.
const sourceCreation = '35632887-a0ae-4c92-b3b0-6237c2f7b738';
const sourceAsset = '4167e75c-7946-4d88-a1be-5f85d5279fa3';
const sourceJob = 'ebd563bd-1207-45f1-b0d5-dc082e5f80a2';
export async function importStudioDemo(db: DB, bucket: Bucket, owner: string): Promise<Creation> {
  // Stable per-session identifier makes double clicks and retries idempotent.
  const id = `${owner.slice(0, 8)}-${owner.slice(8, 12)}-4${owner.slice(13, 16)}-a${owner.slice(17, 20)}-${owner.slice(20, 32)}`;
  const existing = await getCreation(db, id, owner);
  if (existing) return existing;
  const row = await db
    .prepare('SELECT data FROM studio_assets WHERE creation_id=? AND id=?')
    .bind(sourceCreation, sourceAsset)
    .first();
  const rendered = await db
    .prepare("SELECT data,updated_at FROM studio_jobs WHERE creation_id=? AND id=? AND status='completed'")
    .bind(sourceCreation, sourceJob)
    .first();
  if (!row || !rendered) throw Error('授权测试素材暂不可用，请上传自己的素材');
  const original: Asset = JSON.parse(row.data);
  const job: StudioJob = JSON.parse(rendered.data);
  const assetId = id.slice(0, 14) + '5' + id.slice(15),
    jobId = id.slice(0, 14) + '6' + id.slice(15);
  const keys = [
    [assetKey(sourceCreation, sourceAsset), assetKey(id, assetId), 'video/mp4'],
    [assetKey(sourceCreation, sourceAsset) + '.jpg', assetKey(id, assetId) + '.jpg', 'image/jpeg'],
    [outputKey(sourceCreation, sourceJob), outputKey(id, jobId), 'video/mp4'],
  ];
  for (const [from, to, type] of keys) {
    const object = await bucket.get(from);
    if (!object) throw Error('测试文件暂不可用，请稍后重试');
    await bucket.put(to, object.body, { httpMetadata: { contentType: type } });
  }
  const description = '真实锅内煮面画面；FASTILY，CC BY-SA 4.0。以人工说明测试素材匹配。';
  const asset: Asset = {
    ...original,
    id: assetId,
    description,
    analysis: description,
    analysisSource: 'manual',
    frame: `/api/studio/creations/${id}/assets/${assetId}/frame`,
  };
  const plan: EditPlan = { ...job.plan!, segments: job.plan!.segments.map((s) => ({ ...s, assetId })) };
  const completed: StudioJob = {
    ...job,
    id: jobId,
    plan,
    updatedAt: rendered.updated_at,
    output: `/api/studio/creations/${id}/outputs/${jobId}`,
    logs: ['已载入此前实际渲染的授权测试成片', ...job.logs],
  };
  const creation: Creation = {
    id,
    topic: '煮面视频 · 授权剪辑测试',
    sample: true,
    references: [],
    plan,
    publish: {
      title: 'Noodle cooking',
      description:
        'FASTILY — Noodle cooking 1 2020-05-18. Excerpt, vertical crop and captions. CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:Noodle_cooking_1_2020-05-18.webm License: https://creativecommons.org/licenses/by-sa/4.0/',
      hashtags: '',
    },
  };
  await db.batch([
    db
      .prepare('INSERT OR REPLACE INTO studio_assets(id,creation_id,owner,data) VALUES(?,?,?,?)')
      .bind(assetId, id, owner, JSON.stringify(asset)),
    db
      .prepare(
        'INSERT OR REPLACE INTO studio_jobs(id,creation_id,owner,status,data,updated_at) VALUES(?,?,?,?,?,?)',
      )
      .bind(jobId, id, owner, 'completed', JSON.stringify(completed), completed.updatedAt),
  ]);
  await saveCreation(db, creation, owner);
  return creation;
}
