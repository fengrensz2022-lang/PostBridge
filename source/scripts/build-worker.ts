import { existsSync } from 'node:fs';
import { readdir, readFile, mkdir, cp } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
const assets: Record<string, { body: string; type: string }> = {};
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
async function collect(dir: string) {
  for (const f of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, f.name);
    if(dir==='out' && f.name==='case')continue;
    if (f.isDirectory()) await collect(file);
    else {
      assets['/' + path.relative('out', file).split(path.sep).join('/')] = {
        body: (await readFile(file)).toString('base64'),
        type: mime[path.extname(file)] || 'application/octet-stream',
      };
    }
  }
}
await collect('out');
await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
if(existsSync('.openai/hosting.json'))await cp('.openai/hosting.json', 'dist/.openai/hosting.json');
await build({
  entryPoints: ['server/worker.ts'],
  outfile: 'dist/server/index.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  define: { __ASSETS__: JSON.stringify(assets) },
});
console.log(`Worker built with ${Object.keys(assets).length} Next.js assets.`);
