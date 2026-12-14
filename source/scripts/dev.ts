import { localSettings } from './local-settings';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createServer } from 'node:http';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import nextEnv from '@next/env';
import { createAPI, type Env } from '../server/api';
import { createLocalStudioEnv } from './local-studio-env';
import { resolveBestFetcher } from './local-proxy-fetch';
import { searchViaTikwm } from '../server/tikwm-search';
import { createLocalTtsService } from './local-tts';
import { createLocalTranscribeService } from './local-transcribe';

nextEnv.loadEnvConfig(process.cwd());
const apiPort = Number(process.env.POSTBRIDGE_API_PORT || '8798');
const port =
  process.env.PORT ||
  (process.argv.includes('--port') ? process.argv[process.argv.indexOf('--port') + 1] : '3030');

const { fetcher, mode } = await resolveBestFetcher();
const ttsService = createLocalTtsService(process.cwd());
const transcribeVideo = createLocalTranscribeService(process.cwd());

console.log(`[PostBridge v45] 网络通道：${mode} (Node ${process.version})`);
if (process.env.TIKTOK_API_URL) console.log('[PostBridge v45] 已配置本地 TikTok 数据源');
console.log('[PostBridge v45] 配音和转写在首次使用时加载。');

const handle = createAPI({
  fetcher,
  tikwmSearch: (keyword, terms, limit) => searchViaTikwm(keyword, terms, limit, fetcher),
  ttsGenerate: ttsService.generate,
  ttsReadAudio: ttsService.readAudio,
  transcribeVideo,
});
const studioEnv = createLocalStudioEnv();
const env: Env = { ...(process.env as Env), ...studioEnv };
const localConfig = localSettings(env, port);

const backend = createServer(async (req, res) => {
  try {
    const isMedia = /\/(assets|output|frame)(?:\?|$)/.test(req.url || '');
    const maxBytes = isMedia ? 200 * 1024 * 1024 : req.url?.startsWith('/api/studio/') ? 2500000 : 256000;
    if (Number(req.headers['content-length']) > maxBytes) {
      res.writeHead(413, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: isMedia ? '视频不能超过 200 MB。' : '请求内容过长。' }));
      return;
    }
    async function* limited() {
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > maxBytes) throw Error('请求超过大小限制');
        yield chunk;
      }
    }
    const host = req.headers['x-forwarded-host'] || req.headers.host || `127.0.0.1:${apiPort}`;
    const protocol = req.headers['x-forwarded-proto'] || 'http';
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (v) headers.set(k, Array.isArray(v) ? v.join(',') : v);
    }
    const method = req.method || 'GET';
    const body = ['GET', 'HEAD'].includes(method)
      ? undefined
      : Readable.toWeb(Readable.from(limited(), { objectMode: false }));
    const request = new Request(`${protocol}://${host}${req.url}`, {
      method,
      headers,
      body,
      duplex: 'half',
    } as RequestInit);
    const result =
      new URL(request.url).pathname === '/api/local-settings'
        ? await localConfig.configure(request)
        : await handle(request, localConfig.env());
    res.writeHead(result.status, Object.fromEntries(result.headers));
    if (result.body) await pipeline(Readable.fromWeb(result.body as any), res);
    else res.end();
  } catch (e) {
    if (res.destroyed || res.headersSent) {
      res.destroy();
      return;
    }
    console.error('Local dev backend error:', e instanceof Error ? e.name : 'unknown');
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: '本地服务异常' }));
  }
});

let worker: ChildProcess | null = null;
backend.listen(apiPort, '127.0.0.1', () => {
  console.log(`[PostBridge v45] 本地 API 与 Studio 存储已就绪 (http://127.0.0.1:${apiPort})`);
  console.log(`[PostBridge v45] 网页地址：http://localhost:${port}`);
  const workerPath = join(process.cwd(), 'services', 'renderer', 'worker.mjs');
  if (existsSync(workerPath)) {
    worker = spawn('node', [workerPath], {
      env: {
        ...process.env,
        POSTBRIDGE_ORIGIN: `http://127.0.0.1:${apiPort}`,
        RENDER_TOKEN: studioEnv.RENDER_TOKEN!,
      },
      stdio: 'inherit',
    });
    worker.on('error', (err) =>
      console.warn('[Renderer] 本地渲染进程启动失败（请确认已安装 ffmpeg）:', err.message),
    );
  }
});

const child = spawn(
  'node',
  ['node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', port],
  {
    env: { ...process.env, POSTBRIDGE_API_PORT: String(apiPort) },
    stdio: 'inherit',
  },
);

function shutdown(signal: NodeJS.Signals) {
  child.kill(signal);
  worker?.kill(signal);
  backend.close();
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => shutdown(signal));
child.on('exit', (code) => {
  worker?.kill();
  backend.close();
  process.exit(code || 0);
});
