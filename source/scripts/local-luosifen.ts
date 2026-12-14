import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Asset, Creation } from '../lib/studio';
import { validatePlan } from '../server/studio-agent';
import { assetKey, saveCreation, type Bucket, type DB } from '../server/studio-store';
import project from '../demo-media/luosifen/project.json';

const folder = join(process.cwd(), 'demo-media', 'luosifen');

// Only the bundled filenames are accepted. Preview edits and deletions affect this copy alone.
export async function importLuosifen(db: DB, bucket: Bucket, owner: string) {
  const id = randomUUID();
  // The public checkout ships silent mobile encodes. Never mix them with a partial set of originals.
  const full = project.clips.every((c) => existsSync(join(folder, c.name)));
  const media = full ? folder : join(process.cwd(), 'public', 'case', 'clips');
  const posters = full ? folder : join(process.cwd(), 'demo-media', 'preview');
  const assets: Asset[] = project.clips.map((clip) => {
    const aid = randomUUID();
    return {
      ...clip,
      ...(!full
        ? { width: 360, height: 640, size: statSync(join(media, clip.name)).size, moments: undefined }
        : {}),
      type: 'video/mp4',
      id: aid,
      frame: `/api/studio/creations/${id}/assets/${aid}/frame`,
    };
  });
  const segments = project.plan.segments.map((shot) => ({
    ...shot,
    assetId: assets.find((a) => a.name === shot.assetId)?.id,
  }));
  const plan = validatePlan({ ...project.plan, segments }, assets);
  const creation: Creation = { id, references: [], topic: '螺蛳粉', luosifenDemo: true, plan };

  try {
    for (const asset of assets) {
      const file = join(media, asset.name);
      if ((await stat(file)).size !== asset.size) throw Error('Clip size mismatch');
      const key = assetKey(id, asset.id);
      await bucket.put(key, await readFile(file), { httpMetadata: { contentType: 'video/mp4' } });
      await bucket.put(key + '.jpg', await readFile(join(posters, asset.name.replace(/\.mp4$/, '.jpg'))), {
        httpMetadata: { contentType: 'image/jpeg' },
      });
    }
    await db.batch(
      assets.map((asset) =>
        db
          .prepare('INSERT INTO studio_assets(id,creation_id,owner,data) VALUES(?,?,?,?)')
          .bind(asset.id, id, owner, JSON.stringify(asset)),
      ),
    );
    await saveCreation(db, creation, owner);
    return creation;
  } catch {
    await Promise.allSettled(
      assets.flatMap((asset) => {
        const key = assetKey(id, asset.id);
        return [
          bucket.delete(key),
          bucket.delete(key + '.jpg'),
          db
            .prepare('DELETE FROM studio_assets WHERE id=? AND creation_id=? AND owner=?')
            .bind(asset.id, id, owner)
            .run(),
        ];
      }),
    );
    throw Error('螺蛳粉素材载入失败，请确认已完整解压项目并有可用磁盘空间。');
  }
}
