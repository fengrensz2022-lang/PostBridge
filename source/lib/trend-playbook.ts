import type { TikTokPost } from './discovery';

export type PlaybookDimension = 'hook' | 'visual' | 'audio' | 'culture';

export type PlaybookSample = {
  id: string;
  rank: number;
  title: string;
  summary: string;
  url: string;
  author: string;
  viewCount?: number;
  language: string;
};

export type ViralTechnique = {
  dimension: PlaybookDimension;
  label: string;
  headline: string;
  hitRate: number;
  hitCount: string;
  insight: string;
  evidenceIds: string[];
};

export type ViralFormula = {
  id: string;
  tag: string;
  title: string;
  whyItWorks: string;
  duration: string;
  hookEn: string;
  hookZh: string;
  shotChecklist: [string, string, string];
  ctaHint: string;
};

export type ViralPlaybook = {
  keyword: string;
  sampleCount: number;
  topViews: number;
  avgViews: number;
  verdict: string;
  techniques: ViralTechnique[];
  formulas: ViralFormula[];
  generatedAt: string;
};

export const PLAYBOOK_DIMENSIONS: Record<PlaybookDimension, string> = {
  hook: '黄金 3 秒 Hook',
  visual: '视觉与剪辑节奏',
  audio: '声音与情绪张力',
  culture: '文化反差与互动痛点',
};

export const PLAYBOOK_DIMENSION_ORDER: PlaybookDimension[] = ['hook', 'visual', 'audio', 'culture'];

export function selectTopSamples(posts: TikTokPost[], max = 10): PlaybookSample[] {
  const ranked = [...posts]
    .sort((a, b) => (b.viewCount ?? -1) - (a.viewCount ?? -1))
    .slice(0, Math.max(1, Math.min(max, 12)));
  return ranked.map((p, idx) => ({
    id: p.id,
    rank: idx + 1,
    title: (p.title || '').slice(0, 200),
    summary: (p.summary || '').slice(0, 320),
    url: p.url,
    author: p.username ? `@${p.username}` : p.authorName || 'TikTok 创作者',
    viewCount: p.viewCount,
    language: p.language,
  }));
}

export function formatCompactViews(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n) || n < 0) return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString('zh-CN');
}

function cleanStr(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

export function parsePlaybookResult(raw: unknown, samples: PlaybookSample[], keyword: string): ViralPlaybook {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('invalid_playbook_root');
  }
  const obj = raw as Record<string, unknown>;
  const validIds = new Set(samples.map((s) => s.id));
  const verdict = cleanStr(obj.verdict, 240);
  if (!verdict) throw new Error('missing_verdict');

  const rawTechs = Array.isArray(obj.techniques) ? obj.techniques : [];
  const techMap = new Map<PlaybookDimension, ViralTechnique>();
  for (const item of rawTechs) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    const dim = String(t.dimension || '').trim() as PlaybookDimension;
    if (!PLAYBOOK_DIMENSION_ORDER.includes(dim) || techMap.has(dim)) continue;
    const headline = cleanStr(t.headline, 90);
    const insight = cleanStr(t.insight, 260);
    if (!headline || !insight) continue;
    const rawRate = Number(t.hitRate);
    const hitRate = Number.isFinite(rawRate) ? Math.max(10, Math.min(100, Math.round(rawRate))) : 60;
    const hitCount =
      cleanStr(t.hitCount, 30) ||
      `${Math.max(1, Math.round((hitRate / 100) * samples.length))}/${samples.length} 条命中`;
    const evidenceIds = Array.isArray(t.evidenceIds)
      ? t.evidenceIds
          .map((x) => String(x || '').trim())
          .filter((id) => validIds.has(id))
          .slice(0, 3)
      : [];
    techMap.set(dim, {
      dimension: dim,
      label: PLAYBOOK_DIMENSIONS[dim],
      headline,
      hitRate,
      hitCount,
      insight,
      evidenceIds,
    });
  }
  if (techMap.size < 4) throw new Error('incomplete_techniques');
  const techniques = PLAYBOOK_DIMENSION_ORDER.map((d) => techMap.get(d)!);

  const rawFormulas = Array.isArray(obj.formulas) ? obj.formulas : [];
  const formulas: ViralFormula[] = [];
  for (let i = 0; i < rawFormulas.length && formulas.length < 3; i++) {
    const item = rawFormulas[i];
    if (!item || typeof item !== 'object') continue;
    const f = item as Record<string, unknown>;
    const title = cleanStr(f.title, 80);
    const whyItWorks = cleanStr(f.whyItWorks, 220);
    const hookEn = cleanStr(f.hookEn, 220);
    const hookZh = cleanStr(f.hookZh, 200);
    const shotsRaw = Array.isArray(f.shotChecklist)
      ? f.shotChecklist.map((s) => cleanStr(s, 140)).filter(Boolean)
      : [];
    if (!title || !whyItWorks || !hookEn || !hookZh || shotsRaw.length < 3) continue;
    formulas.push({
      id: `formula-${formulas.length + 1}`,
      tag: cleanStr(f.tag, 40) || `FORMULA 0${formulas.length + 1}`,
      title,
      whyItWorks,
      duration: cleanStr(f.duration, 24) || '18–28s',
      hookEn,
      hookZh,
      shotChecklist: [shotsRaw[0], shotsRaw[1], shotsRaw[2]],
      ctaHint: cleanStr(f.ctaHint, 120) || '在评论区抛出二选一问题拉升互动',
    });
  }
  if (formulas.length < 3) throw new Error('incomplete_formulas');

  const viewsList = samples
    .map((s) => s.viewCount)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0);
  const topViews = viewsList.length ? Math.max(...viewsList) : 0;
  const avgViews = viewsList.length ? Math.round(viewsList.reduce((a, b) => a + b, 0) / viewsList.length) : 0;

  return {
    keyword,
    sampleCount: samples.length,
    topViews,
    avgViews,
    verdict,
    techniques,
    formulas,
    generatedAt: new Date().toISOString(),
  };
}
