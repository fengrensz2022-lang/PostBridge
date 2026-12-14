import {demo,live} from './mode';
import {getSnapshot} from './portfolio';
import type { DiscoveryData } from './discovery';
import { apiSettingsHeaders } from 'pb-settings';
const pending = new Map<string, Promise<DiscoveryData>>();
export function fetchDiscovery(
  keyword: string,
  terms?: string[],
  supplement = false,
  bypassCache = false,
  limit = 100,
  signal?: AbortSignal,
): Promise<DiscoveryData> {
  if(demo)return Promise.resolve(getSnapshot());
  const key = JSON.stringify([keyword, terms, supplement, bypassCache, limit]);
  if (!signal && !bypassCache && pending.has(key)) return pending.get(key)!;
  const task = fetch('/api/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...apiSettingsHeaders() },
    body: JSON.stringify({ keyword, terms, supplement, bypassCache, limit, platform: 'TikTok' }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(185000)]) : AbortSignal.timeout(185000),
  })
    .then(async (r) => {
      let data: { error?: string } | null = null;
      if(live && r.status===401)window.dispatchEvent(new Event('pb-expired'));
      const text = await r.text();
      try {
        data = JSON.parse(text) as { error?: string };
      } catch {
        throw new Error(`无法读取检索结果（HTTP ${r.status}），请检查本地检索服务后重试。`);
      }
      if (!r.ok) throw new Error(data?.error || `搜索暂时不可用（HTTP ${r.status}），请稍后重试。`);
      if (!data || !Array.isArray((data as DiscoveryData).posts)) throw Error('搜索结果不完整，请重新检索。');
      return data as DiscoveryData;
    })
    .catch((error) => {
      if (error.name === 'TimeoutError') throw Error('检索超时，请减少检索数量后重试。');
      if (error instanceof TypeError) throw Error('无法连接搜索服务，请检查网络和本地服务。');
      throw error;
    })
    .finally(() => {
      if (pending.get(key) === task) pending.delete(key);
    });
  if (!signal) pending.set(key, task);
  return task;
}

export function searchHref(keyword: string, mode: 'text' | 'image' = 'text', terms?: string[]) {
  const params = new URLSearchParams({ q: keyword, mode });
  if (terms) params.set('terms', JSON.stringify(terms));
  return '/search?' + params.toString();
}
