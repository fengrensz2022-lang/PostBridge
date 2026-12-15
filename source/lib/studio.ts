import {showcase} from './mode';
import { z } from 'zod';
import type { TikTokPost } from './discovery';
import type { Brief, CreationResult } from './creation';
import { apiSettingsHeaders } from 'pb-settings';

export const shotSchema = z.object({
  id: z.string().min(1).max(50),
  duration: z.number().min(1).max(30),
  action: z.string().min(1).max(700),
  audio: z.string().max(700),
  material: z.string().min(1).max(500),
});
export const trendSchema = z.object({
  theme: z.string().min(1).max(500),
  observations: z
    .array(
      z.object({
        title: z.string().max(150),
        detail: z.string().max(900),
        basis: z.enum(['title-summary', 'metrics', 'creative-proposal']),
        sourceIds: z.array(z.string()).max(3),
      }),
    )
    .min(1)
    .max(8),
  culture: z.string().min(1).max(1600),
  storyboard: z.array(shotSchema).min(1).max(12),
  scope: z.string().max(700),
});
export type Trend = z.infer<typeof trendSchema>;
export const segmentSchema = z
  .object({
    assetId: z.string().uuid(),
    shotId: z.string().max(50),
    start: z.number().min(0).max(600),
    end: z.number().positive().max(600),
    caption: z.string().max(250),
    badge: z.string().max(80).optional(),
    speed: z.number().min(1).max(2).optional(),
    zoom: z.number().min(1).max(2).optional(),
    x: z.number().min(0).max(1).optional(),
    y: z.number().min(0).max(1).optional(),
    role: z.enum(['hook', 'detail', 'live', 'reaction']).optional(),
  })
  .refine((s) => s.end - s.start >= 0.2 - 1e-8 && s.end - s.start <= 30, '单镜头需为0.2–30秒有效区间');
export const voiceoverSchema = z.object({
  audioId: z.string().max(80).optional(),
  text: z.string().max(2400).optional(),
  voice: z.string().max(80).optional(),
  rate: z.string().max(16).optional(),
});
export const editPlanSchema = z
  .object({
    segments: z.array(segmentSchema).min(1).max(20),
    style: z.literal('tiktok').optional(),
    music: z.boolean().optional(),
    width: z.literal(1080),
    height: z.literal(1920),
    fps: z.literal(30),
    voiceover: voiceoverSchema.optional(),
  })
  .refine((p) => p.segments.reduce((n, s) => n + s.end - s.start, 0) <= 180, '成片最长180秒');
export type EditPlan = z.infer<typeof editPlanSchema>;
export type Asset = {
  id: string;
  name: string;
  size: number;
  type: string;
  duration?: number;
  width?: number;
  height?: number;
  description?: string;
  analysis?: string;
  analysisSource?: 'vision-frames' | 'manual';
  moments?: { t: number; score: number; x: number; y: number; face: number }[];
  frame?: string;
  src?: string;
};
export type StudioJob = {
  bundled?: boolean;
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  kind: 'inspect' | 'render';
  assetId?: string;
  plan?: EditPlan;
  logs: string[];
  output?: string;
  duration?: number;
  width?: number;
  height?: number;
  error?: string;
  updatedAt: number;
};
export type Creation = {
  recut?: boolean;
  sample?: boolean;
  luosifenDemo?: boolean;
  id: string;
  topic: string;
  references: TikTokPost[];
  searchResults?: TikTokPost[];
  brief?: Brief;
  result?: CreationResult;
  trend?: Trend;
  plan?: EditPlan;
  publish?: { title: string; description: string; hashtags: string };
  assets?: Asset[];
  jobs?: StudioJob[];
};

export class StudioError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function studioRequest(path: string, options: RequestInit = {}) {
  if (showcase) {
    const timeout = AbortSignal.timeout(600000);
    const {browserStudio}=await import('./browser-studio');
    return browserStudio(path, options, options.signal ? AbortSignal.any([options.signal,timeout]) : timeout);
  }
  const deadline = AbortSignal.timeout(
    path.endsWith('/one-click')
      ? 335000
      : options.body instanceof Blob
        ? 300000
        : options.method
          ? 115000
          : 15000,
  );
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  try {
    const r = await fetch('/api/studio' + path, {
      ...options,
      signal,
      cache: 'no-store',
      headers: {
        ...apiSettingsHeaders(),
        ...(typeof options.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data)
      throw new StudioError(
        data?.error ||
          (r.status === 413
            ? '文件过大，请检查素材大小。'
            : `工作室响应异常（HTTP ${r.status}），请检查本地服务。`),
        r.status,
      );
    return data;
  } catch (e) {
    if (deadline.aborted) throw Error('工作室请求超时，请检查任务状态后重试。');
    if (e instanceof TypeError) throw Error('无法连接工作室，请检查本地服务是否运行。');
    throw e;
  }
}
export const creationSlot = (topic: string) =>
  'postbridge-creation-id:' + topic.normalize('NFKC').trim().toLowerCase();
export async function ensureCreation(topic: string, patch: Partial<Creation>, preferredId?: string) {
  if(showcase){
 const id=preferredId||crypto.randomUUID(),slot='pb-portfolio:'+id;
 const record={...JSON.parse(sessionStorage.getItem(slot)||'{}'),...patch,id,topic};
 sessionStorage.setItem(slot,JSON.stringify(record));return record as Creation;
 }
 let id = preferredId;
  try {
    id ||= localStorage.getItem(creationSlot(topic)) || undefined;
  } catch {}
  // Stay under the API's byte limit. Preserve selections and the brief before auxiliary search history.
  const { searchResults, ...core } = patch;
  const encoder = new TextEncoder();
  let remaining = 149900 - encoder.encode(JSON.stringify({ topic, ...core })).length;
  const history = searchResults?.slice(0, 150).filter((post) => {
    const size = encoder.encode(JSON.stringify(post)).length + 1;
    if (size > remaining) return false;
    remaining -= size;
    return true;
  });
  const payload = JSON.stringify({ topic, ...core, searchResults: history });
  if (id) {
    try {
      return (await studioRequest('/creations/' + id, { method: 'PATCH', body: payload })) as Creation;
    } catch (e) {
      if (!(e instanceof StudioError && e.status === 404)) throw e;
    }
  }
  const d = await studioRequest('/creations', { method: 'POST', body: payload });
  try {
    localStorage.setItem(creationSlot(topic), d.id);
  } catch {}
  return d as Creation;
}

function round1(n: number): number {
  return Math.floor(n * 10) / 10;
}

const CJK_RE = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]+/g;

export function stripCjk(text: string): string {
  return text
    .replace(CJK_RE, ' ')
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const DISH_MAP: Array<[RegExp, string]> = [
  [/螺蛳粉|luosifen/i, 'Luosifen'],
  [/火锅|hotpot/i, 'Sichuan hotpot'],
  [/麻辣烫|malatang/i, 'Malatang'],
  [/烤串|烧烤|bbq/i, 'Chinese street BBQ'],
  [/饺子|dumpling/i, 'handmade dumplings'],
  [/煎饼|jianbing/i, 'crispy Jianbing'],
  [/凉皮|liangpi/i, 'cold chili noodles'],
  [/臭豆腐|stinky tofu/i, 'crispy stinky tofu'],
  [/肉夹馍|roujiamo/i, 'Chinese pork burger'],
  [/小笼包|xiaolongbao/i, 'soup dumplings'],
  [/酸菜鱼/i, 'pickled fish hotpot'],
  [/奶茶|milk tea/i, 'Chinese milk tea'],
];

export function toEnglishFoodName(topic: string): string {
  for (const [re, name] of DISH_MAP) {
    if (re.test(topic)) return name;
  }
  const clean = stripCjk(topic)
    .replace(/[^A-Za-z0-9\s'-]/g, '')
    .trim();
  if (clean.length >= 3 && /[A-Za-z]{3,}/.test(clean)) {
    return clean.slice(0, 36);
  }
  return 'this Chinese street food';
}

function extractCaptionLines(creation: Creation): string[] {
  const topic = creation.topic || '';
  const foodName = toEnglishFoodName(topic);
  const isLuosifen = foodName === 'Luosifen';
  const captions: string[] = [];

  const english = !creation.brief?.language || creation.brief.language === 'en';
  if (english && creation.result?.filming.hook.target) {
    const cleanHook = stripCjk(creation.result.filming.hook.target).slice(0, 240);
    if (cleanHook.length >= 8) captions.push(cleanHook);
  }
  if (english && creation.result?.copy.narration.target) {
    const sentences = creation.result.copy.narration.target
      .split(/(?<=[.!?])\s+/)
      .map((s) => stripCjk(s))
      .filter((s) => s.length >= 8);
    for (const s of sentences.slice(0, 7)) {
      captions.push(s.slice(0, 240));
    }
  }

  const defaults = isLuosifen
    ? [
        'Everyone warns you about the smell, until you take the first bite.',
        "This is real Luosifen, Guangxi's iconic spicy rice noodle soup.",
        'The broth simmers with river snails, roasted spices, and chili oil.',
        'Fermented bamboo shoots give it that bold, tangy kick.',
        'Crispy fried tofu skin soaks up every drop of the rich broth.',
        'Add crunchy peanuts, pickled beans, and wood ear mushrooms.',
        "One slurp of these chewy noodles and you're instantly hooked.",
        'Would you dare try a bowl of real Luosifen? Tell me below!',
      ]
    : [
        foodName === 'this Chinese street food'
          ? 'Wait till you see how authentic Chinese street food is served.'
          : `Wait till you see how real ${foodName} is served in China.`,
        'Forget standard takeout, this is pure local comfort food.',
        'Rich aroma, bold seasoning, and sizzling heat in every bite.',
        'Take a closer look at how it comes together.',
        'Look closely at the texture in this bite.',
        'Freshly made right in front of you, steaming hot.',
        "Once you try the authentic version, there's no going back.",
        "Save this spot and tell me if you'd try a bite!",
      ];

  for (const line of defaults) {
    if (captions.length >= 8) break;
    if (!captions.includes(line)) captions.push(line);
  }
  return captions;
}

/**
 * One-click timeline builder for domestic creators going global:
 * - Single long video: extracts a juicy mid-late 3s Hook first, then chronological beats.
 * - Multiple clips: maps 8 distinct pure-English beats cleanly across uploaded clips.
 */
export function buildOneClickPlan(creation: Creation, assets: Asset[]): EditPlan {
  const ready = assets.filter(
    (a): a is Asset & { duration: number } =>
      typeof a.duration === 'number' && Number.isFinite(a.duration) && a.duration >= 0.6 && a.duration <= 600,
  );
  if (!ready.length) throw Error('请先上传并完成至少 1 个视频素材检测，再使用一键成片');

  const captions = extractCaptionLines(creation);
  const segments: EditPlan['segments'] = [];

  if (ready.length === 1) {
    const a = ready[0];
    const dur = Math.min(600, a.duration);
    if (dur < 5) {
      segments.push({
        assetId: a.id,
        shotId: 'hook-1',
        start: 0,
        end: round1(Math.min(dur, 4.9)),
        caption: captions[0],
      });
    } else {
      const hookLen = round1(Math.min(3, dur * 0.25));
      const hookStart = round1(Math.min(Math.max(0, dur * 0.55), Math.max(0, dur - hookLen)));
      segments.push({
        assetId: a.id,
        shotId: 'hook-1',
        start: hookStart,
        end: round1(Math.min(dur, hookStart + hookLen)),
        caption: captions[0],
      });

      const bodyCount = dur >= 14 ? 3 : 2;
      const bodySlice = Math.min(5, dur / bodyCount);
      for (let i = 0; i < bodyCount; i++) {
        const start = round1((dur / bodyCount) * i);
        const end = round1(Math.min(dur, start + bodySlice));
        if (end - start >= 0.8) {
          segments.push({
            assetId: a.id,
            shotId: `shot-${i + 2}`,
            start,
            end,
            caption: captions[i + 1] || captions[captions.length - 1],
          });
        }
      }
    }
  } else {
    const targetCount = Math.min(Math.max(ready.length, 3), 8);
    for (let i = 0; i < targetCount; i++) {
      const a = ready[i % ready.length];
      const maxLen = i === 0 ? 3 : 4.5;
      const start = i >= ready.length ? round1(Math.min(a.duration * 0.4, Math.max(0, a.duration - 2))) : 0;
      const end = round1(Math.min(a.duration, start + Math.min(maxLen, a.duration - start)));
      if (end - start >= 0.6) {
        segments.push({
          assetId: a.id,
          shotId: i === 0 ? 'hook-1' : `shot-${i + 1}`,
          start,
          end,
          caption: captions[i % captions.length],
        });
      }
    }
  }

  return editPlanSchema.parse({ segments, width: 1080, height: 1920, fps: 30 });
}
