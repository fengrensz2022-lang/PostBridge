import snapshot from '../public/case/snapshot.json';
import recipe from '../public/case/recipe.json';
import type { DiscoveryData, TikTokPost } from './discovery';
import { parsePlaybookResult, selectTopSamples } from './trend-playbook';
import { parseCreationResult, type Source, type PartialAction } from './creation';
export { snapshot, recipe };
const fetchedAt = snapshot.collectedAt;
export const examples: TikTokPost[] = snapshot.posts.map((p) => ({
  id: p.id,
  title: p.title,
  summary: p.summary,
  username: p.username,
  url: 'https://www.tiktok.com/@' + p.username + '/video/' + p.id,
  language: 'en',
  region: 'unknown',
  score: 0,
  metadataStatus: 'available',
  fetchedAt,
  metricsSource: p.source,
  viewCount: Math.round(parseFloat(p.views) * 1000),
}));
export function getSnapshot(): DiscoveryData {
  return {
    posts: examples,
    expandedTerms: ['luosifen', 'snail rice noodles'],
    cached: true,
    fetchedAt,
    warnings: [snapshot.scope],
    pendingResults: [],
    diagnostics: {
      raw: examples.length,
      filtered: 0,
      duplicates: 0,
      pending: 0,
      valid: examples.length,
      requests: 0,
      cacheHits: 1,
      queries: ['luosifen'],
      metadataAvailable: examples.length,
    },
  };
}
export function cachedAnalysis() {
  const techniques = snapshot.analysis.patterns.map(([dimension, headline, insight, ids]) => {
    const evidenceIds = (ids as number[]).map((i) => examples[i].id);
    return {
      dimension,
      headline,
      insight,
      evidenceIds,
      hitCount: evidenceIds.length + '/' + examples.length + ' 条文案',
      hitRate: (100 * evidenceIds.length) / examples.length,
    };
  });
  return {
    ...parsePlaybookResult({ ...snapshot.analysis, techniques }, selectTopSamples(examples), snapshot.topic),
    generatedAt: fetchedAt,
  };
}
export function cachedDraft(angle: string, references: Source[]) {
  const formulas = snapshot.analysis.formulas;
  const idx = Math.max(
    0,
    formulas.findIndex((f) => angle.includes(f.title)),
  );
  const f = formulas[idx],
    hooks = formulas.map((a) => ({ target: a.hookEn, zh: a.hookZh }));
  const narration = [
    {
      target: recipe.plan.voiceover.text,
      zh: '我以为会输给辣椒。螺汤米粉，先放酸菜，浇上红汤。最爱吸饱汤汁的腐竹。嗦一口，我没事，眼镜就不好说了。',
    },
    {
      target:
        'Look at that tofu skin. It starts out crispy. One ladle of broth and it turns into a little sponge. That’s the bite I save for last.',
      zh: '看看这块腐竹，起初脆脆的，一勺汤下去，就变成了小海绵。这一口我要留到最后。',
    },
    {
      target:
        'My midnight order? Luosifen. Rice noodles in snail broth, a little crunch, and enough chili to keep me awake. What’s yours?',
      zh: '我半夜会点什么？螺蛳粉。螺汤米粉、脆脆的配料，还有让我清醒的辣椒。你呢？',
    },
  ][idx];
  const matching = references.filter((r) => examples.some((p) => p.id === r.id && p.title === r.title));
  return parseCreationResult(
    {
      filming: {
        theme: '螺蛳粉 · ' + f.title,
        hook: hooks[idx],
        pacing: f.whyItWorks,
        shots: f.shotChecklist.map((action, i) => ({
          timing: ['0–2s', '2–11s', '11–18s'][i],
          action,
          audio: [f.hookEn, '保留碗筷和浇汤声，旁白解释食材。', f.ctaHint][i],
        })),
      },
      hookAlternatives: hooks.filter((_, i) => i !== idx),
      copy: {
        ...snapshot.copy,
        narration,
        ...(idx
          ? {
              title: {
                target: ['', 'The best bite in luosifen', 'My midnight bowl of luosifen'][idx],
                zh: '螺蛳粉 · ' + f.title,
              },
              caption: { target: f.ctaHint, zh: idx === 1 ? '你最想夹走哪种配料？' : '你的宵夜首选是什么？' },
            }
          : {}),
      },
      insights: snapshot.insights.map(([topic, analysis, recommendation]) => ({
        topic,
        recommendation,
        ...(topic === 'identity' && matching.length
          ? {
              analysis: '所选标题保留了 Luosifen 这一菜名。',
              basis: 'reference',
              evidence: matching.map((r) => ({ sourceId: r.id, quote: r.title })),
            }
          : { analysis, basis: 'inference', evidence: [] }),
      })),
      limitations: [
        '预写的美国英语案例。分析仅依据公开文案与舍入播放量，分镜建议依据实拍素材。固定成片采用第一套反差方案。',
      ],
    },
    references,
  );
}
export function variant(action: PartialAction, current: string) {
  const choices = {
    hook: snapshot.analysis.formulas.map((f) => ({ target: f.hookEn, zh: f.hookZh })),
    caption: [
      snapshot.copy.caption,
      {
        target: 'One bowl, foggy glasses. What would you try first?',
        zh: '一碗粉，眼镜全起雾了。你会先吃哪一口？',
      },
    ],
    narration: [
      { target: 'Spicy noodles. Foggy glasses. Worth it.', zh: '粉很辣，眼镜起雾，值了。' },
      { target: 'Luosifen. One slurp and I can’t see.', zh: '螺蛳粉，嗦一口眼镜就起雾了。' },
    ],
    humanize: [
      {
        target: 'I went in for the chili. My glasses had other plans.',
        zh: '我是冲着辣椒去的，眼镜可不这么想。',
      },
      { target: 'Okay, nobody warned my glasses about this bowl.', zh: '没人提醒我的眼镜这碗粉有多热。' },
    ],
  };
  return choices[action].find((v) => v.target !== current) || choices[action][0];
}
