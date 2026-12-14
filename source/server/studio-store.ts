import type { Creation, Asset, StudioJob } from '../lib/studio';
export type DB = {
  prepare(sql: string): {
    bind(...args: unknown[]): any;
    first(): Promise<any>;
    all(): Promise<{ results: any[] }>;
    run(): Promise<any>;
  };
  batch(statements: any[]): Promise<any[]>;
};
export type Bucket = {
  put(key: string, body: any, options?: any): Promise<any>;
  get(key: string, options?: any): Promise<any>;
  head(key: string): Promise<any>;
  delete(key: string): Promise<any>;
};
export type StudioEnv = {
  importLuosifen?: (db: DB, bucket: Bucket, owner: string) => Promise<Creation>;
  transcribeAsset?: (key: string) => Promise<{ start: number; end: number; text: string }[]>;
  DB?: DB;
  BUCKET?: Bucket;
  RENDER_TOKEN?: string;
  VISION_API_KEY?: string;
  VISION_BASE_URL?: string;
  VISION_MODEL?: string;
  TIKTOK_CLIENT_KEY?: string;
  TIKTOK_CLIENT_SECRET?: string;
};
export async function getCreation(db: DB, id: string, owner: string): Promise<Creation | null> {
  const row = await db.prepare('SELECT data FROM creations WHERE id=? AND owner=?').bind(id, owner).first();
  return row ? { ...JSON.parse(row.data), id } : null;
}
export async function saveCreation(db: DB, c: Creation, owner: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      await db
        .prepare(
          'INSERT INTO creations(id,owner,topic,data,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at WHERE owner=excluded.owner',
        )
        .bind(c.id, owner, c.topic, JSON.stringify(c), Date.now())
        .run();
      return;
    } catch (e) {
      if (attempt >= 1 || !(e instanceof Error) || !e.message.includes('D1_ERROR: internal error')) throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}
export async function assetsFor(db: DB, id: string, owner: string): Promise<Asset[]> {
  const r = await db
    .prepare('SELECT data FROM studio_assets WHERE creation_id=? AND owner=?')
    .bind(id, owner)
    .all();
  return r.results.map((r: any) => JSON.parse(r.data));
}
export async function jobsFor(db: DB, id: string, owner: string): Promise<StudioJob[]> {
  const r = await db
    .prepare(
      `SELECT id,status,data,updated_at FROM studio_jobs WHERE creation_id=? AND owner=?
       ORDER BY CASE WHEN status IN ('running','queued') THEN 0
         WHEN id=(SELECT id FROM studio_jobs WHERE creation_id=? AND owner=? AND status='completed' AND json_extract(data,'$.kind')='render' ORDER BY updated_at DESC LIMIT 1) THEN 1
         ELSE 2 END, updated_at DESC LIMIT 40`,
    )
    .bind(id, owner, id, owner)
    .all();
  return r.results
    .map((r: any) => ({
      ...JSON.parse(r.data),
      id: r.id,
      status: r.status,
      updatedAt: r.updated_at,
    }))
    .sort((a: StudioJob, b: StudioJob) => b.updatedAt - a.updatedAt);
}
export const assetKey = (cid: string, id: string) => `creations/${cid}/assets/${id}`;
export const outputKey = (cid: string, id: string) => `creations/${cid}/outputs/${id}.mp4`;
export async function state(db: DB, id: string) {
  const r = await db.prepare('SELECT data,updated_at FROM studio_state WHERE id=?').bind(id).first();
  return r ? { data: JSON.parse(r.data), updatedAt: r.updated_at } : null;
}
export async function putState(db: DB, id: string, data: unknown) {
  await db
    .prepare(
      'INSERT INTO studio_state(id,data,updated_at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at',
    )
    .bind(id, JSON.stringify(data), Date.now())
    .run();
}
export async function readJSON(r: Request, max = 150000) {
  const reader = r.body?.getReader();
  if (!reader) throw Error('请求内容为空');
  let s = '',
    n = 0;
  const dec = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) {
      await reader.cancel();
      throw Error('内容过长');
    }
    s += dec.decode(value, { stream: true });
  }
  return JSON.parse(s + dec.decode());
}
