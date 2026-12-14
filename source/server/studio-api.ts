import { creationConfigured } from './creation';
import { z } from 'zod';
import { direct } from './director';
import type { Env } from './api';
import { Limiter } from './cache';
import {
  getCreation,
  saveCreation,
  assetsFor,
  jobsFor,
  assetKey,
  outputKey,
  state,
  readJSON,
  type DB,
} from './studio-store';
import { analyzeTrends, matchAssets, validatePlan, Orchestrator } from './studio-agent';
import { refreshMetrics } from './studio-metrics';
import { selectedSources } from '../lib/creation';
import {
  buildOneClickPlan,
  stripCjk,
  shotSchema,
  type Creation,
  type StudioJob,
  type Asset,
} from '../lib/studio';
import { bridge } from './studio-bridge';
import { fileResponse } from './studio-files';
import { importStudioDemo } from './studio-demo';
import { tiktokRoute } from './studio-tiktok';

const limiter = new Limiter(),
  uuid = z.string().uuid();
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

async function enqueue(db: DB, cid: string, owner: string, data: Partial<StudioJob>) {
  const j = {
    ...data,
    id: crypto.randomUUID(),
    status: 'queued',
    logs: ['任务已排队'],
    updatedAt: Date.now(),
  };
  const r =
    data.kind === 'inspect' && data.assetId
      ? await db
          .prepare(
            "INSERT INTO studio_jobs(id,creation_id,owner,status,data,updated_at) SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM studio_jobs WHERE creation_id=? AND status IN ('queued','running') AND json_extract(data,'$.kind')='inspect' AND json_extract(data,'$.assetId')=?) RETURNING id",
          )
          .bind(j.id, cid, owner, j.status, JSON.stringify(j), j.updatedAt, cid, data.assetId)
          .first()
      : await db
          .prepare(
            "INSERT INTO studio_jobs(id,creation_id,owner,status,data,updated_at) SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM studio_jobs WHERE creation_id=? AND status IN ('queued','running') AND json_extract(data,'$.kind')='render') RETURNING id",
          )
          .bind(j.id, cid, owner, j.status, JSON.stringify(j), j.updatedAt, cid)
          .first();
  if (!r)
    throw Error(data.kind === 'inspect' ? '该素材正在检测中，请稍候' : '已有成片任务正在执行，请等待完成');
  return j;
}

export async function studioAPI(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url),
    path = url.pathname.slice('/api/studio'.length);
  if (!env.DB || !env.BUCKET) return json({ error: '工作室存储尚未部署，请稍后重试' }, 503);
  if (path.startsWith('/bridge/')) {
    try {
      return await bridge(request, env, path);
    } catch (e) {
      console.warn('Render bridge failed', e instanceof Error ? e.name : 'Error');
      return json({ error: '渲染任务请求无效' }, 400);
    }
  }
  if (path === '/metrics/refresh' && request.method === 'POST') return json(await refreshMetrics(env.DB));

  const incoming = request.headers.get('cookie')?.match(/(?:^|;\s*)pb_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  const session =
    incoming ||
    Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => n.toString(16).padStart(2, '0')).join('');
  const owner = await crypto.subtle
    .digest('SHA-256', new TextEncoder().encode(session))
    .then((v) => Array.from(new Uint8Array(v), (n) => n.toString(16).padStart(2, '0')).join(''));
  const wrap = (r: Response) => {
    if (!incoming && path !== '/status')
      r.headers.append(
        'Set-Cookie',
        `pb_session=${session}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${url.protocol === 'https:' ? '; Secure' : ''}`,
      );
    return r;
  };

  try {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return wrap(json({ error: '请求来源无效' }, 403));
    if (request.method !== 'GET' && limiter.take('studio:' + owner, 120, 60000))
      return wrap(json({ error: '操作过于频繁，请稍后重试' }, 429));
    if (path === '/demo/luosifen' && request.method === 'POST') {
      if (!env.importLuosifen) return wrap(json({ error: '请在本地版中体验螺蛳粉剪辑。' }, 404));
      const demo = await env.importLuosifen(env.DB, env.BUCKET, owner);
      const job = await enqueue(env.DB, demo.id, owner, { kind: 'render', plan: demo.plan });
      return wrap(json({ id: demo.id, jobId: job.id }, 202));
    }
    if (path === '/demo' && request.method === 'POST')
      return wrap(json(await importStudioDemo(env.DB, env.BUCKET, owner), 201));
    if (path === '/status') {
      const h = await state(env.DB, 'renderer');
      return wrap(
        json({
          storage: true,
          ai: creationConfigured(env),
          renderer: !!env.RENDER_TOKEN && !!h && Date.now() - h.updatedAt < 90000,
          vision: !!(env.VISION_API_KEY && env.VISION_MODEL && env.VISION_BASE_URL),
          tiktok: !!(env.TIKTOK_CLIENT_KEY && env.TIKTOK_CLIENT_SECRET),
        }),
      );
    }
    if (path.startsWith('/tiktok/'))
      return wrap(
        path === '/tiktok/publish'
          ? await new Orchestrator({ publish_to_tiktok: () => tiktokRoute(request, env, path, owner) }).run(
              'publish_to_tiktok',
              {},
            )
          : await tiktokRoute(request, env, path, owner),
      );
    if (path === '/creations' && request.method === 'POST') {
      const d = await readJSON(request);
      const topic = z.string().trim().min(1).max(120).parse(d.topic);
      const c: Creation = {
        id: crypto.randomUUID(),
        topic,
        recut: d.recut === true,
        references: selectedSources(d.references),
        searchResults: Array.isArray(d.searchResults) ? d.searchResults.slice(0, 150) : [],
        brief: d.brief,
        result: d.result,
      };
      await saveCreation(env.DB, c, owner);
      return wrap(json(c, 201));
    }

    const m = /^\/creations\/([^/]+)(?:\/(.*))?$/.exec(path);
    if (!m) return wrap(json({ error: '接口不存在' }, 404));
    const id = uuid.parse(m[1]),
      rest = m[2] || '',
      c = await getCreation(env.DB, id, owner);
    if (!c) return wrap(json({ error: '找不到当前创作，请从搜索页重新进入' }, 404));
    const assets = await assetsFor(env.DB, id, owner);
    const agent = new Orchestrator({
      analyze_trends: () => analyzeTrends(c, env),
      generate_storyboard: async (value) => z.array(shotSchema).min(1).max(12).parse(value),
      match_assets: () => matchAssets(c, assets, env),
      generate_edit_plan: async (p) => validatePlan(p, assets),
      render_video: async (plan) => enqueue(env.DB!, id, owner, { kind: 'render', plan }),
      analyze_assets: async (assetId) => enqueue(env.DB!, id, owner, { kind: 'inspect', assetId }),
    });

    if (!rest && request.method === 'GET')
      return wrap(json({ ...c, assets, jobs: await jobsFor(env.DB, id, owner) }));
    if (!rest && request.method === 'PATCH') {
      const d = await readJSON(request);
      for (const k of ['brief', 'result', 'publish'] as const) if (d[k] !== undefined) (c as any)[k] = d[k];
      if (d.references) c.references = selectedSources(d.references);
      if (Array.isArray(d.searchResults)) c.searchResults = d.searchResults.slice(0, 150);
      if (d.plan === null) delete c.plan;
      else if (d.plan) c.plan = validatePlan(d.plan, assets);
      await saveCreation(env.DB, c, owner);
      return wrap(json(c));
    }
    if (rest === 'analyze' && request.method === 'POST') {
      if (!c.references.length) throw Error('请先选取真实参考内容');
      c.trend = await agent.run('analyze_trends', {});
      c.trend!.storyboard = await agent.run('generate_storyboard', c.trend!.storyboard);
      await saveCreation(env.DB, c, owner);
      return wrap(json(c));
    }
    if (rest === 'match' && request.method === 'POST') {
      c.plan = await agent.run('match_assets', {});
      await saveCreation(env.DB, c, owner);
      return wrap(json(c));
    }
    async function loadWebClipsIfEmpty(existing: Asset[]): Promise<Asset[]> {
      if (existing.length) return existing;
      const curated = [
        {
          key: 'demo/curated/shot1_bowl.mp4',
          name: '网络素材1-浓郁汤碗特写.mp4',
          description: 'Wikimedia CC 授权：浓郁面汤特写（高光开场 Hook）',
        },
        {
          key: 'demo/curated/shot2_boil.mp4',
          name: '网络素材2-沸水煮粉过程.mp4',
          description: 'Wikimedia CC 授权：沸腾汤底煮粉过程',
        },
        {
          key: 'demo/curated/shot3_wok.mp4',
          name: '网络素材3-热锅爆炒配料.mp4',
          description: 'Wikimedia CC 授权：大火猛炒香气配料',
        },
        {
          key: 'demo/curated/shot4_plated.mp4',
          name: '网络素材4-成品装盘诱惑.mp4',
          description: 'Wikimedia CC 授权：成品装盘与红油特写',
        },
      ];
      const loaded: Asset[] = [...existing];
      for (const item of curated) {
        const obj = await env.BUCKET!.get(item.key);
        if (!obj) continue;
        const aid = crypto.randomUUID();
        const buf = await obj.arrayBuffer();
        await env.BUCKET!.put(assetKey(id, aid), buf, { httpMetadata: { contentType: 'video/mp4' } });
        const a: Asset = {
          id: aid,
          name: item.name,
          size: buf.byteLength,
          type: 'video/mp4',
          duration: 4.5,
          width: 720,
          height: 1280,
          description: item.description,
        };
        await env
          .DB!.prepare('INSERT INTO studio_assets(id,creation_id,owner,data) VALUES(?,?,?,?)')
          .bind(aid, id, owner, JSON.stringify(a))
          .run();
        loaded.push(a);
      }
      return loaded;
    }
    if (rest === 'load-web-clips' && request.method === 'POST') {
      if (c.recut) throw Error('老片出海请上传自己的成片。');
      const loaded = await loadWebClipsIfEmpty(assets);
      return wrap(
        json({
          assets: loaded,
          message: assets.length
            ? '已有素材，保留当前内容。'
            : loaded.length
              ? `已载入 ${loaded.length} 段示例素材。`
              : '当前未找到内置素材',
        }),
      );
    }
    if (rest === 'one-click' && request.method === 'POST') {
      let body: any = {};
      if (request.body) body = await readJSON(request);
      if (!body || typeof body !== 'object' || Array.isArray(body))
        return wrap(json({ error: '剪辑参数无效，请重新提交。' }, 400));
      if (!assets.length) throw Error('请先上传本地视频。');
      if (c.recut && assets.length !== 1) throw Error('老片出海每次只处理一条原片。');
      const readyAssets = assets;
      if (assets.length && !readyAssets.some((a) => typeof a.duration === 'number' && a.duration >= 0.6)) {
        return wrap(
          json({ error: '你上传的视频还在检测时长中，请稍等几秒待检测完成后再点「一键成片」' }, 400),
        );
      }
      const smart = c.recut || body.style === 'tiktok';
      const ai = smart && body.ai === true;
      if (ai && !creationConfigured(env)) throw Error('请配置文本模型，或取消「AI 编排」使用本地剪辑。');
      const speech =
        c.recut && ai && env.transcribeAsset
          ? await env.transcribeAsset(assetKey(id, assets[0].id)).catch(() => [])
          : [];
      const notice =
        c.recut && ai && !speech.length ? '未取得口播转写，本次依据素材说明与画面检测编排。' : '';
      const basePlan = smart
        ? await direct(c, readyAssets, env, {
            music: body.music !== false,
            ai,
            speech,
            script:
              typeof body.script === 'string'
                ? body.script
                : typeof body.voiceover?.text === 'string'
                  ? body.voiceover.text
                  : undefined,
          })
        : buildOneClickPlan(c, readyAssets);
      if (body?.voiceover !== null) {
        const rawScript =
          !smart && typeof body?.voiceover?.text === 'string' && body.voiceover.text.trim()
            ? body.voiceover.text
            : basePlan.segments
                .map((s) => s.caption)
                .filter(Boolean)
                .join(' ');
        const cleanScript = stripCjk(rawScript).slice(0, 2400);
        if (cleanScript) {
          basePlan.voiceover = {
            text: cleanScript,
            voice: typeof body?.voiceover?.voice === 'string' ? body.voiceover.voice : 'kokoro:af_heart',
            rate: typeof body?.voiceover?.rate === 'string' ? body.voiceover.rate : '+0%',
          };
        }
      }
      const plan = validatePlan(basePlan, readyAssets);
      if (body.previewOnly === true)
        return wrap(
          json({ plan, notice, queued: false, message: '已编排镜头。检查切点和英文字幕后，按时间线导出。' }),
        );
      c.plan = plan;
      const h = await state(env.DB, 'renderer');
      const online = !!h && Date.now() - h.updatedAt <= 90000 && !!env.RENDER_TOKEN;
      if (online) {
        const job = await agent.run('render_video', plan);
        await saveCreation(env.DB, c, owner);
        return wrap(
          json(
            {
              creation: c,
              plan,
              job,
              queued: true,
              notice,
              message: plan.voiceover
                ? '已开始一键剪辑并合成英文口播，请稍候…'
                : '时间线已生成，正在渲染成片',
            },
            202,
          ),
        );
      }
      await saveCreation(env.DB, c, owner);
      return wrap(
        json(
          {
            creation: c,
            plan,
            queued: false,
            notice,
            message: '已自动生成出海时间线与纯英文字幕；本地渲染节点上线后可直接出片',
          },
          200,
        ),
      );
    }
    if (rest === 'render' && request.method === 'POST') {
      const h = await state(env.DB, 'renderer');
      if (!h || Date.now() - h.updatedAt > 90000 || !env.RENDER_TOKEN)
        return wrap(json({ error: '暂时连不上渲染服务。请先保存时间线，重启本地服务后再导出。' }, 503));
      c.plan = await agent.run('generate_edit_plan', await readJSON(request));
      const job = await agent.run('render_video', c.plan);
      await saveCreation(env.DB, c, owner);
      return wrap(json(job, 202));
    }
    if (rest === 'assets' && request.method === 'POST') {
      const headerSize = Number(request.headers.get('content-length') || 0);
      const rawType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const type = rawType === 'video/x-m4v' ? 'video/mp4' : rawType;
      if (
        !request.body ||
        headerSize > 200 * 1024 * 1024 ||
        !['video/mp4', 'video/quicktime', 'video/webm'].includes(type)
      )
        return wrap(json({ error: '请选择200MB以内的MP4 / MOV / WebM' }, 413));
      if (c.recut && assets.length) throw Error('请先移除当前成片或新建项目。');
      if (assets.length >= 20) throw Error('每个创作最多20个素材');
      const aid = crypto.randomUUID(),
        name = decodeURIComponent(request.headers.get('x-file-name') || 'video').slice(0, 200);
      let size = headerSize;
      if (size > 0) {
        await env.BUCKET.put(assetKey(id, aid), request.body, { httpMetadata: { contentType: type } });
      } else {
        const buf = await request.arrayBuffer();
        size = buf.byteLength;
        if (!size || size > 200 * 1024 * 1024)
          return wrap(json({ error: '请选择200MB以内的MP4 / MOV / WebM' }, 413));
        await env.BUCKET.put(assetKey(id, aid), buf, { httpMetadata: { contentType: type } });
      }
      const a: Asset = { id: aid, name, type, size };
      try {
        await env.DB.prepare('INSERT INTO studio_assets(id,creation_id,owner,data) VALUES(?,?,?,?)')
          .bind(aid, id, owner, JSON.stringify(a))
          .run();
      } catch (e) {
        await env.BUCKET.delete(assetKey(id, aid)).catch(() => {});
        throw e;
      }
      return wrap(json(a, 201));
    }

    const am = /^assets\/([^/]+)(?:\/(inspect|frame))?$/.exec(rest);
    if (am) {
      const aid = uuid.parse(am[1]),
        a = assets.find((a) => a.id === aid);
      if (!a) return wrap(json({ error: '素材不存在' }, 404));
      if (am[2] === 'inspect' && request.method === 'POST')
        return wrap(json(await agent.run('analyze_assets', aid), 202));
      if (request.method === 'GET')
        return wrap(
          await fileResponse(
            request,
            env.BUCKET,
            assetKey(id, aid) + (am[2] === 'frame' ? '.jpg' : ''),
            am[2] === 'frame' ? 'image/jpeg' : a.type,
          ),
        );
      if (request.method === 'PATCH') {
        const d = z.object({ description: z.string().max(1500) }).parse(await readJSON(request));
        Object.assign(a, { description: d.description, analysis: d.description, analysisSource: 'manual' });
        await env.DB.prepare('UPDATE studio_assets SET data=? WHERE id=? AND owner=?')
          .bind(JSON.stringify(a), aid, owner)
          .run();
        return wrap(json(a));
      }
      if (!am[2] && request.method === 'DELETE') {
        const active = (await jobsFor(env.DB, id, owner)).some(
          (j) =>
            ['queued', 'running'].includes(j.status) &&
            (j.assetId === aid || j.plan?.segments.some((s) => s.assetId === aid)),
        );
        if (active) return wrap(json({ error: '素材正在检测或渲染中，请稍后删除' }, 409));
        if (c.plan?.segments.some((s) => s.assetId === aid)) {
          const remaining = c.plan.segments.filter((s) => s.assetId !== aid);
          c.plan = remaining.length ? { ...c.plan, segments: remaining, voiceover: undefined } : undefined;
          await saveCreation(env.DB, c, owner);
        }
        await env.DB.prepare('DELETE FROM studio_assets WHERE id=? AND creation_id=? AND owner=?')
          .bind(aid, id, owner)
          .run();
        await env.BUCKET.delete(assetKey(id, aid)).catch(() => {});
        await env.BUCKET.delete(assetKey(id, aid) + '.jpg').catch(() => {});
        return wrap(json({ deleted: true, id: aid }));
      }
    }

    const om = /^outputs\/([^/]+)$/.exec(rest);
    if (om && request.method === 'GET') {
      const jid = uuid.parse(om[1]);
      const row = await env.DB.prepare(
        "SELECT data,updated_at FROM studio_jobs WHERE creation_id=? AND id=? AND status='completed'",
      )
        .bind(id, jid)
        .first();
      if (!row || JSON.parse(row.data).kind !== 'render') return wrap(json({ error: '暂无成片' }, 404));
      return wrap(await fileResponse(request, env.BUCKET, outputKey(id, jid), 'video/mp4'));
    }
    return wrap(json({ error: '接口不存在' }, 404));
  } catch (e) {
    console.warn('PostBridge studio failure', {
      type: e instanceof z.ZodError ? 'invalid_shape' : 'operation_failed',
    });
    return wrap(
      json(
        {
          error:
            e instanceof z.ZodError
              ? '数据格式不完整，请检查填写内容'
              : e instanceof Error
                ? e.message
                : '操作未完成',
        },
        400,
      ),
    );
  }
}
