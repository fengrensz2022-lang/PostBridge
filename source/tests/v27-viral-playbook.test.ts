import test from 'node:test';
import assert from 'node:assert/strict';
import {selectTopSamples, parsePlaybookResult, formatCompactViews} from '../lib/trend-playbook';
import {createAPI} from '../server/api';
import type {TikTokPost} from '../lib/discovery';

const samplePosts: TikTokPost[] = [
  {
    id: 'tiktok:1',
    url: 'https://www.tiktok.com/@chef1/video/1',
    title: 'Why does Luosifen smell crazy but taste SO GOOD?',
    summary: 'Trying viral Guangxi snail noodles with crispy tofu skin and chili oil.',
    language: 'en',
    region: 'overseas',
    username: 'chef1',
    viewCount: 1_200_000,
    fetchedAt: '2026-12-10T00:00:00.000Z',
    score: 0.9,
    metadataStatus: 'available',
  },
  {
    id: 'tiktok:2',
    url: 'https://www.tiktok.com/@foodie2/video/2',
    title: 'ASMR Loudest Chili Oil Noodle Slurp',
    summary: 'Boiling broth, sizzling red oil, crunchy peanuts.',
    language: 'en',
    region: 'overseas',
    username: 'foodie2',
    viewCount: 450_000,
    fetchedAt: '2026-12-10T00:00:00.000Z',
    score: 0.9,
    metadataStatus: 'available',
  },
  {
    id: 'tiktok:3',
    url: 'https://www.tiktok.com/@street3/video/3',
    title: '3 secret toppings inside this Chinese street noodle bowl',
    summary: 'Pickled bamboo shoots, fried yuba, and peanuts.',
    language: 'en',
    region: 'overseas',
    username: 'street3',
    viewCount: 85_000,
    fetchedAt: '2026-12-10T00:00:00.000Z',
    score: 0.9,
    metadataStatus: 'available',
  },
];

test('v27 selectTopSamples sorts descending by viewCount and formats views', () => {
  const reversed = [...samplePosts].reverse();
  const top = selectTopSamples(reversed, 10);
  assert.equal(top[0].id, 'tiktok:1');
  assert.equal(top[0].rank, 1);
  assert.equal(top[1].id, 'tiktok:2');
  assert.equal(formatCompactViews(1_200_000), '1.2M');
  assert.equal(formatCompactViews(85_000), '85.0K');
});

test('v27 parsePlaybookResult filters invalid evidenceIds and validates 4 techniques + 3 formulas', () => {
  const samples = selectTopSamples(samplePosts, 10);
  const raw = {
    verdict: '高播放螺蛳粉视频普遍依靠气味反差与强 ASMR 感官开场拉高完播。',
    techniques: [
      {dimension: 'hook', headline: '前3秒气味反差提问', hitRate: 85, hitCount: '8/10 条命中', insight: '直接点破臭味争议再反转真香。', evidenceIds: ['tiktok:1', 'fake:999']},
      {dimension: 'visual', headline: '红油泼浇微距特写', hitRate: 75, hitCount: '7/10 条命中', insight: '开场1.5秒内必须出现滚烫红油或拉丝特写。', evidenceIds: ['tiktok:2']},
      {dimension: 'audio', headline: '酥脆腐竹与嗦粉 ASMR', hitRate: 70, hitCount: '7/10 条命中', insight: '放大原声咀嚼与沸腾声，降低语言门槛。', evidenceIds: ['tiktok:2']},
      {dimension: 'culture', headline: '配料拆解消除未知恐惧', hitRate: 65, hitCount: '6/10 条命中', insight: '用泡菜/油豆腐类比酸笋与腐竹。', evidenceIds: ['tiktok:3']},
    ],
    formulas: [
      {
        tag: 'CULTURE SHOCK',
        title: '气味反差 × 真香反转',
        whyItWorks: '用争议性第一印象留住美国观众好奇心。',
        duration: '18–25s',
        hookEn: 'Everyone warns you about the smell—until you take the first bite.',
        hookZh: '每个人都警告你它闻起来很上头——直到你吃下第一口。',
        shotChecklist: ['0–3s：开盖热气扑面+皱眉特写', '3–12s：淋红油+拌匀快切', '12–22s：大口嗦粉+惊喜表情'],
        ctaHint: '评论区问：Would you try this stinky noodle bowl?',
      },
      {
        tag: 'SENSORY ASMR',
        title: '红油泼浇 ASMR 沉浸流',
        whyItWorks: '跨语言感官刺激直接拉满完播率。',
        duration: '15–22s',
        hookEn: 'Turn your sound up for the loudest chili-oil noodle bowl from China.',
        hookZh: '把音量调大，听这碗中国红油粉最治愈的声音。',
        shotChecklist: ['0–3s：热油泼蒜末滋啦声', '3–12s：咬碎腐竹+脆花生特写', '12–20s：一口吸粉收尾'],
        ctaHint: '评论区问：Rate that crunch 1–10',
      },
      {
        tag: 'INGREDIENT DECODER',
        title: '3 种神秘配料逐个揭秘',
        whyItWorks: '降低海外受众对陌生中餐食材的认知门槛。',
        duration: '22–30s',
        hookEn: '3 secret toppings that make this Chinese street bowl dangerously addictive.',
        hookZh: '让这碗中国街头米粉让人上头的 3 种秘密配料。',
        shotChecklist: ['0–3s：俯拍全配料九宫格', '3–15s：酸笋/腐竹/红油逐一入碗+角标', '15–26s：搅拌拉丝+试吃反馈'],
        ctaHint: '评论区问：Which topping would you add extra of?',
      },
    ],
  };

  const parsed = parsePlaybookResult(raw, samples, '螺蛳粉');
  assert.equal(parsed.techniques.length, 4);
  assert.deepEqual(parsed.techniques[0].evidenceIds, ['tiktok:1']);
  assert.equal(parsed.formulas.length, 3);
  assert.equal(parsed.topViews, 1_200_000);
});

test('v27 POST /api/analyze-trends returns 503 without AI key and 200 with mocked DeepSeek', async () => {
  const samples = selectTopSamples(samplePosts, 10);
  const apiNoKey = createAPI();
  const res503 = await apiNoKey(
    new Request('http://localhost:3000/api/analyze-trends', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({keyword: '螺蛳粉', samples}),
    }),
    {},
  );
  assert.equal(res503.status, 503);

  const mockPayload = {
    verdict: '气味反差与强感官红油镜头是螺蛳粉在 TikTok 破圈的核心密码。',
    techniques: [
      {dimension: 'hook', headline: '反差提问开场', hitRate: 80, hitCount: '2/3 条命中', insight: '前3秒制造好奇。', evidenceIds: ['tiktok:1']},
      {dimension: 'visual', headline: '红油特写快切', hitRate: 70, hitCount: '2/3 条命中', insight: '强化视觉食欲。', evidenceIds: ['tiktok:2']},
      {dimension: 'audio', headline: '原声咀嚼 ASMR', hitRate: 66, hitCount: '2/3 条命中', insight: '放大脆感与嗦粉声。', evidenceIds: ['tiktok:2']},
      {dimension: 'culture', headline: '配料快速科普', hitRate: 60, hitCount: '2/3 条命中', insight: '用英语类比解释酸笋。', evidenceIds: ['tiktok:3']},
    ],
    formulas: [
      {tag: 'SHOCK', title: '反差试吃', whyItWorks: '高好奇心', duration: '20s', hookEn: 'Smells wild, tastes unreal.', hookZh: '闻着猛吃着香', shotChecklist: ['0-3s 开盖', '3-12s 拌匀', '12-20s 嗦粉'], ctaHint: '敢不敢试？'},
      {tag: 'ASMR', title: '红油脆响', whyItWorks: '跨语言感官', duration: '18s', hookEn: 'Sound on for this crunch.', hookZh: '开声音听脆响', shotChecklist: ['0-3s 泼油', '3-10s 咬腐竹', '10-18s 吸粉'], ctaHint: '打几分？'},
      {tag: 'DECODE', title: '配料揭秘', whyItWorks: '提升收藏', duration: '25s', hookEn: '3 toppings you need to know.', hookZh: '3种必懂配料', shotChecklist: ['0-3s 全景', '3-15s 加料', '15-25s 试吃'], ctaHint: '最爱哪种？'},
    ],
  };

  const apiMock = createAPI({
    fetcher: async () =>
      new Response(
        JSON.stringify({
          choices: [{message: {content: '```json\n' + JSON.stringify(mockPayload) + '\n```'}, finish_reason: 'stop'}],
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      ),
  });

  const res200 = await apiMock(
    new Request('http://localhost:3000/api/analyze-trends', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-PB-AI-Key': 'test-only-dummy-key',
      },
      body: JSON.stringify({keyword: '螺蛳粉', samples}),
    }),
    {},
  );
  assert.equal(res200.status, 200);
  const body = (await res200.json()) as {mode: string; playbook: {techniques: unknown[]; formulas: unknown[]}};
  assert.equal(body.mode, 'ai');
  assert.equal(body.playbook.techniques.length, 4);
  assert.equal(body.playbook.formulas.length, 3);
});

test('v27.2 enrichPost falls back to TikWM API when direct TikTok HTML/oEmbed is blocked by WAF', async () => {
  const {enrichPost} = await import('../server/tiktok');
  const {MemoryCache} = await import('../server/cache');
  const cache = new MemoryCache();
  const post: TikTokPost = {
    id: 'tiktok:777888999',
    url: 'https://www.tiktok.com/@yummycoty/video/777888999',
    title: 'YummyCoty on TikTok',
    summary: 'Bold spice and rich broth.',
    language: 'en',
    region: 'overseas',
    username: 'yummycoty',
    fetchedAt: '2026-12-10T00:00:00.000Z',
    score: 0.9,
    metadataStatus: 'unavailable',
  };
  const fetcher: typeof fetch = async input => {
    const u = String(input);
    if (u.includes('tikwm.com/api')) {
      return Response.json({
        code: 0,
        data: {
          cover: 'https://www.tikwm.com/video/cover/777888999.webp',
          play_count: 582000,
          create_time: 1730000000,
          title: 'Spicy Luosifen ASMR Mukbang #luosifen',
          author: {
            avatar: 'https://p16-sign-sg.tiktokcdn.com/avatar.jpeg',
            nickname: 'Yummy Coty',
          },
        },
      });
    }
    return new Response('<html><title>TikTok</title></html>', {status: 403});
  };
  const enriched = await enrichPost(post, cache, fetcher, true, async () => true);
  assert.equal(enriched.viewCount, 582000);
  assert.equal(enriched.thumbnail, 'https://www.tikwm.com/video/cover/777888999.webp');
  assert.equal(enriched.avatar, 'https://p16-sign-sg.tiktokcdn.com/avatar.jpeg');
  assert.equal(enriched.authorName, 'Yummy Coty');
  assert.equal(enriched.title, 'Spicy Luosifen ASMR Mukbang #luosifen');
  assert.ok(enriched.publishedAt);
  assert.equal(enriched.metadataStatus, 'available');
});

test('v28 normalizeOpenCliOutput parses OpenCLI JSON envelope into TikTokPosts with plays & covers', async () => {
  const {normalizeOpenCliOutput} = await import('../scripts/local-opencli');
  const raw = JSON.stringify({
    ok: true,
    data: [
      {
        index: 1,
        id: '7412345678901234567',
        author: 'noodleking',
        url: 'https://www.tiktok.com/@noodleking/video/7412345678901234567',
        cover: 'https://p16-sign-va.tiktokcdn.com/cover1.jpeg',
        title: 'Luosifen taste test in NYC',
        desc: 'Trying spicy Guangxi snail noodles for the first time!',
        plays: 1450000,
        likes: 82000,
        createTime: 1732000000,
      },
      {
        index: 2,
        id: '7498765432109876543',
        author: 'chilioilasmr',
        url: 'https://www.tiktok.com/@chilioilasmr/video/7498765432109876543',
        cover: 'https://p16-sign-sg.tiktokcdn.com/cover2.jpeg',
        desc: 'Loudest luosifen slurp ASMR',
        plays: '320.5K',
      },
    ],
  });
  const posts = normalizeOpenCliOutput(raw);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].viewCount, 1450000);
  assert.equal(posts[0].thumbnail, 'https://p16-sign-va.tiktokcdn.com/cover1.jpeg');
  assert.equal(posts[0].metricsSource, 'opencli-browser');
  assert.equal(posts[1].viewCount, 320500);
});

test('v28 createAPI prioritizes OpenCLI search without requiring Tavily key', async () => {
  const {normalizeOpenCliOutput} = await import('../scripts/local-opencli');
  const mockPosts = normalizeOpenCliOutput(
    JSON.stringify({
      ok: true,
      data: [
        {
          id: '7511111111111111111',
          author: 'luosifenfan',
          url: 'https://www.tiktok.com/@luosifenfan/video/7511111111111111111',
          cover: 'https://p16-sign-va.tiktokcdn.com/luo.jpeg',
          title: 'Authentic Luosifen bowl',
          desc: 'River snail rice noodles from Liuzhou',
          plays: 980000,
        },
      ],
    }),
  );
  const api = createAPI({
    opencliInfo: {installed: true, version: '1.9.0'},
    opencliSearch: async () => ({ok: true, posts: mockPosts, queryUsed: 'luosifen'}),
  });
  const res = await api(
    new Request('http://localhost:3000/api/search', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({keyword: '螺蛳粉', platform: 'TikTok'}),
    }),
    {},
  );
  assert.equal(res.status, 200);
  const data = (await res.json()) as {posts: TikTokPost[]; diagnostics: {strategy: string}};
  assert.equal(data.diagnostics.strategy, 'opencli');
  assert.equal(data.posts.length, 1);
  assert.equal(data.posts[0].viewCount, 980000);
});

test('v29 extractTikTokItemsFromPayload & normalizePlaywrightTikTokItems parse TikTok search API payloads', async () => {
  const {extractTikTokItemsFromPayload, normalizePlaywrightTikTokItems} = await import('../scripts/local-playwright');
  const generalPayload = {
    status_code: 0,
    data: [
      {
        type: 1,
        item: {
          id: '7522222222222222222',
          desc: 'Spicy Liuzhou Luosifen street food ASMR #luosifen',
          createTime: 1733000000,
          author: {
            uniqueId: 'wokmaster',
            nickname: 'Wok Master',
            avatarThumb: 'https://p16-sign-va.tiktokcdn.com/av1.jpeg',
          },
          video: {
            originCover: 'https://p16-sign-va.tiktokcdn.com/cov1.jpeg',
          },
          stats: {
            playCount: 2450000,
            diggCount: 190000,
          },
        },
      },
    ],
  };
  const itemListPayload = {
    item_list: [
      {
        id: '7533333333333333333',
        desc: 'Trying Chinese snail noodles for the first time',
        author: {uniqueId: 'foodie_us', nickname: 'Foodie US'},
        video: {cover: 'https://p16-sign-sg.tiktokcdn.com/cov2.jpeg'},
        stats: {playCount: '610.2K'},
      },
    ],
  };
  const raw = [
    ...extractTikTokItemsFromPayload(generalPayload),
    ...extractTikTokItemsFromPayload(itemListPayload),
  ];
  const posts = normalizePlaywrightTikTokItems(raw);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].viewCount, 2450000);
  assert.equal(posts[0].thumbnail, 'https://p16-sign-va.tiktokcdn.com/cov1.jpeg');
  assert.equal(posts[0].metricsSource, 'playwright-browser');
  assert.equal(posts[1].viewCount, 610200);
  assert.equal(posts[1].username, 'foodie_us');
});

test('v29 createAPI prioritizes Playwright deep scroll with custom limit (200) and supports /api/scraper/login', async () => {
  const {normalizePlaywrightTikTokItems} = await import('../scripts/local-playwright');
  const mockItems = Array.from({length: 3}, (_, idx) => ({
    id: `754444444444444444${idx}`,
    desc: `Luosifen bowl #${idx + 1}`,
    author: {uniqueId: `creator_${idx}`, nickname: `Creator ${idx}`},
    video: {cover: `https://p16-sign-va.tiktokcdn.com/c${idx}.jpeg`},
    stats: {playCount: (idx + 1) * 500000},
  }));
  let receivedLimit = 0;
  const api = createAPI({
    playwrightInfo: {available: true, browserName: 'Google Chrome'},
    playwrightSearch: async (_kw, _terms, limit) => {
      receivedLimit = limit ?? 0;
      return {
        ok: true,
        posts: normalizePlaywrightTikTokItems(mockItems),
        queryUsed: 'luosifen',
        totalIntercepted: 3,
      };
    },
    playwrightLogin: async () => ({ok: true, message: 'Chrome login window opened'}),
  });

  const searchRes = await api(
    new Request('http://localhost:3000/api/search', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({keyword: '螺蛳粉', platform: 'TikTok', limit: 200}),
    }),
    {},
  );
  assert.equal(searchRes.status, 200);
  assert.equal(receivedLimit, 200);
  const body = (await searchRes.json()) as {posts: TikTokPost[]; diagnostics: {strategy?: string}};
  assert.equal(body.posts.length, 3);
  assert.equal(body.diagnostics.strategy, 'playwright');

  const loginRes = await api(new Request('http://localhost:3000/api/scraper/login', {method: 'POST'}), {});
  assert.equal(loginRes.status, 200);
  const loginBody = (await loginRes.json()) as {ok: boolean};
  assert.equal(loginBody.ok, true);
});

test('v30 groupWordBoundariesToSrt & extractHook3s build synced SRT cues and 0-3s spoken hooks', async () => {
  const {groupWordBoundariesToSrt} = await import('../scripts/local-tts');
  const {extractHook3s} = await import('../scripts/local-transcribe');
  const {srt, cueCount, durationSec} = groupWordBoundariesToSrt([
    {offset: 0, duration: 4_000_000, text: 'Everyone'},
    {offset: 4_000_000, duration: 4_000_000, text: 'warns'},
    {offset: 8_000_000, duration: 4_000_000, text: 'you'},
    {offset: 12_000_000, duration: 5_000_000, text: 'about'},
    {offset: 17_000_000, duration: 5_000_000, text: 'the'},
    {offset: 22_000_000, duration: 6_000_000, text: 'smell!'},
    {offset: 30_000_000, duration: 6_000_000, text: 'Wait'},
    {offset: 36_000_000, duration: 6_000_000, text: 'till'},
    {offset: 42_000_000, duration: 6_000_000, text: 'you'},
    {offset: 48_000_000, duration: 6_000_000, text: 'taste'},
    {offset: 54_000_000, duration: 6_000_000, text: 'it.'},
  ]);
  assert.equal(cueCount, 2);
  assert.ok(srt.includes('00:00:00,000 --> 00:00:02,800'));
  assert.ok(srt.includes('Everyone warns you about the smell!'));
  assert.equal(durationSec, 6);

  const hook = extractHook3s([
    {start: 0.1, end: 2.1, text: 'This $5 stinky noodle bowl'},
    {start: 2.2, end: 4.1, text: 'is wildly addictive.'},
    {start: 5.0, end: 8.2, text: 'Here is how we cook it.'},
  ]);
  assert.equal(hook, 'This $5 stinky noodle bowl is wildly addictive.');
});

test('v30 createAPI serves /api/tts/generate, /api/tts/audio/:id, and /api/transcribe-hook', async () => {
  const api = createAPI({
    ttsGenerate: async ({text, voice}) => ({
      ok: true,
      id: '11111111-1111-1111-1111-111111111111',
      audioUrl: '/api/tts/audio/11111111-1111-1111-1111-111111111111',
      srt: `1\n00:00:00,000 --> 00:00:03,000\n${text}\n`,
      voice: voice || 'en-US-AvaNeural',
      durationSec: 3,
      cueCount: 1,
    }),
    ttsReadAudio: id => (id === '11111111-1111-1111-1111-111111111111' ? new Uint8Array([73, 68, 51]) : null),
    transcribeVideo: async () => ({
      ok: true,
      videoId: 'tiktok_7555555555555555555',
      language: 'en',
      duration: 18.4,
      segments: [{start: 0.2, end: 2.9, text: 'Stop scrolling if you love spicy noodles!'}],
      fullText: 'Stop scrolling if you love spicy noodles!',
      hook3s: 'Stop scrolling if you love spicy noodles!',
      cached: false,
    }),
  });

  const ttsRes = await api(
    new Request('http://localhost:3000/api/tts/generate', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({text: 'Turn your sound up!', voice: 'en-US-AvaNeural'}),
    }),
    {},
  );
  assert.equal(ttsRes.status, 200);
  const ttsBody = (await ttsRes.json()) as {ok: boolean; audioUrl: string};
  assert.equal(ttsBody.ok, true);

  const audioRes = await api(new Request(`http://localhost:3000${ttsBody.audioUrl}`), {});
  assert.equal(audioRes.status, 200);
  assert.equal(audioRes.headers.get('content-type'), 'audio/mpeg');

  const trRes = await api(
    new Request('http://localhost:3000/api/transcribe-hook', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({url: 'https://www.tiktok.com/@chef/video/7555555555555555555', keyword: '螺蛳粉'}),
    }),
    {},
  );
  assert.equal(trRes.status, 200);
  const trBody = (await trRes.json()) as {ok: boolean; hook3s: string};
  assert.equal(trBody.ok, true);
  assert.ok(trBody.hook3s.includes('Stop scrolling'));
});
