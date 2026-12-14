import { createAPI } from '../server/api';
import { writeFileSync } from 'node:fs';
process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8');
console.log('Ready for secret on hidden stdin.');
const key = await new Promise<string>((resolve) => {
  let s = '';
  process.stdin.on('data', (c) => {
    s += c;
    if (s.includes('\n')) {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      resolve(s.trim());
    }
  });
});
const results: any[] = [];
let requests = 0;
let credits = 0;
const api = createAPI({
  fetcher: (async (url, init) => {
    const r = await fetch(url, init);
    if (String(url).includes('api.tavily')) {
      requests++;
      if (r.ok) {
        const data = await r.clone().json();
        credits += data.usage?.credits ?? 1;
      }
    }
    return r;
  }) as typeof fetch,
});
for (const keyword of ['螺蛳粉', '火锅', '川菜', '中式早餐', '中国街头美食']) {
  const r = await api(
    new Request('https://local.test/api/search', {
      method: 'POST',
      body: JSON.stringify({ platform: 'TikTok', keyword, strategy: process.argv[2], bypassCache: true }),
    }),
    { TAVILY_API_KEY: key, SEARCH_DAILY_LIMIT: '220' },
  );
  const data = await r.json();
  results.push({ keyword, status: r.status, data });
  console.log(
    JSON.stringify({
      keyword,
      status: r.status,
      count: data.posts?.length,
      diagnostics: data.diagnostics,
      error: data.error,
    }),
  );
}
writeFileSync(
  'recall-' + (process.argv[2] || 'before') + '.json',
  JSON.stringify({ requests, credits, results }, null, 2),
);
console.log(JSON.stringify({ requests, credits }));
process.exit(0);
