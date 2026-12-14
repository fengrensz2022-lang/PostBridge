import type { Env } from '../server/api';
import { isAllowedSelfHostedUrl } from '../server/selfhosted-tiktok';

// Local Node process only. Never serve this endpoint through a public deployment.
export function localSettings(defaults: Env, port: string) {
  let current: Env = defaults;
  const hosts = new Set(['localhost:' + port, '127.0.0.1:' + port]);
  function reply(data: unknown, status = 200) {
    return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
  }
  return {
    env: () => current,
    async configure(req: Request) {
      const u = new URL(req.url);
      if (!hosts.has(u.host) || u.protocol !== 'http:') return reply({}, 403);
      if (req.method === 'GET')
        return reply({
          ai: !!current.AI_API_KEY,
          tavily: !!current.TAVILY_API_KEY,
          aiModel: current.AI_MODEL || 'deepseek-flash',
          aiBaseUrl: current.AI_BASE_URL || 'https://api.deepseek.com',
          tiktokApiUrl:
            current === defaults
              ? ''
              : current.TIKTOK_API_URL === defaults.TIKTOK_API_URL
                ? ''
                : current.TIKTOK_API_URL,
        });
      if (
        req.method !== 'POST' ||
        req.headers.get('origin') !== u.origin ||
        !req.headers.get('content-type')?.startsWith('application/json')
      )
        return reply({}, 403);
      try {
        const { settings: s } = await req.json();
        if (s === null) {
          current = defaults;
          return reply({ ok: true });
        }
        for (const k of ['aiKey', 'tavilyKey', 'aiBaseUrl', 'aiModel', 'tiktokApiUrl'])
          if (typeof s[k] !== 'string' || s[k].length > 512) return reply({}, 400);
        const base = (s.aiBaseUrl.trim() || 'https://api.deepseek.com').replace(/\/+$/, '');
        const url = new URL(base);
        if (url.protocol !== 'https:' || url.search || url.hash || url.username || url.password)
          return reply({}, 400);
        if (
          current.AI_API_KEY &&
          !s.aiKey.trim() &&
          base !== (current.AI_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '')
        )
          return reply({}, 400);
        const tiktok = s.tiktokApiUrl.trim();
        if (tiktok && !isAllowedSelfHostedUrl(tiktok)) return reply({}, 400);
        current = {
          ...defaults,
          AI_API_KEY: s.aiKey.trim() || current.AI_API_KEY,
          AI_MODEL: s.aiModel.trim() || 'deepseek-flash',
          AI_BASE_URL: base,
          TAVILY_API_KEY: s.tavilyKey.trim() || current.TAVILY_API_KEY,
          TIKTOK_API_URL: tiktok || defaults.TIKTOK_API_URL,
        };
        return reply({ ok: true });
      } catch {
        return reply({}, 400);
      }
    },
  };
}
