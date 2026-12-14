import { liveRequest, type Settings } from './live';
type Binding = Settings & { ASSETS: { fetch(req: Request): Promise<Response> } };
export default {
  async fetch(req: Request, env: Binding) {
    if (new URL(req.url).pathname.startsWith('/api/')) return liveRequest(req, env);
    return env.ASSETS.fetch(req);
  },
  async scheduled(_event: unknown, env: Binding) {
    await env.DB.prepare('DELETE FROM pb_quota WHERE expires_at < ?')
      .bind(Math.floor(Date.now() / 1000))
      .run();
    await env.DB.prepare('DELETE FROM metrics WHERE collected_at < ?')
      .bind(Date.now() - 7 * 86400000)
      .run();
  },
};
