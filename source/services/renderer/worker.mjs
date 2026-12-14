import { renderVertical } from './vertical.mjs';
import { sampleMoments } from './moments.mjs';
import { spawn } from 'node:child_process';
import { mkdir, writeFile, readFile, stat, rm } from 'node:fs/promises';
import { existsSync, createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { resolve, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const ffmpeg =
  process.env.MAKEMYCLIP_FFMPEG_PATH || (process.platform === 'win32' ? 'ffmpeg' : '/usr/bin/ffmpeg');
const ffprobe = process.env.FFPROBE_PATH || (process.platform === 'win32' ? 'ffprobe' : '/usr/bin/ffprobe');
const origin = process.env.POSTBRIDGE_ORIGIN;
const token = process.env.RENDER_TOKEN;
const root = resolve(process.env.RENDER_WORKSPACE || join(tmpdir(), 'postbridge-renderer'));

const segments = z
  .array(
    z.object({
      assetId: z.string().uuid(),
      shotId: z.string(),
      start: z.number().min(0).max(600),
      end: z.number().positive().max(600),
      caption: z.string().max(250),
      badge: z.string().max(80).optional(),
      speed: z.number().min(1).max(2).optional(),
      zoom: z.number().min(1).max(2).optional(),
      x: z.number().min(0).max(1).optional(),
      y: z.number().min(0).max(1).optional(),
      role: z.enum(['hook','detail','live','reaction']).optional(),
    }),
  )
  .min(1)
  .max(20);

function run(bin, args, cwd, env = {}) {
  return new Promise((done, fail) => {
    const p = spawn(bin, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let out = '',
      err = '';
    const timer = setTimeout(() => p.kill('SIGKILL'), 300000);
    p.stdout.on('data', (b) => (out = (out + b).slice(-100000)));
    p.stderr.on('data', (b) => (err = (err + b).slice(-6000)));
    p.on('error', (e) => {
      clearTimeout(timer);
      fail(e);
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      code === 0
        ? done(out)
        : fail(Error(`${bin.split(/[\\/]/).pop()} failed (${code}): ${err.slice(-300)}`));
    });
  });
}

function probeViaFfmpegStderr(file) {
  return new Promise((done, fail) => {
    const p = spawn(ffmpeg, ['-hide_banner', '-i', file], {
      cwd: dirname(file),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let err = '';
    const timer = setTimeout(() => p.kill('SIGKILL'), 30000);
    p.stderr.on('data', (b) => (err = (err + b).slice(-12000)));
    p.on('error', (e) => {
      clearTimeout(timer);
      fail(e);
    });
    p.on('close', () => {
      clearTimeout(timer);
      const durM = err.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
      const vidM = err.match(
        /Stream\s+#\d+:\d+[^:]*:\s*Video:\s*([a-zA-Z0-9_]+)[^,\n]*,[^\n]*?(\d{2,5})x(\d{2,5})/,
      );
      if (!durM || !vidM) return fail(Error('素材格式、时长或尺寸不支持'));
      const duration = Number(durM[1]) * 3600 + Number(durM[2]) * 60 + Number(durM[3]);
      let width = Number(vidM[2]),
        height = Number(vidM[3]);
      const rotM =
        err.match(/displaymatrix:\s*rotation\s*of\s*(-?\d+(?:\.\d+)?)/i) ||
        err.match(/rotate\s*:\s*(-?\d+)/i);
      if (
        rotM &&
        (Math.abs(Math.round(Number(rotM[1]))) === 90 || Math.abs(Math.round(Number(rotM[1]))) === 270)
      ) {
        [width, height] = [height, width];
      }
      const audio = /Stream\s+#\d+:\d+[^:]*:\s*Audio:/i.test(err);
      if (!Number.isFinite(duration) || duration <= 0 || duration > 600 || width > 7680 || height > 7680)
        return fail(Error('素材格式、时长或尺寸不支持'));
      done({ duration, width, height, codec: vidM[1].toLowerCase(), audio });
    });
  });
}

export async function probe(file) {
  try {
    const d = JSON.parse(
      await run(
        ffprobe,
        [
          '-v',
          'error',
          '-protocol_whitelist',
          'file,pipe',
          '-show_format',
          '-show_streams',
          '-of',
          'json',
          file,
        ],
        dirname(file),
      ),
    );
    const v = d.streams.find((s) => s.codec_type === 'video'),
      duration = Number(d.format.duration);
    if (
      !v ||
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > 600 ||
      v.width > 7680 ||
      v.height > 7680
    )
      throw Error('素材格式、时长或尺寸不支持');
    let width = v.width,
      height = v.height;
    const rotRaw =
      v.tags?.rotate ?? v.side_data_list?.find((sd) => typeof sd.rotation === 'number')?.rotation;
    const rot = Number(rotRaw || 0);
    if (Math.abs(Math.round(rot)) === 90 || Math.abs(Math.round(rot)) === 270)
      [width, height] = [height, width];
    return {
      duration,
      width,
      height,
      codec: v.codec_name,
      audio: d.streams.some((s) => s.codec_type === 'audio'),
    };
  } catch {
    return probeViaFfmpegStderr(file);
  }
}

function wrapText(text, maxWidth = 34) {
  const charW = (ch) => (/[^\x00-\x7f]/.test(ch) ? 2 : 1);
  const strW = (s) => [...s].reduce((n, c) => n + charW(c), 0);
  const lines = [];
  for (const rawLine of text.split('\n')) {
    const tokens = rawLine.match(/[A-Za-z0-9'’—-]+|\s+|[^\x00-\x7f]|./g) || [];
    let line = '',
      w = 0;
    for (const tok of tokens) {
      const tw = strW(tok);
      if (tw > maxWidth) {
        if (line.trim()) lines.push(line.trim());
        for (let i = 0; i < tok.length; i += maxWidth) lines.push(tok.slice(i, i + maxWidth));
        line = '';
        w = 0;
        continue;
      }
      if (w > 0 && w + tw > maxWidth) {
        lines.push(line.trimEnd());
        line = tok.trimStart();
        w = strW(line);
      } else {
        line += tok;
        w += tw;
      }
    }
    if (line.trim()) lines.push(line.trimEnd());
  }
  return lines.join('\n');
}

function pickFont() {
  const candidates =
    process.platform === 'win32'
      ? [
          'C:/Windows/Fonts/msyhbd.ttc',
          'C:/Windows/Fonts/msyh.ttc',
          'C:/Windows/Fonts/arialbd.ttf',
          'C:/Windows/Fonts/arial.ttf',
          'C:/Windows/Fonts/segoeui.ttf',
        ]
      : [
          '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
          '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
          '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
        ];
  const found = candidates.find((f) => existsSync(f));
  if (!found) return '';
  return found.replace(/\\/g, '/').replace(/^([A-Za-z]):/, '$1\\:');
}

async function resolveVoiceoverMp3(voiceover, work, logs) {
  if (!voiceover) return null;
  if (voiceover.localPath && existsSync(voiceover.localPath)) return voiceover.localPath;
  if (!origin) return null;
  const voPath = resolve(work, 'voiceover.mp3');
  const download = async (id) => {
    if (!/^[a-f0-9-]{36}$/i.test(id)) return null;
    const response = await fetch(origin + '/api/tts/audio/' + id, {
      signal: AbortSignal.timeout(30000),
      redirect: 'error',
    });
    if (!response.ok || !response.body) return null;
    await pipeline(Readable.fromWeb(response.body), createWriteStream(voPath));
    return (await stat(voPath)).size > 100 ? voPath : null;
  };
  try {
    if (voiceover.audioId && (await download(voiceover.audioId).catch(() => null))) return voPath;
    if (!voiceover.text?.trim()) return null;
    const response = await fetch(origin + '/api/tts/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: voiceover.text, voice: voiceover.voice, rate: voiceover.rate }),
      signal: AbortSignal.timeout(300000),
      redirect: 'error',
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (!data.ok) return null;
    logs.push(
      data.engine === 'kokoro-82m'
        ? 'Kokoro 本地配音'
        : data.engine === 'edge-multilingual-fallback'
          ? '本地音色不可用，已切换至 Edge 配音'
          : 'Edge 配音',
    );
    return download(data.id).catch(() => null);
  } catch {
    return null;
  }
}

async function audioSeconds(file, work) {
  try {
    const duration = Number(
      await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], work),
    );
    if (Number.isFinite(duration) && duration > 0) return duration;
  } catch {}
  // Windows imageio-ffmpeg bundles FFmpeg without FFprobe.
  const duration = await run(
    ffmpeg,
    ['-v', 'error', '-i', file, '-progress', 'pipe:1', '-f', 'null', '-'],
    work,
  );
  return Number([...duration.matchAll(/out_time_us=(\d+)/g)].at(-1)?.[1]) / 1e6;
}

export async function renderPlan(plan, files, work) {
  const ss = segments.parse(plan.segments);
  if (ss.reduce((n, s) => n + s.end - s.start, 0) > 180) throw Error('成片过长');
  await mkdir(work, { recursive: true });
  if (plan.style === 'tiktok') {
    const out = await renderVertical({...plan,segments:ss}, files, work,
      {run, ffmpeg, probe, resolveVoiceoverMp3, audioSeconds});
    return verifyOutput(out.path, work, out.logs);
  }
  const clips = [],
    logs = [];
  const font = pickFont();
  const fontArg = font ? `fontfile='${font}':` : '';

  for (const [i, s] of ss.entries()) {
    if (s.end - s.start < 0.2 - 1e-8 || s.end - s.start > 30 || !files[s.assetId])
      throw Error('剪辑区间或素材无效');
    const source = files[s.assetId],
      meta = await probe(source);
    if (s.start >= meta.duration || s.end > meta.duration + 0.02) throw Error('素材不足以覆盖分镜');
    const clampedEnd = Math.min(s.end, meta.duration);
    const dst = resolve(work, `segment-${i}.mp4`);
    const captionFile = resolve(work, `caption-${i}.txt`);

    const caption = s.caption
      .replace(/[^\p{Script=Latin}\d\s.,!?%&:'’"()\-–—]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    await writeFile(captionFile, wrapText(caption, 34), 'utf8');
    const filters = [
      'scale=1080:1920:force_original_aspect_ratio=increase',
      'crop=1080:1920',
      'setsar=1',
      'fps=30',
    ];

    if (caption) {
      filters.push(
        `drawtext=${fontArg}textfile=caption-${i}.txt:expansion=none:fontsize=46:fontcolor=white:box=1:boxcolor=black@0.58:boxborderw=22:x=(w-text_w)/2:y=h-text_h-250`,
      );
    }

    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-threads',
      '2',
      '-filter_threads',
      '1',
      '-ss',
      String(s.start),
      '-i',
      source,
    ];
    if (!meta.audio) args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
    args.push(
      '-t',
      String(Math.max(0.2, clampedEnd - s.start)),
      '-map',
      '0:v:0',
      '-map',
      meta.audio ? '0:a:0' : '1:a:0',
      '-vf',
      filters.join(','),
      '-af',
      'aresample=48000,apad',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      dst,
    );
    await run(ffmpeg, args, work);
    clips.push(dst);
    logs.push(`镜头${i + 1}：裁切1080×1920与纯英文字幕合成完成`);
  }

  const stitchedPath = resolve(work, 'stitched.mp4');
  if (clips.length === 1) {
    await run(
      ffmpeg,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        clips[0],
        '-c',
        'copy',
        '-movflags',
        '+faststart',
        stitchedPath,
      ],
      work,
    );
  } else {
    const listFile = resolve(work, 'concat.txt');
    await writeFile(
      listFile,
      clips.map((c) => `file '${c.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'),
      'utf8',
    );
    await run(
      ffmpeg,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        listFile,
        '-c',
        'copy',
        '-movflags',
        '+faststart',
        stitchedPath,
      ],
      work,
    );
  }

  const finalPath = resolve(work, 'final-output.mp4');
  const voFile = await resolveVoiceoverMp3(plan.voiceover, work, logs);
  if (voFile) {
    try {
      const seconds = await audioSeconds(voFile, work);
      const available = (await probe(stitchedPath)).duration;
      if (!Number.isFinite(seconds) || seconds <= 0) throw Error('无有效音轨');
      const speed = Math.max(1, seconds / Math.max(0.1, available - 0.06));
      if (speed > 1.5) {
        logs.push(`口播长 ${seconds.toFixed(1)} 秒，画面长 ${available.toFixed(1)} 秒，请缩短口播或延长镜头`);
        throw Error('口播过长');
      }
      await run(
        ffmpeg,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-y',
          '-i',
          stitchedPath,
          '-i',
          voFile,
          '-filter_complex',
          `[0:a]volume=0.22[bg];[1:a]aresample=48000,atempo=${speed.toFixed(5)},loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,afade=t=in:st=0:d=0.04[vo];[bg][vo]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[aout]`,
          '-map',
          '0:v:0',
          '-map',
          '[aout]',
          '-c:v',
          'copy',
          '-c:a',
          'aac',
          '-ar',
          '48000',
          '-ac',
          '2',
          '-movflags',
          '+faststart',
          finalPath,
        ],
        work,
      );
      logs.push('英文口播配音已混入成片（原声自动压低保留现场感）');
    } catch (err) {
      console.warn(
        '[Renderer] voiceover mix failed, falling back to stitched video:',
        err instanceof Error ? err.message : String(err),
      );
      await run(
        ffmpeg,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-y',
          '-i',
          stitchedPath,
          '-c',
          'copy',
          '-movflags',
          '+faststart',
          finalPath,
        ],
        work,
      );
      logs.push('口播混音暂未完成，已保留原声成片');
    }
  } else {
    await run(
      ffmpeg,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        stitchedPath,
        '-c',
        'copy',
        '-movflags',
        '+faststart',
        finalPath,
      ],
      work,
    );
    if (plan.voiceover) logs.push('口播配音暂未连通，已保留原声成片');
  }

  return verifyOutput(finalPath, work, logs);
}

async function verifyOutput(finalPath, work, logs) {
  const previewPath = resolve(work, 'preview.jpg');
  await run(
    ffmpeg,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-ss',
      '0.2',
      '-i',
      finalPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=540:-2',
      previewPath,
    ],
    work,
  );
  const meta = await probe(finalPath);
  if (meta.width !== 1080 || meta.height !== 1920 || meta.codec !== 'h264' || !meta.audio)
    throw Error('成片校验失败');
  logs.push('FFmpeg 拼接与 1080P 竖屏导出完成', '成片参数校验通过');
  return { path: finalPath, preview: previewPath, ...meta, logs };
}

async function request(path, options = {}) {
  const r = await fetch(origin + '/api/studio/bridge' + path, {
    ...options,
    headers: { Authorization: 'Bearer ' + token, ...options.headers },
    signal: AbortSignal.timeout(120000),
    redirect: 'error',
  });
  if (!r.ok) throw Error('Bridge HTTP ' + r.status);
  return r;
}
async function json(path, body) {
  return (
    await request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  ).json();
}
async function upload(path, file, type) {
  return request(path, {
    method: 'PUT',
    headers: { 'Content-Type': type, 'Content-Length': String((await stat(file)).size) },
    body: createReadStream(file),
    duplex: 'half',
  });
}

async function workJob(job) {
  const work = resolve(root, job.id);
  await mkdir(work, { recursive: true });
  let heartbeat;
  let pinging = false;
  try {
    heartbeat = setInterval(async () => {
      if (pinging) return;
      pinging = true;
      try {
        await json('/heartbeat', { jobId: job.id });
      } catch {
      } finally {
        pinging = false;
      }
    }, 30000);
    const files = {},
      required =
        job.kind === 'inspect'
          ? [job.assetId]
          : [...new Set(segments.parse(job.plan.segments).map((s) => s.assetId))];
    for (const aid of required) {
      z.string().uuid().parse(aid);
      const response = await request(`/jobs/${job.id}/assets/${aid}`),
        file = resolve(work, aid + '.media');
      await pipeline(Readable.fromWeb(response.body), createWriteStream(file));
      files[aid] = file;
    }
    if (job.kind === 'inspect') {
      const file = files[job.assetId],
        meta = await probe(file),
        frames = [];
      if (meta.duration < 0.6) throw Error('素材至少需要 0.6 秒，请换用更长的视频');
      const moments = await sampleMoments(run, ffmpeg, file, meta.duration, work).catch(() => []);
      let frame;
      for (const [i, fraction] of [0.15, 0.5, 0.85].entries()) {
        const fp = resolve(work, `sample-${i}.jpg`);
        await run(
          ffmpeg,
          [
            '-v',
            'error',
            '-y',
            '-ss',
            String(Math.max(0, Math.min(meta.duration * fraction, meta.duration - 0.15))),
            '-i',
            file,
            '-frames:v',
            '1',
            '-vf',
            'scale=640:-2',
            fp,
          ],
          work,
        );
        frames.push({ time: meta.duration * fraction, image: (await readFile(fp)).toString('base64') });
        if (i === 1) frame = fp;
      }
      await upload(`/jobs/${job.id}/frame`, frame, 'image/jpeg');
      let vision = { analysis: null };
      try {
        vision = await json(`/jobs/${job.id}/vision`, { frames });
      } catch {}
      await json(`/jobs/${job.id}/complete`, {
        status: 'completed',
        moments,
        duration: meta.duration,
        width: meta.width,
        height: meta.height,
        logs: [
          'FFmpeg 元数据提取完成',
          '3 个真实采样帧提取完成',
          moments.length ? '已定位 ' + moments.length + ' 个候选切点' : '动作扫描不可用，将按时长编排',
          vision.analysis ? '多模态采样帧分析完成' : '视觉分析不可用，可填写真实素材描述',
        ],
        ...(vision.analysis ? { analysis: vision.analysis, analysisSource: 'vision-frames' } : {}),
      });
    } else {
      const out = await renderPlan(job.plan, files, work);
      await upload(`/jobs/${job.id}/output`, out.path, 'video/mp4');
      await json(`/jobs/${job.id}/complete`, {
        status: 'completed',
        duration: out.duration,
        width: out.width,
        height: out.height,
        logs: out.logs,
      });
    }
  } catch (e) {
    console.error('job failed', job.id, e.message);
    await json(`/jobs/${job.id}/complete`, {
      status: 'failed',
      error: String(e.message).slice(0, 400),
      logs: ['执行未完成，素材与时间线已保留'],
    }).catch(() => {});
  } finally {
    clearInterval(heartbeat);
    await rm(work, { recursive: true, force: true });
  }
}

function isAllowedOrigin(value) {
  try {
    const u = new URL(value);
    return (
      u.protocol === 'https:' ||
      (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))
    );
  } catch {
    return false;
  }
}

const isEntry =
  process.argv[1] &&
  resolve(process.argv[1]).toLowerCase() === resolve(fileURLToPath(import.meta.url)).toLowerCase();
if (isEntry) {
  if (!origin || !token || !isAllowedOrigin(origin))
    throw Error('Set HTTPS (or localhost) POSTBRIDGE_ORIGIN and RENDER_TOKEN');
  await mkdir(root, { recursive: true });
  await run(ffmpeg, ['-version'], root);
  console.info('[Renderer] PostBridge 本地 FFmpeg 渲染节点已上线:', ffmpeg);
  while (true) {
    try {
      const { job } = await json('/claim', {});
      if (job) await workJob(job);
    } catch (e) {
      console.error('[Renderer]', e.message);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}
