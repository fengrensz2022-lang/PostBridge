import type { TikTokPost } from './discovery';

export type NarrativeAngle = {
  id: string;
  label: string;
  englishTag: string;
  whyItWorks: string;
  hookIdea: string;
  useCase: string;
  noteHint: string;
};

export type OverseasBrief = {
  keyword: string;
  total: number;
  overseasCount: number;
  overseasRatio: number;
  englishCount: number;
  englishRatio: number;
  withViewsCount: number;
  topViews?: number;
  maxDailyGrowth?: number;
  readinessLevel: 'high' | 'medium' | 'early';
  readinessLabel: string;
  summary: string;
  angles: NarrativeAngle[];
};

function matchesAny(text: string, words: string[]): boolean {
  const lower = text.toLowerCase();
  return words.some((w) => lower.includes(w));
}

export function buildOverseasBrief(keyword: string, posts: TikTokPost[]): OverseasBrief {
  const clean = keyword.trim();
  const total = posts.length;
  const overseasCount = posts.filter(
    (p) => p.region === 'overseas' || p.language === 'en' || p.language === 'es',
  ).length;
  const englishCount = posts.filter((p) => p.language === 'en').length;
  const overseasRatio = total ? Math.round((overseasCount / total) * 100) : 0;
  const englishRatio = total ? Math.round((englishCount / total) * 100) : 0;

  const viewed = posts.filter(
    (p): p is TikTokPost & { viewCount: number } => typeof p.viewCount === 'number',
  );
  const topViews = viewed.length ? Math.max(...viewed.map((p) => p.viewCount)) : undefined;
  const growing = posts.filter(
    (p): p is TikTokPost & { dailyGrowth: number } => typeof p.dailyGrowth === 'number',
  );
  const maxDailyGrowth = growing.length ? Math.max(...growing.map((p) => p.dailyGrowth)) : undefined;

  let readinessLevel: OverseasBrief['readinessLevel'] = 'early';
  let readinessLabel = '海外样本偏少 · 适合先发占坑';
  let summary = `当前检索到 ${total} 条「${clean}」相关公开帖子，海外语境内容较少，适合用强视觉开头和食材科普抢占海外受众第一印象。`;

  if (total >= 6 && (overseasRatio >= 35 || englishRatio >= 40)) {
    readinessLevel = 'high';
    readinessLabel = '海外已有成熟讨论 · 适合差异化切入';
    summary = `样本中 ${overseasRatio}% 为海外语境、${englishRatio}% 为英语内容，海外受众已有基础认知，建议用更强的前 3 秒感官反差和地道食材拆解脱颖而出。`;
  } else if (total >= 3) {
    readinessLevel = 'medium';
    readinessLabel = '具备出海潜力 · 需补足文化语境';
    summary = `样本共 ${total} 条（海外占比 ${overseasRatio}%），建议把国内成片改成“先给视觉/声效冲击，再一句话解释核心食材”的海外叙事节奏。`;
  }

  const corpus = [clean, ...posts.slice(0, 12).map((p) => `${p.title} ${p.summary}`)].join(' ');
  const isStinkyOrFermented = matchesAny(corpus, [
    '螺蛳粉',
    'luosifen',
    '臭豆腐',
    'stinky',
    'fermented',
    '酸笋',
    'snail',
  ]);
  const isNoodleOrSoup = matchesAny(corpus, ['粉', '面', 'noodle', 'ramen', 'soup', '汤', '米线', '拉面']);
  const isSpicy = matchesAny(corpus, ['辣', '火锅', 'hotpot', 'spicy', 'chili', '麻', '串', '川']);

  const angles: NarrativeAngle[] = [
    isStinkyOrFermented
      ? {
          id: 'culture-shock',
          label: '气味反差 × 初次挑战',
          englishTag: 'CULTURE SHOCK / HONEST REACTION',
          whyItWorks:
            '美国 TikTok 观众对“闻起来争议大但吃起来上头”的中国风味极有好奇心，前 3 秒直接点破反差最容易拉高完播。',
          hookIdea: 'Everyone warns you about the smell—until you take the first bite.',
          useCase: '国内原片出海二创 · 气味反差挑战',
          noteHint:
            '采用“先抛出气味争议反转 + 解释酸笋发酵鲜味”的美国 TikTok 叙事，砍掉寒暄开头，前 3 秒直接出红油嗦粉特写。',
        }
      : {
          id: 'culture-contrast',
          label: '文化反差 × 刷新认知',
          englishTag: 'CULTURE CONTRAST / BEYOND TAKEOUT',
          whyItWorks: '把海外刻板印象里的中餐外卖与真实地道中国做法做对比，能迅速建立专业美食博主辨识度。',
          hookIdea: 'You will never find this real version on an American takeout menu.',
          useCase: '国内原片出海二创 · 刷新海外中餐认知',
          noteHint: '用“地道中国做法 vs 海外常见中餐”的视角改写，保留中文菜名，前 3 秒直接抛出视觉高光。',
        },
    isNoodleOrSoup || isSpicy
      ? {
          id: 'asmr-sensory',
          label: '红油与嗦粉 ASMR 沉浸感',
          englishTag: 'SIZZLE & SLURP ASMR',
          whyItWorks:
            '沸腾汤底、泼辣油、酥脆腐竹与嗦粉声天然跨语言，不靠复杂英文解说也能抓牢美国观众注意力。',
          hookIdea: 'Turn your sound up for the loudest chili-oil noodle bowl from China.',
          useCase: '国内原片出海二创 · ASMR 感官快剪',
          noteHint: '强调热油声、汤底滚沸和咀嚼声，口播极简短句化，配大字号英文短字幕与食材角标。',
        }
      : {
          id: 'asmr-craft',
          label: '极致工艺 × 治愈声效',
          englishTag: 'WOK CRAFT / SATISFYING PROCESS',
          whyItWorks: '明火颠勺、刀工、起锅瞬间的视听冲击具有天然跨文化传播力，极适合国内老片降维出海。',
          hookIdea: 'Watch how 3 minutes of high-heat wok craft transforms simple ingredients.',
          useCase: '国内原片出海二创 · 工艺与声效展示',
          noteHint: '压缩前置铺垫，突出高光动作与现场声音，用极简英文解说关键步骤。',
        },
    {
      id: 'ingredient-story',
      label: '食材拆解 × 一句话科普',
      englishTag: 'INGREDIENT DECODER',
      whyItWorks:
        '海外观众常因看不懂配料而划走；用 3 秒角标讲清关键食材的风味与吃法，能显著提高收藏与评论互动。',
      hookIdea: '3 secret toppings that make this Chinese street bowl dangerously addictive.',
      useCase: '国内原片出海二创 · 食材科普与吃法指南',
      noteHint:
        '重点拆解 2–3 个老外不认识的核心配料（如酸笋、腐竹、红油），用生活化英文类比味道与口感，结尾抛出互动问题。',
    },
  ];

  return {
    keyword: clean,
    total,
    overseasCount,
    overseasRatio,
    englishCount,
    englishRatio,
    withViewsCount: viewed.length,
    topViews,
    maxDailyGrowth,
    readinessLevel,
    readinessLabel,
    summary,
    angles,
  };
}
