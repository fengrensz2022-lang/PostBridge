import { createAPI, type Env } from './api';
import { EdgeCache, MemoryCache } from './cache';
declare const __ASSETS__: Record<string, { body: string; type: string }>;
declare const caches: CacheStorage & { default: Cache };
let api: ReturnType<typeof createAPI>;
export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      if (!api) {
        let cache;
        try {
          cache =
            typeof caches !== 'undefined'
              ? new EdgeCache(await caches.open('postbridge-search-v1'))
              : new MemoryCache();
        } catch {
          cache = new MemoryCache();
        }
        api = createAPI({ cache });
      }
      return api(request, env);
    }
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
    const path = url.pathname === '/' ? '/index.html' : url.pathname.replace(/\/$/, '');
    const asset = __ASSETS__[path] || __ASSETS__[path + '.html'] || __ASSETS__[path + '/index.html'];
    if (!asset) return new Response('Not found', { status: 404 });
    const bytes = Uint8Array.from(atob(asset.body), (c) => c.charCodeAt(0));
    return new Response(request.method === 'HEAD' ? null : bytes, {
      headers: {
        'Content-Type': asset.type,
        'Cache-Control': path.startsWith('/_next/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
      },
    });
  },
};
