import type { TikTokPost } from './discovery';
import { inspectURL } from '../server/filter';

export const REFERENCE_STORAGE = 'postbridge-tiktok-references-v1';
export const CREATION_STORAGE = 'postbridge-creation-draft-v1';
export const targetLanguages = {
  en: '英语 · English',
  es: '西班牙语 · Español',
  fr: '法语 · Français',
  ja: '日语 · 日本語',
};
export const targetCountries = [
  '美国',
  '英国',
  '法国',
  '西班牙',
  '墨西哥',
  '日本',
  '韩国',
  '新加坡',
  '澳大利亚',
] as const;
export const partialActions = ['hook', 'narration', 'caption', 'humanize'] as const;
export type PartialAction = (typeof partialActions)[number];
export const writingStyles = ['文化科普', '轻松幽默', '生活叙事', '测评推荐'] as const;
export const creationModes = {
  subtitles: '无口播 + 英文字幕',
  chinese: '中文口播 + 英文字幕',
  english: 'AI 英文配音',
  asmr: '纯视觉 / ASMR',
} as const;
export type CreationMode = keyof typeof creationModes;
export const modeGuides: Record<CreationMode,string> = {
  subtitles: '靠动作讲清因果。保留现场声，英文字幕跟动作出现，每屏只解释一件事。',
  chinese: '用中文讲自己的判断，英文字幕传达意思。保留说话间隙，让关键动作有声音。',
  english: '先锁画面，再按镜头时长写英文配音短句。给第一口留白，导出配音表供合成。',
  asmr: '不用字幕和人声。分轨录环境底声、近场动作和收尾余响，按声音的起落切镜。',
};
export type PlanShot = {
  timing: string; action: string; audio: string;
  label?: string; purpose?: string;
  scale?: string; camera?: string; transition?: string; rationale?: string;
  subtitle?: string; voice?: string; sourceId?: string; sourceQuote?: string;
};
export type Brief = {
  creationMode?: CreationMode;
  language: keyof typeof targetLanguages;
  audience: string;
  country?: string;
  topic?: string;
  useCase: string;
  content: string;
  notes: string;
  originalScript?: string;
  selectedAngle?: string;
  style: (typeof writingStyles)[number];
};
export type Source = Pick<TikTokPost, 'id' | 'url' | 'title' | 'summary'>;
export type CreationRequest = Brief & { references: Source[] };
export type Bilingual = { target: string; zh: string };
export type CulturalTerm = { term: string; explanation: string; badgeText: string };
export const insightTopics = [
  'audience',
  'difference',
  'concepts',
  'barriers',
  'choices',
  'identity',
] as const;
export const insightLabels: Record<(typeof insightTopics)[number], string> = {
  audience: '受众认知与内容偏好',
  difference: '饮食文化认知差异',
  concepts: '需要解释的美食概念',
  barriers: '减少陌生感与理解障碍',
  choices: '叙事、镜头与表达选择',
  identity: '保留中国饮食文化特色',
};
export type CreationResult = {
  creationMode?: CreationMode;
  filming: {
    theme: string;
    hook: Bilingual;
    shots: PlanShot[];
    pacing: string;
  };
  copy: { title: Bilingual; narration: Bilingual; caption: Bilingual; hashtags: string[] };
  hookAlternatives?: Bilingual[];
  culturalGlossary?: CulturalTerm[];
  insights: {
    topic: (typeof insightTopics)[number];
    analysis: string;
    recommendation: string;
    basis: 'reference' | 'inference';
    evidence: { sourceId: string; quote: string }[];
  }[];
  sourceMethods?: {
    sourceId: string;
    quote: string;
    technique: string;
    application: string;
    target: 'hook' | 'shots' | 'pacing' | 'caption';
  }[];
  limitations: string[];
};
export const emptyBrief: Brief = {
  language: 'en',
  country: '美国',
  audience: '',
  useCase: '',
  content: '',
  notes: '',
  originalScript: '',
  selectedAngle: '',
  style: '文化科普',
};
export class CreationError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
function text(v: unknown, max: number, required = true): string {
  if (typeof v !== 'string' || v.length > max || (required && !v.trim()))
    throw new CreationError(400, '内容格式不完整或超过长度限制，请检查输入。');
  return v.trim();
}
export function parseCreationRequest(raw: unknown): CreationRequest {
  if (
    !record(raw) ||
    !Object.hasOwn(targetLanguages, String(raw.language)) ||
    !writingStyles.includes(raw.style as Brief['style'])
  )
    throw new CreationError(400, '请选择有效的目标语言和写作风格。');
  if (raw.creationMode !== undefined && !Object.hasOwn(creationModes, String(raw.creationMode)))
    throw new CreationError(400, '请选择有效创作模式。');
  const refs = raw.references ?? [];
  if (!Array.isArray(refs) || refs.length > 3) throw new CreationError(400, '最多使用 3 条参考内容。');
  const identities = new Set<string>();
  const references = refs.map((r) => {
    if (!record(r)) throw new CreationError(400, '参考内容格式无效，请返回搜索页重新选择。');
    const url = inspectURL(text(r.url, 2000));
    if (url?.platform !== 'TikTok' || url.validation !== 'recognized' || identities.has(url.identity))
      throw new CreationError(400, '参考内容须为互不重复的 TikTok 原帖链接。');
    identities.add(url.identity);
    return {
      id: url.identity,
      url: url.url,
      title: text(r.title, 600, false),
      summary: text(r.summary, 2000, false),
    };
  });
  if (raw.country !== undefined && !targetCountries.includes(raw.country as (typeof targetCountries)[number]))
    throw new CreationError(400, '请选择有效的国家或地区。');
  const originalScript = raw.originalScript !== undefined ? text(raw.originalScript, 4000, false) : '';
  const selectedAngle = raw.selectedAngle !== undefined ? text(raw.selectedAngle, 150, false) : '';
  return {
    ...(raw.creationMode ? { creationMode: raw.creationMode as CreationMode } : {}),
    topic: text(raw.topic ?? '', 120, false),
    country: raw.country as string | undefined,
    language: raw.language as Brief['language'],
    style: raw.style as Brief['style'],
    audience: text(raw.audience ?? '', 300, !raw.country),
    useCase: text(raw.useCase, 300),
    content: text(raw.content, 3000),
    notes: text(raw.notes ?? '', 1000, false),
    ...(originalScript ? { originalScript } : {}),
    ...(selectedAngle ? { selectedAngle } : {}),
    references,
  };
}
export function selectedSources(value: unknown): TikTokPost[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value
    .filter((p): p is TikTokPost => {
      if (
        !record(p) ||
        typeof p.id !== 'string' ||
        typeof p.url !== 'string' ||
        typeof p.title !== 'string' ||
        typeof p.summary !== 'string'
      )
        return false;
      const u = inspectURL(p.url);
      if (u?.platform !== 'TikTok' || u.validation !== 'recognized' || seen.has(u.identity)) return false;
      seen.add(u.identity);
      return true;
    })
    .slice(0, 3)
    .map((p) => ({ ...p, title: p.title.slice(0, 600), summary: p.summary.slice(0, 2000) }));
}
export function sourcePayload(posts: TikTokPost[]): Source[] {
  return posts.map((p) => ({
    id: inspectURL(p.url)!.identity,
    url: p.url,
    title: p.title,
    summary: p.summary,
  }));
}
export function creationFingerprint(brief: Brief, posts: TikTokPost[]): string {
  return JSON.stringify({ ...brief, references: sourcePayload(posts) });
}

/** Reject incomplete model output and unsupported/fabricated source quotes before rendering. */
export function parseCreationResult(
  value: unknown,
  references: Source[],
  allowIncompleteDraft = false,
): CreationResult {
  const fail = (code = 'invalid_shape') => {
    throw new CreationError(
      502,
      `AI 返回内容不完整或参考依据无法核对，未展示该结果。请重新生成。（原因：${code}）`,
      code,
    );
  };
  const str = (v: unknown, max = 1800): string => {
    if (typeof v !== 'string') return fail(`text_${typeof v}_0_max${max}`);
    const t = v.trim();
    if (!allowIncompleteDraft && !t) return fail(`text_empty_max${max}`);
    return t.length > max ? t.slice(0, max) : t;
  };
  const obj = (v: unknown): Record<string, unknown> => (record(v) ? v : fail('invalid_object'));
  const list = (v: unknown, min: number, max: number, cap = false): unknown[] => {
    if (!Array.isArray(v) || v.length < min || (!cap && v.length > max))
      return fail(`array_expected_${min}_${max}_got_${Array.isArray(v) ? v.length : typeof v}`);
    return cap && v.length > max ? v.slice(0, max) : v;
  };
  const pair = (v: unknown): Bilingual => {
    const p = obj(v);
    return { target: str(p.target), zh: str(p.zh) };
  };
  const root = obj(value),
    f = obj(root.filming),
    c = obj(root.copy);
  const mode = typeof root.creationMode === 'string' && Object.hasOwn(creationModes,root.creationMode)
    ? root.creationMode as CreationMode : undefined;
  const filming = {
    theme: str(f.theme, 400),
    hook: pair(f.hook),
    shots: list(f.shots, 3, 8, true).map((s): PlanShot => {
      const shot = obj(s);
      const detail: PlanShot = { timing: str(shot.timing, 100), action: str(shot.action, 700), audio: str(shot.audio, 500) };
      for (const key of ['label','purpose','scale','camera','transition','rationale','subtitle','voice'] as const) {
        if (typeof shot[key] === 'string') detail[key] = shot[key].trim().slice(0,500);
      }
      if (mode === 'asmr' || mode === 'subtitles') delete detail.voice;
      if (mode === 'asmr' || mode === 'english') delete detail.subtitle;
      const ref = references.find(r => r.id === shot.sourceId);
      if (ref && typeof shot.sourceQuote === 'string' && shot.sourceQuote.trim() &&
          (ref.title.includes(shot.sourceQuote) || ref.summary.includes(shot.sourceQuote))) {
        detail.sourceId = ref.id;
        detail.sourceQuote = shot.sourceQuote.slice(0,100);
      }
      return detail;
    }),
    pacing: str(f.pacing, 800),
  };
  const rawTags = typeof c.hashtags === 'string' ? c.hashtags.split(/\s+/).filter(Boolean) : c.hashtags;
  const copy = {
    title: pair(c.title),
    narration: mode ? {
      target: mode==='english' ? filming.shots.map(s=>s.voice).filter(Boolean).join(' ') : '',
      zh: mode==='chinese' ? filming.shots.map(s=>s.voice).filter(Boolean).join('') : '',
    } : pair(c.narration),
    caption: pair(c.caption),
    hashtags: list(rawTags, allowIncompleteDraft ? 0 : 2, 8, true).map((h) => str(h, 100)),
  };
  const topics = new Set<string>();
  const normalize = (s: string) =>
    s
      .replace(/[“”„‟]/g, '"')
      .replace(/[‘’‚‛]/g, "'")
      .replace(/\\+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  const stripOuterQuotes = (s: string) => s.replace(/^["'“”‘’「」]+|["'“”‘’「」]+$/g, '').trim();
  const insights = list(root.insights, 6, 6).map((item) => {
    const i = obj(item),
      topic = str(i.topic);
    if (
      !insightTopics.includes(topic as (typeof insightTopics)[number]) ||
      topics.has(topic) ||
      !['reference', 'inference'].includes(String(i.basis))
    )
      return fail('insight_topic_or_basis');
    topics.add(topic);
    const evidence = list(i.evidence ?? [], 0, 12, true).map((item) => {
      const e = obj(item),
        sourceId = str(e.sourceId, 120),
        quote = str(e.quote, 350),
        source = references.find((r) => r.id === sourceId);
      if (!source) return fail('unknown_source');
      const nQuote = stripOuterQuotes(normalize(quote));
      const nTitle = normalize(source.title),
        nSummary = normalize(source.summary),
        nCombined = `${nTitle} ${nSummary}`;
      const loose = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '');
      const lQuote = loose(nQuote),
        lCombined = loose(nCombined);
      const exactHit =
        !!nQuote && (nTitle.includes(nQuote) || nSummary.includes(nQuote) || nCombined.includes(nQuote));
      const looseHit = lQuote.length >= 6 && lCombined.includes(lQuote);
      if (!exactHit && !looseHit) return fail('quote_not_exact');
      return { sourceId, quote };
    });
    if ((i.basis === 'reference' && !evidence.length) || (i.basis === 'inference' && evidence.length))
      return fail('basis_evidence_mismatch');
    return {
      topic: topic as (typeof insightTopics)[number],
      analysis: str(i.analysis),
      recommendation: str(i.recommendation),
      basis: i.basis as 'reference' | 'inference',
      evidence,
    };
  });
  let hookAlternatives: Bilingual[] | undefined;
  if (Array.isArray(root.hookAlternatives)) {
    const parsed = root.hookAlternatives
      .filter(
        (h): h is Record<string, unknown> =>
          record(h) &&
          typeof h.target === 'string' &&
          typeof h.zh === 'string' &&
          !!h.target.trim() &&
          !!h.zh.trim(),
      )
      .slice(0, 3)
      .map((h) => ({ target: String(h.target).trim().slice(0, 400), zh: String(h.zh).trim().slice(0, 400) }));
    if (parsed.length) hookAlternatives = parsed;
  }
  let culturalGlossary: CulturalTerm[] | undefined;
  if (Array.isArray(root.culturalGlossary)) {
    const parsed = root.culturalGlossary
      .filter(
        (g): g is Record<string, unknown> =>
          record(g) &&
          typeof g.term === 'string' &&
          typeof g.explanation === 'string' &&
          typeof g.badgeText === 'string' &&
          !!g.term.trim() &&
          !!g.badgeText.trim(),
      )
      .slice(0, 5)
      .map((g) => ({
        term: String(g.term).trim().slice(0, 80),
        explanation: String(g.explanation).trim().slice(0, 240),
        badgeText: String(g.badgeText).trim().slice(0, 80),
      }));
    if (parsed.length) culturalGlossary = parsed;
  }
  return {
    ...(mode ? {creationMode: mode} : {}),
    filming,
    copy,
    ...(hookAlternatives ? { hookAlternatives } : {}),
    ...(culturalGlossary ? { culturalGlossary } : {}),
    insights,
    limitations: list(root.limitations, 1, 6, true).map((l) => str(l, 700)),
  };
}
export function filmingText(result: CreationResult): string {
  const f = result.filming;
  return [f.theme, result.creationMode && creationModes[result.creationMode], '开场', f.hook.zh,
    result.creationMode !== 'asmr' && f.hook.target, '建议拍摄镜头',
    ...f.shots.map(s => [s.timing, s.scale, s.camera, s.action, s.audio, s.transition, s.rationale, s.sourceQuote, s.subtitle, s.voice].filter(Boolean).join(' ｜ ')), f.pacing].filter(Boolean).join('\n\n');
}
export function copyText(result: CreationResult): string {
  return (
    (['title', 'narration', 'caption'] as const)
      .map(
        (key, i) => key === 'narration' && result.creationMode ? '' :
          `${['发布标题', '简短口播', 'TikTok Caption'][i]}\n${result.copy[key].target}\n中文：${result.copy[key].zh}`,
      )
      .join('\n\n') +
    '\n\n' +
    result.copy.hashtags.join(' ')
  );
}

export function parsePartialValue(value: unknown): Bilingual {
  if (
    !record(value) ||
    typeof value.target !== 'string' ||
    typeof value.zh !== 'string' ||
    !value.target.trim() ||
    !value.zh.trim() ||
    value.target.length > 1800 ||
    value.zh.length > 1800
  )
    throw new CreationError(502, '局部生成内容格式不完整，请重试。');
  return { target: value.target.trim(), zh: value.zh.trim() };
}
/** Only the requested field changes; all edits and provenance remain intact. */
export function mergePartial(
  result: CreationResult,
  action: PartialAction,
  value: Bilingual,
): CreationResult {
  const next = structuredClone(result);
  if (action === 'hook') {
    next.filming.hook = value;
    const first=next.filming.shots[0];
    if (next.creationMode === 'asmr') first.action = value.zh;
    if (next.creationMode === 'chinese') first.voice = value.zh;
    if (next.creationMode === 'english') first.voice = value.target;
    if (next.creationMode === 'english') next.copy.narration.target=next.filming.shots.map(s=>s.voice).filter(Boolean).join(' ');
    if (next.creationMode === 'chinese') next.copy.narration.zh=next.filming.shots.map(s=>s.voice).filter(Boolean).join('');
    if (next.creationMode === 'chinese' || next.creationMode === 'subtitles') first.subtitle=value.target;
  }
  else if (action === 'humanize') next.copy.narration = value;
  else next.copy[action] = value;
  return next;
}

export function topicKey(topic: string): string {
  return topic.trim().normalize('NFKC').toLowerCase();
}
export function referenceStorageKey(topic: string): string {
  return REFERENCE_STORAGE + ':topic:' + encodeURIComponent(topicKey(topic));
}
export function draftStorageKey(topic: string): string {
  return CREATION_STORAGE + ':topic-v2:' + encodeURIComponent(topicKey(topic));
}
export function topicFromSearch(from: string | null): string {
  if (!from?.startsWith('/search?')) return '';
  return (new URLSearchParams(from.slice(from.indexOf('?') + 1)).get('q') || '').trim().slice(0, 120);
}
export function briefForTopic(topic: string): Brief {
  return { ...emptyBrief, topic, content: topic ? `我准备介绍${topic}。` : '' };
}
export function validateGrounding(result: CreationResult, input: CreationRequest): void {
  if (
    input.topic &&
    (!result.filming.theme.includes(input.topic) || !result.copy.title.zh.includes(input.topic))
  )
    throw new CreationError(502, '生成主题与当前搜索词不一致，已保留原稿，请重新生成。');
}
