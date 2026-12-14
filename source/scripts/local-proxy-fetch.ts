import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import zlib from 'node:zlib';

const COMMON_PROXY_PORTS = [7890, 7897, 7899, 10809, 10808, 1081, 8888, 8080];

function parseProxyUrl(raw: string): { host: string; port: number } | null {
  try {
    const u = new URL(raw.includes('://') ? raw : `http://${raw}`);
    const port = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
    if (!u.hostname || !Number.isFinite(port)) return null;
    return { host: u.hostname, port };
  } catch {
    return null;
  }
}

function connectTunnel(
  proxy: { host: string; port: number },
  targetHost: string,
  targetPort: number,
  timeoutMs: number,
): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(proxy.port, proxy.host);
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('proxy_connect_timeout'));
    }, timeoutMs);

    socket.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    socket.once('connect', () => {
      socket.write(
        `CONNECT ${targetHost}:${targetPort} HTTP/1.1\r\nHost: ${targetHost}:${targetPort}\r\nConnection: keep-alive\r\n\r\n`,
      );
      let buf = '';
      const onData = (chunk: Buffer) => {
        buf += chunk.toString('latin1');
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        socket.off('data', onData);
        clearTimeout(timer);
        const statusLine = buf.slice(0, buf.indexOf('\r\n'));
        if (!/^HTTP\/1\.[01]\s+200\b/i.test(statusLine)) {
          socket.destroy();
          reject(new Error(`proxy_tunnel_failed:${statusLine}`));
          return;
        }
        const leftover = buf.slice(idx + 4);
        if (leftover.length) socket.unshift(Buffer.from(leftover, 'latin1'));
        resolve(socket);
      };
      socket.on('data', onData);
    });
  });
}

function decodeBody(buf: Buffer, encoding: string | undefined): Buffer {
  const enc = (encoding || '').toLowerCase().trim();
  if (!enc || enc === 'identity') return buf;
  try {
    if (enc.includes('gzip')) return zlib.gunzipSync(buf);
    if (enc.includes('deflate')) return zlib.inflateSync(buf);
    if (enc.includes('br')) return zlib.brotliDecompressSync(buf);
  } catch {
    return buf;
  }
  return buf;
}

export function createProxyFetcher(proxyRaw: string): typeof fetch {
  const proxy = parseProxyUrl(proxyRaw);
  if (!proxy) return fetch;

  return async function proxyFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const reqObj = input instanceof Request ? input : null;
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(urlStr);

    // Localhost requests never go through the proxy
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
      return fetch(input, init);
    }

    const method = (init?.method || reqObj?.method || 'GET').toUpperCase();
    const hdrs = new Headers(reqObj?.headers);
    if (init?.headers) {
      new Headers(init.headers).forEach((v, k) => hdrs.set(k, v));
    }
    if (!hdrs.has('accept-encoding')) hdrs.set('accept-encoding', 'gzip, deflate, br');

    let bodyBuf: Buffer | undefined;
    const rawBody = init?.body;
    if (rawBody !== undefined && rawBody !== null && method !== 'GET' && method !== 'HEAD') {
      if (typeof rawBody === 'string') bodyBuf = Buffer.from(rawBody, 'utf-8');
      else if (rawBody instanceof Uint8Array || Buffer.isBuffer(rawBody)) bodyBuf = Buffer.from(rawBody);
      else if (rawBody instanceof ArrayBuffer) bodyBuf = Buffer.from(new Uint8Array(rawBody));
      else return fetch(input, init);
    } else if (reqObj && !['GET', 'HEAD'].includes(method) && reqObj.body) {
      bodyBuf = Buffer.from(await reqObj.arrayBuffer());
    }

    const runOnce = (targetUrl: URL): Promise<Response> =>
      new Promise(async (resolve, reject) => {
        const signal = init?.signal || reqObj?.signal;
        if (signal?.aborted) {
          reject(signal.reason || new DOMException('Aborted', 'AbortError'));
          return;
        }

        let socket: net.Socket | undefined;
        let tlsSocket: tls.TLSSocket | undefined;
        const onAbort = () => {
          tlsSocket?.destroy();
          socket?.destroy();
          reject(signal?.reason || new DOMException('Aborted', 'AbortError'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });

        try {
          const isHttps = targetUrl.protocol === 'https:';
          const targetPort = Number(targetUrl.port || (isHttps ? 443 : 80));
          const reqHeaders: Record<string, string> = {};
          hdrs.forEach((v, k) => {
            reqHeaders[k] = v;
          });
          if (bodyBuf && !reqHeaders['content-length']) {
            reqHeaders['content-length'] = String(bodyBuf.length);
          }

          if (isHttps) {
            socket = await connectTunnel(proxy, targetUrl.hostname, targetPort, 8000);
            tlsSocket = tls.connect({ socket, servername: targetUrl.hostname });
            const agent = new https.Agent({ keepAlive: false });
            (agent as any).createConnection = () => tlsSocket!;

            const req = https.request(
              {
                hostname: targetUrl.hostname,
                port: targetPort,
                path: targetUrl.pathname + targetUrl.search,
                method,
                headers: reqHeaders,
                agent,
              },
              (res) => {
                const chunks: Buffer[] = [];
                res.on('data', (c) => chunks.push(c));
                res.on('end', () => {
                  signal?.removeEventListener('abort', onAbort);
                  const raw = Buffer.concat(chunks);
                  const decoded = method === 'HEAD' ? raw : decodeBody(raw, res.headers['content-encoding']);
                  const respHeaders = new Headers();
                  for (const [k, v] of Object.entries(res.headers)) {
                    if (v === undefined) continue;
                    if (['content-encoding', 'content-length', 'transfer-encoding'].includes(k.toLowerCase()))
                      continue;
                    if (Array.isArray(v)) v.forEach((item) => respHeaders.append(k, item));
                    else respHeaders.set(k, v);
                  }
                  const status = res.statusCode || 502;
                  const emptyBody = status === 204 || status === 304 || method === 'HEAD';
                  resolve(
                    new Response(emptyBody ? null : new Uint8Array(decoded), {
                      status,
                      statusText: res.statusMessage || '',
                      headers: respHeaders,
                    }),
                  );
                });
                res.on('error', (err) => {
                  signal?.removeEventListener('abort', onAbort);
                  reject(err);
                });
              },
            );
            req.on('error', (err) => {
              signal?.removeEventListener('abort', onAbort);
              reject(err);
            });
            if (bodyBuf) req.write(bodyBuf);
            req.end();
          } else {
            const req = http.request(
              {
                hostname: proxy.host,
                port: proxy.port,
                path: targetUrl.toString(),
                method,
                headers: { ...reqHeaders, host: targetUrl.host },
              },
              (res) => {
                const chunks: Buffer[] = [];
                res.on('data', (c) => chunks.push(c));
                res.on('end', () => {
                  signal?.removeEventListener('abort', onAbort);
                  const raw = Buffer.concat(chunks);
                  const decoded = method === 'HEAD' ? raw : decodeBody(raw, res.headers['content-encoding']);
                  const respHeaders = new Headers();
                  for (const [k, v] of Object.entries(res.headers)) {
                    if (v === undefined) continue;
                    if (['content-encoding', 'content-length', 'transfer-encoding'].includes(k.toLowerCase()))
                      continue;
                    if (Array.isArray(v)) v.forEach((item) => respHeaders.append(k, item));
                    else respHeaders.set(k, v);
                  }
                  const status = res.statusCode || 502;
                  const emptyBody = status === 204 || status === 304 || method === 'HEAD';
                  resolve(
                    new Response(emptyBody ? null : new Uint8Array(decoded), {
                      status,
                      statusText: res.statusMessage || '',
                      headers: respHeaders,
                    }),
                  );
                });
              },
            );
            req.on('error', (err) => {
              signal?.removeEventListener('abort', onAbort);
              reject(err);
            });
            if (bodyBuf) req.write(bodyBuf);
            req.end();
          }
        } catch (err) {
          signal?.removeEventListener('abort', onAbort);
          reject(err);
        }
      });

    let currentUrl = url;
    const redirectMode = init?.redirect || reqObj?.redirect || 'follow';
    for (let hop = 0; hop < 4; hop++) {
      const res = await runOnce(currentUrl);
      if (redirectMode !== 'follow' || res.status < 300 || res.status >= 400) return res;
      const loc = res.headers.get('location');
      if (!loc) return res;
      currentUrl = new URL(loc, currentUrl);
    }
    return runOnce(currentUrl);
  };
}

export async function resolveBestFetcher(): Promise<{ fetcher: typeof fetch; mode: string }> {
  const envProxy = (
    process.env.HTTPS_PROXY ||
    process.env.HTTP_PROXY ||
    process.env.https_proxy ||
    process.env.http_proxy ||
    ''
  ).trim();
  if (envProxy) {
    return { fetcher: createProxyFetcher(envProxy), mode: `proxy:${envProxy}` };
  }

  // Test direct connectivity to TikTok first (covers overseas or Clash TUN mode)
  try {
    const r = await fetch(
      'https://www.tiktok.com/oembed?url=https://www.tiktok.com/@tiktok/video/7000000000000000000',
      {
        signal: AbortSignal.timeout(2500),
      },
    );
    if (r.status > 0) return { fetcher: fetch, mode: 'direct' };
  } catch {
    // Direct failed; probe common local proxy ports (Clash / v2rayN / Mihomo)
  }

  for (const port of COMMON_PROXY_PORTS) {
    const candidate = `http://127.0.0.1:${port}`;
    try {
      const pf = createProxyFetcher(candidate);
      const r = await pf(
        'https://www.tiktok.com/oembed?url=https://www.tiktok.com/@tiktok/video/7000000000000000000',
        {
          signal: AbortSignal.timeout(2500),
        },
      );
      if (r.status > 0) return { fetcher: pf, mode: `auto-proxy:${candidate}` };
    } catch {}
  }

  return { fetcher: fetch, mode: 'direct-fallback' };
}
