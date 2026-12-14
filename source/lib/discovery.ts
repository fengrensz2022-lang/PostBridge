import { mapKeywords } from './keywords';
import { expandTerms } from '../server/search-terms';
import { recallTerms } from './recall-terms';

export type ContentLanguage = 'zh' | 'en' | 'es' | 'unknown';
export type ContentRegion = 'overseas' | 'domestic' | 'unknown';
export type TikTokPost = {
  id: string;
  url: string;
  title: string;
  summary: string;
  score: number;
  language: ContentLanguage;
  region: ContentRegion;
  regionSource?: string;
  username?: string;
  authorName?: string;
  authorUrl?: string;
  thumbnail?: string;
  avatar?: string;
  coverTrace?: import('../server/tiktok-media').MediaTrace;
  avatarTrace?: import('../server/tiktok-media').MediaTrace;
  mediaCheckedAt?: number;
  publishedAt?: string;
  viewCount?: number;
  metricsAt?: number;
  metricsSource?: string;
  dailyGrowth?: number;
  growthFrom?: number;
  growthTo?: number;
  metadataStatus: 'available' | 'unavailable';
  fetchedAt: string;
};
export type DiscoveryData = {
  posts: TikTokPost[];
  expandedTerms: string[];
  cached: boolean;
  fetchedAt: string;
  warnings: string[];
  pendingResults: { url: string; title: string }[];
  diagnostics: {
    raw: number;
    filtered: number;
    duplicates: number;
    pending: number;
    valid: number;
    requests: number;
    cacheHits: number;
    queries: string[];
    metadataAvailable: number;
    strategy?: string;
    checkedIds?: string[];
    hasMore?: boolean;
  };
};
const foodTerms = [
  {
    match: /螺[蛳螄丝]粉|luosifen|snail.*noodle/i,
    terms: [
      'luosifen',
      'river snail rice noodles',
      'Liuzhou snail noodle soup',
      'luosifen recipe',
      '#luosifen',
    ],
  },
  {
    match: /火锅|hot\s?pot/i,
    terms: ['Chinese hot pot', 'Sichuan hotpot', 'spicy hot pot broth', 'hot pot recipe', '#hotpot'],
  },
  {
    match: /饺子|dumpling|jiaozi/i,
    terms: ['Chinese dumplings', 'jiaozi', 'dumpling folding', 'homemade dumplings', '#dumplings'],
  },
  {
    match: /煎饼|jianbing/i,
    terms: ['jianbing', 'Chinese breakfast crepe', 'jianbing street food', 'jianbing making', '#jianbing'],
  },
  {
    match: /麻婆豆腐|mapo tofu/i,
    terms: ['mapo tofu', 'Sichuan spicy tofu', 'mapo tofu recipe', 'Chinese tofu cooking', '#mapotofu'],
  },
  {
    match: /包子|baozi|steamed bun/i,
    terms: ['baozi', 'Chinese steamed buns', 'steamed bun filling', 'baozi making', '#steamedbuns'],
  },
  {
    match: /月饼|mooncake/i,
    terms: ['mooncake', 'Chinese mooncakes', 'mooncake filling', 'mooncake recipe', '#mooncake'],
  },
  {
    match: /凉皮|liangpi/i,
    terms: ['liangpi', 'Chinese cold skin noodles', 'Shaanxi cold noodles', 'liangpi recipe', '#liangpi'],
  },
  {
    match: /烧烤|shaokao/i,
    terms: [
      'Chinese barbecue',
      'shaokao',
      'Chinese street food skewers',
      'grilled skewers recipe',
      '#chinesebbq',
    ],
  },
  {
    match: /奶茶|bubble tea|boba/i,
    terms: ['bubble tea', 'boba milk tea', 'tapioca pearls', 'bubble tea recipe', '#boba'],
  },
];
export function discoveryTerms(keyword: string): { terms: string[]; mapped: boolean } {
  const old = baseTerms(keyword);
  const terms = recallTerms(keyword, old.terms);
  return { terms, mapped: terms.length > 0 };
}
function baseTerms(keyword: string): { terms: string[]; mapped: boolean } {
  const entry = foodTerms.find((x) => x.match.test(keyword));
  if (entry) return { terms: [...entry.terms], mapped: true };
  const mapped = mapKeywords(keyword);
  if (!mapped.complete) return { terms: [], mapped: false };
  // Keep the existing vocabulary for previously supported topics.
  if (/刺绣|螺钿|汉服|陶瓷|茶具/.test(keyword))
    return { terms: [mapped.text, ...expandTerms(keyword, mapped.text)].slice(0, 5), mapped: true };
  return {
    terms: [
      mapped.text,
      `${mapped.text} recipe`,
      `${mapped.text} cooking`,
      `${mapped.text} street food`,
      `#${mapped.text.replace(/\W/g, '')}`,
    ],
    mapped: true,
  };
}
export const foodExamples = ['螺蛳粉', '麻辣烫', '冰糖葫芦', '北京烤鸭', '兰州牛肉面'];
export const languageLabels: Record<ContentLanguage | 'all', string> = {
  all: '不限',
  zh: '中文',
  en: '英文',
  es: '西班牙文',
  unknown: '语言未确定',
};
export const regionLabels: Record<ContentRegion | 'all', string> = {
  all: '全部',
  overseas: '海外',
  domestic: '国内',
  unknown: '地区未确定',
};
export type SortOrder = 'relevance' | 'latest' | 'views' | 'growth';
export function filterPosts(
  posts: TikTokPost[],
  language: ContentLanguage | 'all',
  region: ContentRegion | 'all',
  sort: SortOrder,
) {
  const byLanguage = posts.filter((p) => language === 'all' || p.language === language);
  const counts = {
    all: byLanguage.length,
    overseas: byLanguage.filter((p) => p.region === 'overseas').length,
    domestic: byLanguage.filter((p) => p.region === 'domestic').length,
    unknown: byLanguage.filter((p) => p.region === 'unknown').length,
  };
  const visible = byLanguage
    .filter((p) => region === 'all' || p.region === region)
    .sort((a, b) =>
      sort === 'latest'
        ? Date.parse(b.publishedAt || '') - Date.parse(a.publishedAt || '')
        : sort === 'views'
          ? (b.viewCount ?? -1) - (a.viewCount ?? -1)
          : sort === 'growth'
            ? (b.dailyGrowth ?? -1) - (a.dailyGrowth ?? -1)
            : b.score - a.score,
    );
  return { visible, counts };
}
export function toggleReference(selected: TikTokPost[], post: TikTokPost) {
  if (selected.some((p) => p.id === post.id)) return selected.filter((p) => p.id !== post.id);
  return selected.length < 3 ? [...selected, post] : selected;
}
