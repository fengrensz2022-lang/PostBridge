import type { Brief, CreationResult } from './creation';
import type { EditPlan } from './studio';

function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}

function parseShotRange(timing: string, fallbackStart: number): { start: number; end: number } {
  const nums = timing.match(/\d+(?:\.\d+)?/g)?.map(Number) || [];
  if (nums.length >= 2 && nums[1] > nums[0]) return { start: nums[0], end: nums[1] };
  if (nums.length === 1 && nums[0] > 0)
    return { start: fallbackStart, end: fallbackStart + Math.min(nums[0], 15) };
  return { start: fallbackStart, end: fallbackStart + 4 };
}

export function buildSrtFromCreation(result: CreationResult): string {
  const entries: { start: number; end: number; text: string }[] = [];
  let cursor = 0;

  if (result.filming.hook.target.trim()) {
    entries.push({ start: 0, end: 3, text: result.filming.hook.target.trim() });
    cursor = 3;
  }

  for (const shot of result.filming.shots) {
    const range = parseShotRange(shot.timing, cursor);
    const start = Math.max(cursor, range.start);
    const end = Math.max(start + 2, range.end);
    const line = shot.audio.trim() || shot.action.trim();
    if (line) entries.push({ start, end, text: line });
    cursor = end;
  }

  return entries
    .map((e, i) => `${i + 1}\n${formatSrtTime(e.start)} --> ${formatSrtTime(e.end)}\n${e.text}\n`)
    .join('\n');
}

export function buildSrtFromPlan(plan: EditPlan): string {
  let cursor = 0;
  const blocks: string[] = [];
  let idx = 1;
  for (const seg of plan.segments) {
    const dur = Math.max(0.5, seg.end - seg.start);
    const caption = seg.caption.trim();
    if (caption) {
      const text = seg.badge?.trim() ? `[${seg.badge.trim()}]\n${caption}` : caption;
      blocks.push(`${idx++}\n${formatSrtTime(cursor)} --> ${formatSrtTime(cursor + dur)}\n${text}\n`);
    }
    cursor += dur;
  }
  return blocks.join('\n');
}

export function buildCreatorKitText(result: CreationResult, brief: Brief): string {
  const sections: string[] = [
    `=== PostBridge 出海创作素材包（剪映 / CapCut 协同版）===`,
    `主题：${brief.topic || result.filming.theme}`,
    `目标国家/地区：${brief.country || '美国'} | 风格：${brief.style}`,
    ``,
    `【1. 主选黄金 3 秒 Hook】`,
    `EN: ${result.filming.hook.target}`,
    `ZH: ${result.filming.hook.zh}`,
  ];

  if (result.hookAlternatives?.length) {
    sections.push(``, `【2. 备选 Hook（可直接替换测试）】`);
    result.hookAlternatives.forEach((h, i) => {
      sections.push(`方案 ${i + 1}: ${h.target}\n中文：${h.zh}`);
    });
  }

  if (result.culturalGlossary?.length) {
    sections.push(``, `【3. 食材与文化角标（建议贴在画面上方）】`);
    result.culturalGlossary.forEach((g) => {
      sections.push(`- ${g.term} → 角标：[${g.badgeText}]（${g.explanation}）`);
    });
  }

  sections.push(
    ``,
    `【4. 英文口播与发布文案】`,
    `标题：${result.copy.title.target}`,
    `中文：${result.copy.title.zh}`,
    ``,
    `口播：${result.copy.narration.target}`,
    `中文：${result.copy.narration.zh}`,
    ``,
    `Caption：${result.copy.caption.target}`,
    `中文：${result.copy.caption.zh}`,
    ``,
    `Hashtags：${result.copy.hashtags.join(' ')}`,
    ``,
    `【5. 分镜与剪辑节奏】`,
    ...result.filming.shots.map((s, i) => `${i + 1}. [${s.timing}] ${s.action} | 声音：${s.audio}`),
    `节奏建议：${result.filming.pacing}`,
  );

  return sections.join('\n');
}
