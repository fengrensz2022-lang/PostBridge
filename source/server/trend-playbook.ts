import { CreationError } from '../lib/creation';
import { parsePlaybookResult, type PlaybookSample, type ViralPlaybook } from '../lib/trend-playbook';
import type { Env } from './api';
import type { Limiter } from './cache';
import { creationConfigured } from './creation';

const PLAYBOOK_PROMPT = `你是 PostBridge 的 TikTok 美食出海爆款拆解分析师。你的受众是准备从零开拍中国美食出海视频的创作者。
你将收到某个美食关键词下，按真实播放量排序的 Top TikTok 热门视频样本（包含 id、rank、title、summary、author、viewCount、language）。

任务：基于这批真实样本的标题、摘要与播放量表现，提炼为什么这类视频在海外 TikTok 上容易火，并给出 3 套创作者可以直接照着拍的「爆款公式」。

严格边界：
1. 只分析传入样本中真实出现的标题、摘要、表达角度和互动线索，不得虚构样本中未提及的评论、完播率或历史数据。
2. 所有分析、标题、清单使用简明、犀利、可落地的中文；每套公式的 hookEn 使用地道自然的美式 TikTok 短视频英文口播。
3. techniques 必须恰好返回 4 项，dimension 严格为 "hook"、"visual"、"audio"、"culture" 各一项：
   - hitRate 为 10–100 的整数，反映这批样本中大约多少比例的视频呈现出类似表达倾向。
   - hitCount 为类似 "7/10 条命中" 的短字符串。
   - evidenceIds 为 1–3 个真实存在的样本 id（必须逐字取自输入 samples 里的 id）。
4. formulas 必须恰好返回 3 套差异化的拍摄公式（例如：感官冲击/ASMR、文化反差挑战、街头工艺/食材揭秘），每套包含：
   - tag（简短英文分类标签，如 "SENSORY ASMR"）
   - title（中文公式名，16字以内）
   - whyItWorks（一句直击要害的原因，说明为何海外受众买账）
   - duration（建议时长，如 "18–25s"）
   - hookEn（黄金 3 秒英文口播，直接可用）
   - hookZh（对应中文意思）
   - shotChecklist（恰好 3 条字符串，按「0–3s 开场」「3–12s 中段高潮」「12–22s 结尾钩子」写明具体怎么拍）
   - ctaHint（一句评论区互动引导建议）
5. 严格只输出 JSON，不要 Markdown 代码围栏，不要额外解释。

JSON 格式：
{"verdict":"一句话总评这类视频在海外 TikTok 的核心流量密码","techniques":[{"dimension":"hook","headline":"短标题","hitRate":80,"hitCount":"8/10 条命中","insight":"具体手法拆解","evidenceIds":["样本id"]},{"dimension":"visual","headline":"...","hitRate":70,"hitCount":"...","insight":"...","evidenceIds":[]},{"dimension":"audio","headline":"...","hitRate":60,"hitCount":"...","insight":"...","evidenceIds":[]},{"dimension":"culture","headline":"...","hitRate":75,"hitCount":"...","insight":"...","evidenceIds":[]}],"formulas":[{"tag":"CULTURE SHOCK","title":"公式名","whyItWorks":"...","duration":"18–25s","hookEn":"...","hookZh":"...","shotChecklist":["0–3s：...","3–12s：...","12–22s：..."],"ctaHint":"..."}]}`;

function parseSamplesInput(raw: unknown): { keyword: string; samples: PlaybookSample[] } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new CreationError(400, '请求参数无效。');
  }
  const body = raw as Record<string, unknown>;
  const keyword = typeof body.keyword === 'string' ? body.keyword.trim().slice(0, 120) : '';
  if (!keyword) throw new CreationError(400, '缺少关键词。');
  if (!Array.isArray(body.samples) || body.samples.length === 0) {
    throw new CreationError(400, '至少需要 1 条真实 TikTok 视频样本才能进行爆款拆解。');
  }
  const samples: PlaybookSample[] = [];
  for (let i = 0; i < body.samples.length && samples.length < 12; i++) {
    const item = body.samples[i];
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const id = typeof s.id === 'string' ? s.id.trim().slice(0, 120) : '';
    const url = typeof s.url === 'string' ? s.url.trim().slice(0, 300) : '';
    if (!id || !url) continue;
    samples.push({
      id,
      rank:
        typeof s.rank === 'number' && Number.isFinite(s.rank)
          ? Math.max(1, Math.round(s.rank))
          : samples.length + 1,
      title: typeof s.title === 'string' ? s.title.trim().slice(0, 200) : '',
      summary: typeof s.summary === 'string' ? s.summary.trim().slice(0, 320) : '',
      url,
      author: typeof s.author === 'string' ? s.author.trim().slice(0, 80) : 'TikTok 创作者',
      viewCount:
        typeof s.viewCount === 'number' && Number.isFinite(s.viewCount) && s.viewCount >= 0
          ? s.viewCount
          : undefined,
      language: typeof s.language === 'string' ? s.language.trim().slice(0, 20) : 'other',
    });
  }
  if (!samples.length) throw new CreationError(400, '样本数据无效，请重新搜索后再试。');
  return { keyword, samples };
}

export async function analyzeViralPlaybook(
  raw: unknown,
  env: Env,
  fetcher: typeof fetch,
  limiter: Limiter,
): Promise<{ mode: 'ai'; playbook: ViralPlaybook }> {
  const { keyword, samples } = parseSamplesInput(raw);
  if (!creationConfigured(env)) {
    throw new CreationError(
      503,
      'AI 爆款拆解需要配置 DeepSeek / AI API Key。请点击右上角「API 设置」填写后即可一键拆解。',
    );
  }

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: PLAYBOOK_PROMPT },
    { role: 'user', content: JSON.stringify({ keyword, samples }) },
  ];
  const signal = AbortSignal.timeout(75000);

  for (let attempt = 0; attempt < 2; attempt++) {
    if (limiter.take('ai:playbook:daily', 60, 86400000)) {
      throw new CreationError(429, '今日 AI 爆款拆解次数已达上限，请明天再试。');
    }
    let response: Response;
    try {
      response = await fetcher(env.AI_BASE_URL!.replace(/\/+$/, '') + '/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.AI_API_KEY}`,
          'Content-Type': 'application/json',
        },
        redirect: 'manual',
        body: JSON.stringify({
          model: env.AI_MODEL,
          ...(new URL(env.AI_BASE_URL!).hostname === 'api.deepseek.com'
            ? { thinking: { type: 'disabled' } }
            : {}),
          messages,
          temperature: 0.45,
          max_tokens: 4500,
          response_format: { type: 'json_object' },
        }),
        signal,
      });
    } catch {
      throw new CreationError(504, 'AI 爆款拆解超时，请点击「重新拆解」重试。');
    }

    if (!response.ok) {
      throw new CreationError(
        response.status === 429 ? 429 : 502,
        response.status === 429
          ? 'AI 接口频率受限，请稍后重试。'
          : 'AI 爆款拆解请求失败，请检查右上角 API 密钥与额度。',
      );
    }

    let content: string | undefined;
    try {
      const data = (await response.json()) as {
        choices?: { message?: { content?: string }; finish_reason?: string }[];
      };
      content = data.choices?.[0]?.message?.content;
      if (!content || content.length > 60000 || data.choices?.[0]?.finish_reason === 'length') {
        throw new Error('empty_or_truncated');
      }
      const clean = content
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '')
        .trim();
      const playbook = parsePlaybookResult(JSON.parse(clean), samples, keyword);
      return { mode: 'ai', playbook };
    } catch (e) {
      if (attempt === 0 && content && content.length <= 60000 && !signal.aborted) {
        messages.push(
          { role: 'assistant', content },
          {
            role: 'user',
            content: JSON.stringify({
              repair: true,
              error: e instanceof Error ? e.message : 'invalid_json',
              instruction:
                '修复刚才的 JSON：确保 techniques 恰好包含 hook/visual/audio/culture 4项，formulas 恰好包含 3套且每套 shotChecklist 有3条，evidenceIds 只使用输入 samples 中的 id。不要代码围栏。',
            }),
          },
        );
        continue;
      }
      throw new CreationError(502, 'AI 爆款拆解返回格式不完整，请点击「重新拆解」重试。');
    }
  }
  throw new CreationError(502, 'AI 爆款拆解未完成，请重试。');
}
