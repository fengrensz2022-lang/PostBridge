import { z } from 'zod';
import type { Env } from './api';
import { state, putState, readJSON, getCreation, jobsFor, outputKey } from './studio-store';
const json = (d: unknown, s = 200) =>
  Response.json(d, { status: s, headers: { 'Cache-Control': 'no-store' } });
async function seal(value: unknown, secret: string, decode = false): Promise<any> {
  const key = await crypto.subtle.importKey(
    'raw',
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)),
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  );
  if (decode) {
    const a = Uint8Array.from(atob(String(value)), (c) => c.charCodeAt(0));
    return JSON.parse(
      new TextDecoder().decode(
        await crypto.subtle.decrypt({ name: 'AES-GCM', iv: a.slice(0, 12) }, key, a.slice(12)),
      ),
    );
  }
  const iv = crypto.getRandomValues(new Uint8Array(12)),
    bytes = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        new TextEncoder().encode(JSON.stringify(value)),
      ),
    );
  return btoa(String.fromCharCode(...iv, ...bytes));
}
async function token(env: Env, owner: string) {
  const s = await state(env.DB!, 'oauth:' + owner);
  if (!s) throw Error('请先授权TikTok账号');
  let t = await seal(s.data, env.TIKTOK_CLIENT_SECRET!, true);
  if (t.expiresAt < Date.now() + 60000) {
    const r = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: env.TIKTOK_CLIENT_KEY!,
        client_secret: env.TIKTOK_CLIENT_SECRET!,
        grant_type: 'refresh_token',
        refresh_token: t.refresh_token,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const d = (await r.json()) as any;
    if (!r.ok || !d.access_token) throw Error('TikTok授权已过期，请重新连接');
    t = { ...d, expiresAt: Date.now() + d.expires_in * 1000 };
    await putState(env.DB!, 'oauth:' + owner, await seal(t, env.TIKTOK_CLIENT_SECRET!));
  }
  return t;
}
async function api(t: any, path: string, body: unknown) {
  const r = await fetch('https://open.tiktokapis.com/v2/' + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + t.access_token, 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
    redirect: 'manual',
  });
  const d = (await r.json()) as any;
  if (!r.ok || d.error?.code !== 'ok') throw Error('TikTok请求未完成：' + String(d.error?.code || r.status));
  return d.data;
}
export async function tiktokRoute(request: Request, env: Env, path: string, owner: string) {
  const db = env.DB!,
    url = new URL(request.url);
  if (!env.TIKTOK_CLIENT_KEY || !env.TIKTOK_CLIENT_SECRET)
    return json({ configured: false, error: '尚未配置TikTok开发者应用，可下载成片手动发布。' }, 503);
  if (path === '/tiktok/connect' && request.method === 'GET') {
    const cid = z.string().uuid().parse(url.searchParams.get('creation_id'));
    if (!(await getCreation(db, cid, owner))) return json({ error: '创作不存在' }, 404);
    const nonce = crypto.randomUUID();
    await putState(db, 'oauth-state:' + nonce, { owner, cid });
    const u = new URL('https://www.tiktok.com/v2/auth/authorize/');
    u.search = new URLSearchParams({
      client_key: env.TIKTOK_CLIENT_KEY,
      response_type: 'code',
      scope: 'user.info.basic,video.publish',
      redirect_uri: url.origin + '/api/studio/tiktok/callback',
      state: nonce,
    }).toString();
    return new Response(null, { status: 302, headers: { Location: u.href } });
  }
  if (path === '/tiktok/callback' && request.method === 'GET') {
    const nonce = url.searchParams.get('state'),
      s = nonce && (await state(db, 'oauth-state:' + nonce));
    if (!s || s.data.owner !== owner || Date.now() - s.updatedAt > 600000)
      return json({ error: '授权会话已过期' }, 400);
    await db
      .prepare('DELETE FROM studio_state WHERE id=?')
      .bind('oauth-state:' + nonce)
      .run();
    if (!url.searchParams.get('code'))
      return new Response(null, {
        status: 302,
        headers: { Location: '/publish?creation_id=' + s.data.cid + '&authorization=cancelled' },
      });
    const r = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: env.TIKTOK_CLIENT_KEY,
        client_secret: env.TIKTOK_CLIENT_SECRET,
        code: url.searchParams.get('code')!,
        grant_type: 'authorization_code',
        redirect_uri: url.origin + '/api/studio/tiktok/callback',
      }),
      signal: AbortSignal.timeout(20000),
    });
    const d = (await r.json()) as any;
    if (!r.ok || !d.access_token) throw Error('TikTok授权交换未成功');
    await putState(
      db,
      'oauth:' + owner,
      await seal({ ...d, expiresAt: Date.now() + d.expires_in * 1000 }, env.TIKTOK_CLIENT_SECRET),
    );
    return new Response(null, { status: 302, headers: { Location: '/publish?creation_id=' + s.data.cid } });
  }
  const t = await token(env, owner);
  if (!String(t.scope).split(',').includes('video.publish'))
    return json({ error: '当前账号未授予video.publish权限' }, 403);
  if (path === '/tiktok/account' && request.method === 'GET')
    return json(await api(t, 'post/publish/creator_info/query/', {}));
  if (path === '/tiktok/status' && request.method === 'POST') {
    const d = await readJSON(request),
      s = await state(db, 'publication:' + owner + ':' + z.string().uuid().parse(d.jobId));
    if (!s?.data.publishId) throw Error('尚无可查询的发布任务');
    return json(await api(t, 'post/publish/status/fetch/', { publish_id: s.data.publishId }));
  }
  if (path === '/tiktok/publish' && request.method === 'POST') {
    const d = z
      .object({
        creationId: z.string().uuid(),
        jobId: z.string().uuid(),
        title: z.string().max(2200),
        privacy: z.string(),
        confirmed: z.literal(true),
        coverMs: z.number().int().min(0),
        disableComment: z.boolean(),
        disableDuet: z.boolean(),
        disableStitch: z.boolean(),
        isAigc: z.boolean(),
      })
      .parse(await readJSON(request));
    const c = await getCreation(db, d.creationId, owner);
    if (!c) throw Error('创作不存在');
    const job = (await jobsFor(db, c.id, owner)).find(
      (j) => j.id === d.jobId && j.status === 'completed' && j.kind === 'render',
    );
    if (!job) throw Error('请先完成视频制作');
    const info = await api(t, 'post/publish/creator_info/query/', {});
    if (!info.privacy_level_options?.includes(d.privacy)) throw Error('请选择账号当前可用的可见范围');
    if (!job.duration || job.duration > info.max_video_post_duration_sec || d.coverMs >= job.duration * 1000)
      throw Error('视频时长或封面时间超出限制');
    const file = await env.BUCKET!.head(outputKey(c.id, job.id));
    if (!file) throw Error('成片不存在');
    const recordId = 'publication:' + owner + ':' + job.id;
    const lock = await db
      .prepare('INSERT OR IGNORE INTO studio_state(id,data,updated_at) VALUES(?,?,?) RETURNING id')
      .bind(recordId, JSON.stringify({ state: 'initializing' }), Date.now())
      .first();
    if (!lock) throw Error('该成片已有发布请求，请查询状态，避免重复发布');
    let init: any;
    try {
      const size = file.size,
        chunk = Math.min(size, 10 * 1024 * 1024),
        count = Math.max(1, Math.floor(size / chunk));
      init = await api(t, 'post/publish/video/init/', {
        post_info: {
          title: d.title,
          privacy_level: d.privacy,
          disable_comment: info.comment_disabled || d.disableComment,
          disable_duet: info.duet_disabled || d.disableDuet,
          disable_stitch: info.stitch_disabled || d.disableStitch,
          video_cover_timestamp_ms: d.coverMs,
          is_aigc: d.isAigc,
        },
        source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunk, total_chunk_count: count },
      });
      await putState(db, recordId, { publishId: init.publish_id, state: 'uploading' });
      const upload = new URL(init.upload_url);
      if (upload.protocol !== 'https:' || !/(^|\.)tiktokapis\.com$/.test(upload.hostname))
        throw Error('TikTok返回上传地址无效');
      for (let i = 0; i < count; i++) {
        const offset = i * chunk,
          length = i === count - 1 ? size - offset : chunk;
        const f = await env.BUCKET!.get(outputKey(c.id, job.id), { range: { offset, length } });
        const r = await fetch(upload.href, {
          method: 'PUT',
          headers: {
            'Content-Type': 'video/mp4',
            'Content-Length': String(length),
            'Content-Range': `bytes ${offset}-${offset + length - 1}/${size}`,
          },
          body: f.body,
          signal: AbortSignal.timeout(60000),
          redirect: 'manual',
        });
        if (!r.ok) throw Error('视频传输中断，请查询发布状态');
      }
    } catch (e) {
      if (!init?.publish_id) await db.prepare('DELETE FROM studio_state WHERE id=?').bind(recordId).run();
      throw e;
    }
    return json({
      publishId: init.publish_id,
      status: 'PROCESSING_UPLOAD',
      message: '已提交TikTok，等待平台处理',
    });
  }
  return json({ error: '接口不存在' }, 404);
}
