import test from 'node:test';
import assert from 'node:assert/strict';
import {buildOverseasBrief} from '../lib/overseas-radar';
import {parseCreationRequest, parseCreationResult} from '../lib/creation';
import {buildSrtFromCreation, buildSrtFromPlan, buildCreatorKitText} from '../lib/export-kit';
import {buildOneClickPlan, type Asset, type Creation} from '../lib/studio';
import {humanizeSpokenScript, KOKORO_VOICES} from '../scripts/local-tts';
import {createAPI} from '../server/api';

test('v26 第一环：螺蛳粉出海选题体检简报准确统计样本并生成气味反差与ASMR切入角', () => {
  const posts = [
    {id:'1',platform:'TikTok' as const,url:'https://www.tiktok.com/@a/video/101',title:'Trying stinky Luosifen for the first time in NYC',summary:'River snail rice noodles taste test',language:'en' as const,region:'overseas' as const,viewCount:245000,dailyGrowth:12000,validation:'recognized' as const,coverSource:'placeholder' as const,avatarSource:'placeholder' as const,score:0.9,metadataStatus:'available' as const,fetchedAt:'2026-12-10T00:00:00Z'},
    {id:'2',platform:'TikTok' as const,url:'https://www.tiktok.com/@b/video/102',title:'Luosifen chili oil ASMR mukbang',summary:'Crispy yuba and fermented bamboo shoots',language:'en' as const,region:'overseas' as const,viewCount:98000,validation:'recognized' as const,coverSource:'placeholder' as const,avatarSource:'placeholder' as const,score:0.9,metadataStatus:'available' as const,fetchedAt:'2026-12-10T00:00:00Z'},
    {id:'3',platform:'TikTok' as const,url:'https://www.tiktok.com/@c/video/103',title:'柳州螺蛳粉家庭做法',summary:'酸笋红油超香',language:'zh' as const,region:'domestic' as const,validation:'recognized' as const,coverSource:'placeholder' as const,avatarSource:'placeholder' as const,score:0.9,metadataStatus:'available' as const,fetchedAt:'2026-12-10T00:00:00Z'},
  ];
  const brief = buildOverseasBrief('螺蛳粉', posts);
  assert.equal(brief.total, 3);
  assert.equal(brief.overseasCount, 2);
  assert.equal(brief.englishCount, 2);
  assert.equal(brief.topViews, 245000);
  assert.equal(brief.maxDailyGrowth, 12000);
  assert.equal(brief.angles.length, 3);
  assert.equal(brief.angles[0].id, 'culture-shock');
  assert.equal(brief.angles[1].id, 'asmr-sensory');
});

test('v26 第二环：支持国内原稿二创输入、3版Hook备选、食材文化角标及SRT/素材包导出', () => {
  const req = parseCreationRequest({
    topic: '螺蛳粉',
    country: '美国',
    language: 'en',
    style: '轻松幽默',
    useCase: '国内老片出海二创',
    content: '柳州螺蛳粉酸笋与红油特写',
    originalScript: '哈喽大家好今天教大家做一碗正宗柳州螺蛳粉，加酸笋腐竹红油超级香！',
    selectedAngle: '气味反差 × 初次挑战',
    references: []
  });
  assert.ok(req.originalScript?.includes('柳州螺蛳粉'));
  assert.equal(req.selectedAngle, '气味反差 × 初次挑战');

  const rawResult = {
    filming: {
      theme: '螺蛳粉：美国 TikTok 气味反差挑战',
      hook: {target: 'Everyone warns you about the smell—until you take the first bite.', zh: '每个人都警告你它很臭——直到你吃下第一口。'},
      shots: [
        {timing: '0–3s', action: '红油泼入沸腾螺蛳粉特写', audio: 'Everyone warns you about the smell—until you take the first bite.'},
        {timing: '3–8s', action: '筷子挑起挂满辣油的米粉与酸笋', audio: 'The secret is fermented bamboo shoots—tangy, smoky, and pure umami.'},
        {timing: '8–13s', action: '撒上酥脆腐竹与花生大口嗦粉', audio: 'Crispy bean curd + chewy rice noodles = ultimate comfort bowl.'}
      ],
      pacing: '前3秒高光反转，中段快速拆解核心配料，结尾留互动问题。'
    },
    copy: {
      title: {target: 'Why Americans Are Obsessed With This "Stinky" Chinese Noodle Bowl', zh: '为什么美国人对这碗“臭臭的”中国螺蛳粉彻底上头'},
      narration: {target: 'Everyone warns you about the smell—until you take the first bite. The secret is fermented bamboo shoots and bold chili oil. Would you try real Luosifen?', zh: '每个人都警告你它很臭，直到你吃下第一口。秘诀就在酸笋和红油里，你敢试试正宗螺蛳粉吗？'},
      caption: {target: 'Smells wild, tastes unbelievable. Real Guangxi Luosifen hits different.', zh: '闻着冲，吃着香到上头。正宗广西螺蛳粉就是这么绝。'},
      hashtags: ['#luosifen', '#chinesefood', '#noodletok', '#usfoodie']
    },
    hookAlternatives: [
      {target: 'Turn your sound up for China’s loudest chili-oil noodle bowl.', zh: '开大音量，听听中国最上头的红油嗦粉声。'},
      {target: 'Not on your local takeout menu: meet real Luosifen.', zh: '美式中餐外卖里绝对找不到的正宗螺蛳粉。'}
    ],
    culturalGlossary: [
      {term: '酸笋', explanation: '老外常误解其气味，类比发酵泡菜的爽脆鲜味', badgeText: 'Fermented Bamboo · Tangy & Umami'},
      {term: '腐竹', explanation: '油炸豆皮吸满红油汤汁，脆中带嫩', badgeText: 'Crispy Yuba · Crunchy Bean Curd'}
    ],
    insights: [
      {topic:'audience',analysis:'面向美国年轻美食受众，猎奇与真实反差最容易激发停留。',recommendation:'前3秒直接呈现红油沸腾画面与气味反转。',basis:'inference',evidence:[]},
      {topic:'difference',analysis:'国内习惯从冷水煮粉讲起，美国TikTok需要结果前置。',recommendation:'把成品高光画面剪到最前面。',basis:'inference',evidence:[]},
      {topic:'concepts',analysis:'酸笋和腐竹缺乏直接英文对应词。',recommendation:'在画面上方加简短风味角标解释口感。',basis:'inference',evidence:[]},
      {topic:'barriers',analysis:'river snail容易引发字面误解。',recommendation:'说明汤底鲜美但不含螺肉壳，降低心理门槛。',basis:'inference',evidence:[]},
      {topic:'choices',analysis:'用简短口语短句配大字幕更符合手机刷屏习惯。',recommendation:'每句口播控制在12词以内。',basis:'inference',evidence:[]},
      {topic:'identity',analysis:'保留Luosifen和Guangxi地名强化正宗中国街头美食身份。',recommendation:'标题和角标保留Luosifen拼音。',basis:'inference',evidence:[]}
    ],
    limitations: ['本次测试未绑定外部参考帖，文化建议为美国语境创作假设。']
  };

  const parsed = parseCreationResult(rawResult, []);
  assert.equal(parsed.hookAlternatives?.length, 2);
  assert.equal(parsed.culturalGlossary?.length, 2);
  assert.equal(parsed.culturalGlossary?.[0].badgeText, 'Fermented Bamboo · Tangy & Umami');

  const srt = buildSrtFromCreation(parsed);
  assert.ok(srt.includes('00:00:00,000 --> 00:00:03,000'));
  assert.ok(srt.includes('Everyone warns you about the smell'));

  const kit = buildCreatorKitText(parsed, req);
  assert.ok(kit.includes('Fermented Bamboo · Tangy & Umami'));
  assert.ok(kit.includes('#luosifen'));
});

test('v26 第三环：单条20秒国内原片一键成片自动前置高光Hook并附带文化角标与SRT', () => {
  const asset: Asset = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'noodle_cooking_real.webm',
    size: 5_000_000,
    type: 'video/webm',
    duration: 20.3,
    width: 1920,
    height: 1080
  };
  const creation: Creation = {
    id: '22222222-2222-4222-8222-222222222222',
    topic: '螺蛳粉',
    references: []
  };
  const plan = buildOneClickPlan(creation, [asset]);
  assert.equal(plan.width, 1080);
  assert.equal(plan.height, 1920);
  assert.ok(plan.segments.length >= 3);
  // Shot 1 extracts mid-late highlight as Hook
  assert.ok(plan.segments[0].start >= 10, 'Hook shot should sample mid-late highlight');
  assert.equal(plan.segments[0].badge, undefined, 'v39 removes top-left badge');
  for (const seg of plan.segments) {
    assert.ok(seg.end <= asset.duration! + 0.01);
    assert.ok(seg.end > seg.start);
  }
  const srt = buildSrtFromPlan(plan);
  assert.ok(srt.includes('Luosifen') || srt.includes('smell'), 'SRT contains pure English captions');
});

test('v26.1 EasyStart：网页请求头传入 DeepSeek/Tavily Key 时自动生效，未传时保持未配置状态', async () => {
  const api = createAPI();
  const rEmpty = await api(new Request('http://localhost:3000/api/status'), {});
  const dEmpty = await rEmpty.json() as {search: boolean; rewrite: string; creation: boolean};
  assert.equal(dEmpty.search, false);
  assert.equal(dEmpty.creation, false);
  assert.equal(dEmpty.rewrite, 'template');

  const rWithHeaders = await api(
    new Request('http://localhost:3000/api/status', {
      headers: {
        'X-PB-AI-Key': 'fixture-only-value',
        'X-PB-Tavily-Key': 'tvly-test-key',
      },
    }),
    {},
  );
  const dWithHeaders = await rWithHeaders.json() as {search: boolean; rewrite: string; creation: boolean};
  assert.equal(dWithHeaders.search, true);
  assert.equal(dWithHeaders.creation, true);
  assert.equal(dWithHeaders.rewrite, 'ai');
});

test('v26.2 容错：真实 DeepSeek 输出超长标签、弯引号引文与 Markdown 代码围栏时正常通过', async () => {
  const realRef = {
    id: 'TikTok:7324505351120162094',
    url: 'https://www.tiktok.com/@sirlin843/video/7324505351120162094',
    title: 'Today, Real Spicy snailnoodle Food (LuoSiFen) In China',
    summary: 'Luosifen (螺蛳粉), or "river snail rice noodles," is a wildly popular Chinese dish from Guangxi known for its \\strong aroma.'
  };
  const messyDeepSeekPayload = {
    filming: {
      theme: '螺蛳粉：美国 TikTok 气味反差挑战',
      hook: {target: 'Everyone warns you about the smell—until the first bite.', zh: '人人都说它很臭——直到第一口。'},
      shots: Array.from({length: 9}, (_, i) => ({timing: `${i*2}-${i*2+2}s`, action: '红油与酸笋特写', audio: 'Sizzle'})),
      pacing: '节奏紧凑。'.repeat(200)
    },
    copy: {
      title: {target: 'Real Chinese Luosifen', zh: '正宗中国螺蛳粉'},
      narration: {target: 'Try real Luosifen.', zh: '试试正宗螺蛳粉。'},
      caption: {target: 'Bold chili oil & fermented bamboo.', zh: '灵魂红油和酸笋。'},
      hashtags: ['#luosifen','#chinesefood','#noodletok','#foodie','#spicy','#streetfood','#asianfood','#mukbang','#asmr','#usfood']
    },
    insights: [
      {topic:'audience',analysis:'面向美国受众',recommendation:'前3秒给反差',basis:'reference',evidence:[{sourceId:realRef.id,quote:'“River Snail Rice Noodles,” is a wildly popular Chinese dish from Guangxi'}]},
      {topic:'difference',analysis:'饮食差异',recommendation:'类比发酵风味',basis:'inference',evidence:[]},
      {topic:'concepts',analysis:'概念解释',recommendation:'加角标',basis:'inference',evidence:[]},
      {topic:'barriers',analysis:'理解障碍',recommendation:'说明无螺肉壳',basis:'inference',evidence:[]},
      {topic:'choices',analysis:'镜头选择',recommendation:'红油特写前置',basis:'inference',evidence:[]},
      {topic:'identity',analysis:'保留文化特色',recommendation:'保留Luosifen拼音',basis:'inference',evidence:[]}
    ],
    limitations: ['仅依据标题与摘要。']
  };
  const api = createAPI({
    fetcher: (async () => Response.json({
      choices: [{message: {content: '```json\n' + JSON.stringify(messyDeepSeekPayload) + '\n```'}, finish_reason: 'stop'}]
    })) as typeof fetch
  });
  const req = new Request('http://localhost:3000/api/creation', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-PB-AI-Key': 'sk-test-deepseek'},
    body: JSON.stringify({
      topic: '螺蛳粉', country: '美国', language: 'en', style: '轻松幽默',
      useCase: '老片出海', content: '螺蛳粉家庭复刻', references: [realRef]
    })
  });
  const res = await api(req, {});
  assert.equal(res.status, 200);
  const data = await res.json() as {mode: string; result: {copy: {hashtags: string[]}; filming: {shots: unknown[]}}};
  assert.equal(data.mode, 'ai');
  assert.equal(data.result.copy.hashtags.length, 8);
  assert.equal(data.result.filming.shots.length, 8);
});

test('v39 纯英文字幕与去角标：中文主题绝不混入英文字幕且8段不重复', () => {
  const assets: Asset[] = Array.from({length: 8}, (_, i) => ({
    id: `11111111-1111-4111-8111-11111111110${i}`,
    name: `VID_clip_${i}.mp4`,
    size: 5_000_000,
    type: 'video/mp4',
    duration: 6.5,
    width: 1080,
    height: 1920,
  }));
  const creation: Creation = {
    id: '33333333-3333-4333-8333-333333333333',
    topic: '美食出海视频',
    references: [],
  };
  const plan = buildOneClickPlan(creation, assets);
  assert.equal(plan.segments.length, 8);
  const seen = new Set<string>();
  for (const seg of plan.segments) {
    assert.equal(seg.badge, undefined, 'no top-left badge');
    assert.ok(!/[\u4e00-\u9fff]/.test(seg.caption), `caption must not contain Chinese: ${seg.caption}`);
    seen.add(seg.caption);
  }
  assert.equal(seen.size, 8, '8 segments should have 8 distinct English captions');
});

test('v40 口播自然化与 Kokoro-82M：自动口语缩写、去书面腔、注册本地拟真音色', () => {
  const out = humanizeSpokenScript('Moreover, do not miss this—you are going to love it! 美食出海视频 🍜');
  assert.equal(out, "don't miss this, you're going to love it!");
  assert.ok(KOKORO_VOICES.some(v => v.id === 'kokoro:af_heart'));
});
