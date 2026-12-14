import { importLuosifen } from './local-luosifen';
import { transcribeAsset } from './local-transcribe';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  renameSync,
  createReadStream,
  createWriteStream,
  mkdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  statSync,
  copyFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import type { Bucket, DB, StudioEnv } from '../server/studio-store';

type StoreData = {
  creations: Record<string, { id: string; owner: string; topic: string; data: string; updated_at: number }>;
  studio_assets: Record<string, { id: string; creation_id: string; owner: string; data: string }>;
  studio_jobs: Record<
    string,
    { id: string; creation_id: string; owner: string; status: string; data: string; updated_at: number }
  >;
  studio_state: Record<string, { id: string; data: string; updated_at: number }>;
  tracked_videos: Record<
    string,
    { video_id: string; url: string; checked_at: number; reason: string | null }
  >;
  metrics: { video_id: string; collected_at: number; views: number; source: string }[];
};

function emptyStore(): StoreData {
  return {
    creations: {},
    studio_assets: {},
    studio_jobs: {},
    studio_state: {},
    tracked_videos: {},
    metrics: [],
  };
}

/**
 * Pure-JS JSON-backed D1 shim — works identically on Node 18 / 20 / 22 / 24
 * without requiring node:sqlite or any native addon.
 */
function makeLocalDB(dbPath: string): DB {
  mkdirSync(dirname(dbPath), { recursive: true });
  let store: StoreData = emptyStore();
  if (existsSync(dbPath)) {
    try {
      store = { ...emptyStore(), ...JSON.parse(readFileSync(dbPath, 'utf-8')) };
    } catch {
      throw Error('本地 db.json 无法读取，已停止写入。请备份文件并检查内容。');
    }
  }
  const persist = () => {
    const temp = dbPath + '.tmp';
    writeFileSync(temp, JSON.stringify(store));
    renameSync(temp, dbPath);
  };

  function exec(sql: string, args: unknown[]): any[] {
    const q = sql.replace(/\s+/g, ' ').trim();

    // creations
    if (q.startsWith('SELECT data FROM creations WHERE id=? AND owner=?')) {
      const r = store.creations[String(args[0])];
      return r && r.owner === String(args[1]) ? [{ data: r.data }] : [];
    }
    if (q.startsWith('INSERT INTO creations(')) {
      const [id, owner, topic, data, updated_at] = args as [string, string, string, string, number];
      const existing = store.creations[id];
      if (!existing || existing.owner === owner) {
        store.creations[id] = { id, owner, topic, data, updated_at };
        persist();
      }
      return [];
    }

    // studio_assets
    if (q.startsWith('SELECT data FROM studio_assets WHERE creation_id=? AND owner=?')) {
      return Object.values(store.studio_assets)
        .filter((a) => a.creation_id === String(args[0]) && a.owner === String(args[1]))
        .map((a) => ({ data: a.data }));
    }
    if (q.startsWith('SELECT data FROM studio_assets WHERE id=? AND creation_id=?')) {
      const a = store.studio_assets[String(args[0])];
      return a && a.creation_id === String(args[1]) ? [{ data: a.data }] : [];
    }
    if (q.startsWith('SELECT data FROM studio_assets WHERE creation_id=? AND id=?')) {
      const a = store.studio_assets[String(args[1])];
      return a && a.creation_id === String(args[0]) ? [{ data: a.data }] : [];
    }
    if (
      q.startsWith('INSERT INTO studio_assets(') ||
      q.startsWith('INSERT OR REPLACE INTO studio_assets(')
    ) {
      const [id, creation_id, owner, data] = args as [string, string, string, string];
      store.studio_assets[id] = { id, creation_id, owner, data };
      persist();
      return [];
    }
    if (q.startsWith('UPDATE studio_assets SET data=? WHERE id=? AND owner=?')) {
      const a = store.studio_assets[String(args[1])];
      if (a && a.owner === String(args[2])) {
        a.data = String(args[0]);
        persist();
      }
      return [];
    }
    if (q.startsWith('UPDATE studio_assets SET data=? WHERE id=?')) {
      const a = store.studio_assets[String(args[1])];
      if (a) {
        a.data = String(args[0]);
        persist();
      }
      return [];
    }
    if (q.startsWith('DELETE FROM studio_assets WHERE id=? AND creation_id=? AND owner=?')) {
      const a = store.studio_assets[String(args[0])];
      if (a && a.creation_id === String(args[1]) && a.owner === String(args[2])) {
        delete store.studio_assets[a.id];
        persist();
      }
      return [];
    }

    // studio_jobs
    if (q.startsWith('SELECT id,status,data,updated_at FROM studio_jobs WHERE creation_id=? AND owner=?')) {
      const recent = Object.values(store.studio_jobs)
        .filter((j) => j.creation_id === String(args[0]) && j.owner === String(args[1]))
        .sort((a, b) => b.updated_at - a.updated_at);
      const output = recent.find((j) => j.status === 'completed' && JSON.parse(j.data).kind === 'render');
      const rank = (j: (typeof recent)[number]) =>
        j.status === 'running' || j.status === 'queued' ? 0 : j === output ? 1 : 2;
      return recent
        .sort((a, b) => rank(a) - rank(b))
        .slice(0, 40)
        .map((j) => ({ id: j.id, status: j.status, data: j.data, updated_at: j.updated_at }));
    }
    if (q.startsWith('SELECT * FROM studio_jobs WHERE id=?')) {
      const j = store.studio_jobs[String(args[0])];
      return j ? [{ ...j }] : [];
    }
    if (
      q.startsWith(
        "SELECT data,updated_at FROM studio_jobs WHERE creation_id=? AND id=? AND status='completed'",
      )
    ) {
      const j = store.studio_jobs[String(args[1])];
      return j && j.creation_id === String(args[0]) && j.status === 'completed'
        ? [{ data: j.data, updated_at: j.updated_at }]
        : [];
    }
    if (q.startsWith('INSERT INTO studio_jobs(id,creation_id,owner,status,data,updated_at) SELECT')) {
      const [id, creation_id, owner, status, data, updated_at, checkCid] = args as [
        string,
        string,
        string,
        string,
        string,
        number,
        string,
      ];
      let newKind = 'render';
      let newAssetId: string | undefined;
      try {
        const parsed = JSON.parse(data);
        newKind = parsed.kind || 'render';
        newAssetId = parsed.assetId;
      } catch {}
      const busy = Object.values(store.studio_jobs).some((j) => {
        if (j.creation_id !== checkCid || (j.status !== 'queued' && j.status !== 'running')) return false;
        let jk = 'render';
        let ja: string | undefined;
        try {
          const jp = JSON.parse(j.data);
          jk = jp.kind || 'render';
          ja = jp.assetId;
        } catch {}
        if (newKind === 'inspect' && newAssetId) return jk === 'inspect' && ja === newAssetId;
        return jk === 'render';
      });
      if (busy) return [];
      store.studio_jobs[id] = { id, creation_id, owner, status, data, updated_at };
      persist();
      return [{ id }];
    }
    if (q.startsWith('INSERT OR REPLACE INTO studio_jobs(')) {
      const [id, creation_id, owner, status, data, updated_at] = args as [
        string,
        string,
        string,
        string,
        string,
        number,
      ];
      store.studio_jobs[id] = { id, creation_id, owner, status, data, updated_at };
      persist();
      return [];
    }
    if (q.startsWith("UPDATE studio_jobs SET updated_at=? WHERE id=? AND status='running'")) {
      const j = store.studio_jobs[String(args[1])];
      if (j && j.status === 'running') {
        j.updated_at = Number(args[0]);
        persist();
      }
      return [];
    }
    if (q.startsWith("UPDATE studio_jobs SET status='failed'")) {
      const [now, cutoff] = args as [number, number];
      let changed = false;
      for (const j of Object.values(store.studio_jobs)) {
        if (j.status === 'running' && j.updated_at < cutoff) {
          changed = true;
          j.status = 'failed';
          try {
            const parsed = JSON.parse(j.data);
            parsed.error = '渲染节点中断，请重试';
            j.data = JSON.stringify(parsed);
          } catch {}
          j.updated_at = now;
        }
      }
      if (changed) persist();
      return [];
    }
    if (
      q.startsWith(
        "UPDATE studio_jobs SET status='running',updated_at=? WHERE id=(SELECT id FROM studio_jobs WHERE status='queued'",
      )
    ) {
      const queued = Object.values(store.studio_jobs)
        .filter((j) => j.status === 'queued')
        .sort((a, b) => a.updated_at - b.updated_at)[0];
      if (!queued) return [];
      queued.status = 'running';
      queued.updated_at = Number(args[0]);
      persist();
      return [{ ...queued }];
    }
    if (q.startsWith('UPDATE studio_jobs SET status=?,data=?,updated_at=? WHERE id=?')) {
      const j = store.studio_jobs[String(args[3])];
      if (j) {
        j.status = String(args[0]);
        j.data = String(args[1]);
        j.updated_at = Number(args[2]);
        persist();
      }
      return [];
    }

    // studio_state
    if (q.startsWith('SELECT data,updated_at FROM studio_state WHERE id=?')) {
      const s = store.studio_state[String(args[0])];
      return s ? [{ data: s.data, updated_at: s.updated_at }] : [];
    }
    if (q.startsWith("INSERT INTO studio_state(id,data,updated_at) VALUES('metrics-refresh'")) {
      const [now, cutoff] = args as [number, number];
      const existing = store.studio_state['metrics-refresh'];
      if (!existing || existing.updated_at < cutoff) {
        store.studio_state['metrics-refresh'] = { id: 'metrics-refresh', data: '{}', updated_at: now };
        persist();
        return [{ id: 'metrics-refresh' }];
      }
      return [];
    }
    if (q.startsWith('INSERT OR IGNORE INTO studio_state(')) {
      const [id, data, updated_at] = args as [string, string, number];
      if (store.studio_state[id]) return [];
      store.studio_state[id] = { id, data, updated_at };
      persist();
      return [{ id }];
    }
    if (q.startsWith('INSERT INTO studio_state(')) {
      const [id, data, updated_at] = args as [string, string, number];
      store.studio_state[id] = { id, data, updated_at };
      persist();
      return [];
    }
    if (q.startsWith('DELETE FROM studio_state WHERE id=?')) {
      delete store.studio_state[String(args[0])];
      persist();
      return [];
    }

    // tracked_videos & metrics
    if (q.startsWith('INSERT OR IGNORE INTO tracked_videos(')) {
      const [video_id, url] = args as [string, string];
      if (!store.tracked_videos[video_id]) {
        store.tracked_videos[video_id] = { video_id, url, checked_at: 0, reason: null };
        persist();
      }
      return [];
    }
    if (q.startsWith('SELECT video_id,url FROM tracked_videos')) {
      return Object.values(store.tracked_videos)
        .sort((a, b) => a.checked_at - b.checked_at)
        .slice(0, 30)
        .map((v) => ({ video_id: v.video_id, url: v.url }));
    }
    if (q.startsWith('UPDATE tracked_videos SET checked_at=?,reason=? WHERE video_id=?')) {
      const v = store.tracked_videos[String(args[2])];
      if (v) {
        v.checked_at = Number(args[0]);
        v.reason = args[1] ? String(args[1]) : null;
        persist();
      }
      return [];
    }
    if (q.startsWith('INSERT OR IGNORE INTO metrics(')) {
      const [video_id, collected_at, views, source] = args as [string, number, number, string];
      const dup = store.metrics.some((m) => m.video_id === video_id && m.collected_at === collected_at);
      if (!dup) {
        store.metrics.push({ video_id, collected_at, views, source });
        persist();
      }
      return [];
    }
    if (q.startsWith('SELECT views,collected_at AS collectedAt,source FROM metrics WHERE video_id=?')) {
      return store.metrics
        .filter((m) => m.video_id === String(args[0]))
        .sort((a, b) => b.collected_at - a.collected_at)
        .slice(0, 80)
        .map((m) => ({ views: m.views, collectedAt: m.collected_at, source: m.source }));
    }
    if (q.startsWith('DELETE FROM metrics WHERE collected_at<?')) {
      const cutoff = Number(args[0]);
      store.metrics = store.metrics.filter((m) => m.collected_at >= cutoff);
      persist();
      return [];
    }

    return [];
  }

  function makeStmt(sql: string, bound: unknown[] = []) {
    return {
      bind(...args: unknown[]) {
        return makeStmt(sql, args);
      },
      async first() {
        const rows = exec(sql, bound);
        return rows[0] ?? null;
      },
      async all() {
        return { results: exec(sql, bound) };
      },
      async run() {
        exec(sql, bound);
        return { success: true, meta: { changes: 1 } };
      },
    };
  }

  return {
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch(statements: any[]) {
      const out: any[] = [];
      for (const s of statements) out.push(await s.run());
      return out;
    },
  };
}

function makeLocalBucket(rootDir: string): Bucket {
  mkdirSync(rootDir, { recursive: true });
  const safePath = (key: string) => join(rootDir, key.replace(/\.\./g, '_'));
  const metaPath = (key: string) => safePath(key) + '.meta.json';

  // Seed curated real CC-licensed web cooking clips from demo-media/ into bucket
  const demoSrcDir = join(process.cwd(), 'demo-media');
  for (const name of ['shot1_bowl.mp4', 'shot2_boil.mp4', 'shot3_wok.mp4', 'shot4_plated.mp4']) {
    const src = join(demoSrcDir, name);
    const key = `demo/curated/${name}`;
    const dst = safePath(key);
    if (existsSync(src) && !existsSync(dst)) {
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(src, dst);
      const size = statSync(dst).size;
      writeFileSync(metaPath(key), JSON.stringify({ size, httpMetadata: { contentType: 'video/mp4' } }));
    }
  }

  return {
    async put(key: string, body: any, options?: any) {
      const file = safePath(key);
      mkdirSync(dirname(file), { recursive: true });
      const temp = file + '.' + randomUUID() + '.part';
      try {
        if (typeof body?.getReader === 'function') {
          await pipeline(Readable.fromWeb(body), createWriteStream(temp));
        } else {
          writeFileSync(temp, Buffer.from(body));
        }
        const size = statSync(temp).size;
        if (!size || size > 200 * 1024 * 1024) throw Error('文件为空或超过 200 MB');
        renameSync(temp, file);
        const httpMetadata = options?.httpMetadata || {};
        writeFileSync(metaPath(key), JSON.stringify({ size, httpMetadata }));
        return { key, size, httpMetadata };
      } finally {
        if (existsSync(temp)) unlinkSync(temp);
      }
    },
    async head(key: string) {
      const file = safePath(key);
      if (!existsSync(file)) return null;
      const size = statSync(file).size;
      let httpMetadata: Record<string, string> = {};
      if (existsSync(metaPath(key))) {
        try {
          httpMetadata = JSON.parse(readFileSync(metaPath(key), 'utf-8')).httpMetadata || {};
        } catch {}
      }
      return { key, size, httpMetadata };
    },
    async get(key: string, options?: any) {
      const file = safePath(key);
      if (!existsSync(file)) return null;
      const size = statSync(file).size;
      let httpMetadata: Record<string, string> = {};
      if (existsSync(metaPath(key))) {
        try {
          httpMetadata = JSON.parse(readFileSync(metaPath(key), 'utf-8')).httpMetadata || {};
        } catch {}
      }

      let rangeObj: { offset: number; length: number } | undefined;
      if (options?.range && typeof options.range.offset === 'number') {
        const offset = Math.max(0, Math.min(size, options.range.offset));
        const length =
          typeof options.range.length === 'number'
            ? Math.min(options.range.length, size - offset)
            : size - offset;

        rangeObj = { offset, length };
      }
      return {
        key,
        size: size,
        httpMetadata,
        range: rangeObj,
        get body() {
          const options = rangeObj
            ? { start: rangeObj.offset, end: rangeObj.offset + rangeObj.length - 1 }
            : {};
          return Readable.toWeb(createReadStream(file, options));
        },
        async arrayBuffer() {
          return new Response(this.body as ReadableStream<Uint8Array>).arrayBuffer();
        },
        async text() {
          return new Response(this.body as ReadableStream<Uint8Array>).text();
        },
      };
    },
    async delete(key: string) {
      const file = safePath(key);
      if (existsSync(file)) unlinkSync(file);
      if (existsSync(metaPath(key))) unlinkSync(metaPath(key));
    },
  };
}

export function createLocalStudioEnv(baseDir = join(process.cwd(), '.local-studio')): StudioEnv {
  const token = process.env.RENDER_TOKEN || randomBytes(32).toString('hex');
  return {
    importLuosifen,
    transcribeAsset: key => transcribeAsset(join(baseDir,'bucket',key)),
    DB: makeLocalDB(join(baseDir, 'db.json')),
    BUCKET: makeLocalBucket(join(baseDir, 'bucket')),
    RENDER_TOKEN: token,
  };
}
