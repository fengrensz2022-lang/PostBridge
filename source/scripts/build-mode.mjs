import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, readFileSync, copyFileSync, statSync, readdirSync } from 'node:fs';
const mode = process.argv[2];
if (!['demo', 'live'].includes(mode)) throw Error('Unknown mode');
for (const f of [
  'snapshot.json',
  'luosifen-posts.json',
  'search-archive.json',
  'recipe.json',
  'luosifen.mp4',
  'luosifen-preview.mp4',
  ...Array.from({ length: 10 }, (_, i) => 'clips/' + String(i + 1).padStart(2, '0') + '.mp4'),
])
  if (!existsSync('public/case/' + f)) throw Error('Missing ' + f);
const build = spawnSync(process.execPath, ['node_modules/next/dist/bin/next', 'build'], {
  stdio: 'inherit',
  env: { ...process.env, PB_MODE: mode },
});
if (build.status !== 0) process.exit(build.status ?? 1);
// Windows exports can nest the page segment under __next.<route>/.
for (const route of readdirSync('out')) {
  const base = 'out/' + route + '/__next.' + route;
  const nested = base + '/__PAGE__.txt';
  if (existsSync(nested) && !existsSync(base + '.__PAGE__.txt'))
    copyFileSync(nested, base + '.__PAGE__.txt');
}
mkdirSync('out/case/frames',{recursive:true});
for(const name of readdirSync('demo-media/preview')) if(/^\d{2}\.jpg$/.test(name))copyFileSync('demo-media/preview/'+name,'out/case/frames/'+name);
// Keep the large speech engine off the initial page and use the matching local ONNX runtime.
for (const ext of ['mjs','wasm']){
  const name='ort-wasm-simd-threaded.jsep.'+ext;
  copyFileSync('node_modules/onnxruntime-web/dist/'+name,'out/'+name);
}
if (mode === 'demo') writeFileSync('out/.nojekyll', '');
if (mode === 'live') copyFileSync('cloudflare/luosifen-web.mp4', 'out/case/luosifen.mp4');
for (const path of readdirSync('out', { recursive: true })) {
  if (mode === 'live' && statSync('out/' + path).size > 25 * 1024 * 1024)
    throw Error('Asset too large: ' + path);
  if (!/\.(js|html|json|txt)$/.test(path)) continue;
  const s = readFileSync('out/' + path, 'utf8');
  for (const m of [
    'postbridge-api-settings-v1',
    '/api/local-settings',
    'pb-api-btn',
    '/api/unlock',
    '体验码',
    'API 设置',
    'X-PB-AI-Key',
    'API 密钥设置',
    'X-PB-Tavily-Key',
    'X-PB-AI-Base-URL',
    ...['AI_API_KEY', 'DEEPSEEK_API_KEY', 'TAVILY_API_KEY', 'PB_SESSION_SECRET', 'PB_ACCESS_CODE']
      .map((k) => process.env[k])
      .filter((x) => x && x.length >= 10),
  ])
    if (s.includes(m)) throw Error('Credential code in ' + path);
}
console.log('Public bundle credential check passed');
