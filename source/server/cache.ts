export const TTL = 24 * 60 * 60 * 1000;
export interface CacheStore {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
}
export class MemoryCache implements CacheStore {
  private items = new Map<string, { at: number; value: unknown }>();
  constructor(private now = Date.now) {}
  async get<T>(key: string) {
    const v = this.items.get(key);
    if (!v || this.now() - v.at >= TTL) {
      this.items.delete(key);
      return null;
    }
    return v.value as T;
  }
  async set(key: string, value: unknown) {
    if (this.items.size >= 300) this.items.delete(this.items.keys().next().value!);
    this.items.set(key, { at: this.now(), value });
  }
}
export class EdgeCache implements CacheStore {
  private fallback = new MemoryCache();
  constructor(private cache: Cache) {}
  private req(key: string) {
    return new Request(`https://postbridge-cache.internal/v1/${key}`);
  }
  async get<T>(key: string) {
    try {
      const r = await this.cache.match(this.req(key));
      if (r) return (await r.json()) as T;
    } catch {
      console.warn('Search cache read unavailable; using in-memory fallback.');
    }
    return this.fallback.get<T>(key);
  }
  async set(key: string, value: unknown) {
    await this.fallback.set(key, value);
    try {
      await this.cache.put(
        this.req(key),
        new Response(JSON.stringify(value), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' },
        }),
      );
    } catch {
      console.warn('Search cache write unavailable; using in-memory fallback.');
    }
  }
}
export class Limiter {
  private buckets = new Map<string, { count: number; until: number }>();
  constructor(private now = Date.now) {}
  take(key: string, max: number, window: number, amount = 1) {
    const now = this.now();
    let b = this.buckets.get(key);
    if (!b || b.until <= now) b = { count: 0, until: now + window };
    if (b.count + amount > max) return Math.ceil((b.until - now) / 1000);
    b.count += amount;
    this.buckets.set(key, b);
    if (this.buckets.size > 3000)
      for (const [k, v] of this.buckets) if (v.until <= now) this.buckets.delete(k);
    return 0;
  }
}
export async function digest(value: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(hash)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
