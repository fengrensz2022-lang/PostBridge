import test from 'node:test';
import assert from 'node:assert/strict';
import {createAPI} from '../server/api';
import {searchViaTikwm} from '../server/tikwm-search';
import {searchViaSelfHostedTikTok} from '../server/selfhosted-tiktok';

test('v32 searchViaTikwm sends POST form with mobile UA and paginates across cursors', async () => {
  let calls = 0;
  let sawPostForm = false;
  const mockFetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    calls++;
    const headers = new Headers(init?.headers);
    if (
      init?.method === 'POST' &&
      headers.get('content-type')?.includes('application/x-www-form-urlencoded') &&
      headers.get('user-agent')?.includes('Android')
    ) {
      sawPostForm = true;
    }
    const params = new URLSearchParams(String(init?.body || ''));
    const cursor = Number(params.get('cursor') || '0');
    const q = params.get('keywords') || 'luosifen';
    const baseId = 7300000000000000000n + BigInt(calls * 100);
    const videos = Array.from({length: 12}, (_, idx) => ({
      video_id: String(baseId + BigInt(idx)),
      title: `${q} viral video #${calls}-${idx}`,
      play_count: 100000 + idx * 5000,
      cover: `https://www.tikwm.com/video/cover/${baseId + BigInt(idx)}.webp`,
      create_time: 1730000000 + idx * 60,
      author: {unique_id: `chef_${idx}`, nickname: `Chef ${idx}`, avatar: 'https://www.tikwm.com/avatar/a.jpg'},
    }));
    return new Response(
      JSON.stringify({code: 0, msg: 'success', data: {videos, cursor: cursor + 30, hasMore: cursor < 30}}),
      {status: 200, headers: {'Content-Type': 'application/json'}},
    );
  }) as typeof fetch;

  const direct = await searchViaTikwm('螺蛳粉', ['luosifen', 'river snail rice noodles'], 40, mockFetch, 0);
  assert.equal(sawPostForm, true);
  assert.equal(direct.ok, true);
  if (direct.ok) {
    assert.equal(direct.posts.length, 40);
    assert.equal(direct.posts[0].metricsSource, 'tikwm-api');
    assert.equal(typeof direct.posts[0].viewCount, 'number');
  }
});

test('v32 searchViaSelfHostedTikTok uses /tiktok/search/general (offset+searchId) & /tiktok/challenge/:tag/videos to reach 100+ items', async () => {
  let sawSearchId = false;
  let sawChallenge = false;
  const mockFetch = (async (input: string | URL | Request) => {
    const u = new URL(String(input));
    if (u.pathname === '/tiktok/search/general') {
      const offset = Number(u.searchParams.get('offset') || '0');
      if (offset > 0 && u.searchParams.get('searchId') === 'impr_abc123') sawSearchId = true;
      const base = 7400000000000000000n + BigInt(offset);
      return new Response(
        JSON.stringify({
          status_code: 203,
          data: Array.from({length: 25}, (_, i) => ({
            type: 1,
            item: {
              id: String(base + BigInt(i)),
              desc: `luosifen taste test #${offset + i}`,
              createTime: 1731000000 + i * 60,
              author: {uniqueId: `foodie_${offset + i}`, nickname: `Foodie ${offset + i}`, avatarThumb: 'https://p16-sign-sg.tiktokcdn.com/a.jpg'},
              video: {originCover: 'https://p16-sign-sg.tiktokcdn.com/c.jpg'},
              stats: {playCount: 250000 + (offset + i) * 10000},
            },
          })),
          cursor: offset + 25,
          has_more: offset < 25 ? 1 : 0,
          log_pb: {impr_id: 'impr_abc123'},
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    if (u.pathname.startsWith('/tiktok/challenge/')) {
      sawChallenge = true;
      const cursor = Number(u.searchParams.get('cursor') || '0');
      const base = 7500000000000000000n + BigInt(cursor);
      return new Response(
        JSON.stringify({
          itemList: Array.from({length: 30}, (_, i) => ({
            id: String(base + BigInt(i)),
            desc: `#luosifen challenge #${cursor + i}`,
            createTime: 1732000000 + i * 60,
            author: {uniqueId: `taguser_${cursor + i}`, nickname: `TagUser ${cursor + i}`, avatarThumb: 'https://p16-sign-sg.tiktokcdn.com/a.jpg'},
            video: {originCover: 'https://p16-sign-sg.tiktokcdn.com/c.jpg'},
            stats: {playCount: 500000 + (cursor + i) * 5000},
          })),
          cursor: cursor + 30,
          hasMore: cursor < 60,
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    return new Response('Not Found', {status: 404});
  }) as typeof fetch;

  const resDirect = await searchViaSelfHostedTikTok('http://127.0.0.1:3005', '螺蛳粉', ['luosifen'], 100, mockFetch);
  assert.equal(resDirect.ok, true);
  assert.equal(sawSearchId, true);
  assert.equal(sawChallenge, true);
  if (resDirect.ok) {
    assert.equal(resDirect.provider, 'sangzun-han/Tiktok-Api');
    assert.equal(resDirect.posts.length, 100);
    assert.equal(resDirect.posts[0].viewCount, 250000);
  }

  const api = createAPI({fetcher: mockFetch});
  const httpRes = await api(
    new Request('http://localhost/api/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-PB-TikTok-API-URL': 'http://127.0.0.1:3005',
      },
      body: JSON.stringify({platform: 'TikTok', keyword: '螺蛳粉', terms: ['luosifen'], limit: 100}),
    }),
    {},
  );
  assert.equal(httpRes.status, 200);
  const data = (await httpRes.json()) as {posts: Array<{viewCount?: number}>; diagnostics: {strategy?: string}};
  assert.equal(data.diagnostics.strategy, 'selfhosted');
  assert.equal(data.posts.length, 100);
});
