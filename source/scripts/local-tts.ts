import { Worker } from 'node:worker_threads';
import { statSync, mkdirSync, readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type TtsVoiceOption = {
  id: string;
  label: string;
  locale: string;
  gender: 'Female' | 'Male';
  engine?: 'kokoro' | 'edge';
};

export const KOKORO_VOICES: TtsVoiceOption[] = [
  {
    id: 'kokoro:af_heart',
    label: '美式自然女声 (Kokoro Heart · 最像真人)',
    locale: 'en-US',
    gender: 'Female',
    engine: 'kokoro',
  },
  {
    id: 'kokoro:af_bella',
    label: '美式轻快女声 (Kokoro Bella)',
    locale: 'en-US',
    gender: 'Female',
    engine: 'kokoro',
  },
  {
    id: 'kokoro:am_michael',
    label: '美式随性男声 (Kokoro Michael)',
    locale: 'en-US',
    gender: 'Male',
    engine: 'kokoro',
  },
  {
    id: 'kokoro:bf_emma',
    label: '英式质感女声 (Kokoro Emma)',
    locale: 'en-GB',
    gender: 'Female',
    engine: 'kokoro',
  },
];

export const EDGE_TTS_VOICES: TtsVoiceOption[] = [
  ...KOKORO_VOICES,
  {
    id: 'en-US-EmmaMultilingualNeural',
    label: '美式自然女声 (Emma · 免安装云端)',
    locale: 'en-US',
    gender: 'Female',
    engine: 'edge',
  },
  {
    id: 'en-US-AvaMultilingualNeural',
    label: '美式亲和女声 (Ava · 云端)',
    locale: 'en-US',
    gender: 'Female',
    engine: 'edge',
  },
  {
    id: 'en-US-BrianMultilingualNeural',
    label: '美式自然男声 (Brian · 云端)',
    locale: 'en-US',
    gender: 'Male',
    engine: 'edge',
  },
  {
    id: 'en-US-AndrewMultilingualNeural',
    label: '美式故事男声 (Andrew · 云端)',
    locale: 'en-US',
    gender: 'Male',
    engine: 'edge',
  },
  {
    id: 'en-GB-SoniaNeural',
    label: '英式自然女声 (Sonia · 云端)',
    locale: 'en-GB',
    gender: 'Female',
    engine: 'edge',
  },
];

const KOKORO_FALLBACK_MAP: Record<string, string> = {
  'kokoro:af_heart': 'en-US-EmmaMultilingualNeural',
  'kokoro:af_bella': 'en-US-AvaMultilingualNeural',
  'kokoro:am_michael': 'en-US-BrianMultilingualNeural',
  'kokoro:bf_emma': 'en-GB-SoniaNeural',
};

const LEGACY_ALLOWED_VOICES = [
  'en-US-AvaNeural',
  'en-US-AndrewNeural',
  'en-US-JennyNeural',
  'en-US-GuyNeural',
  'en-GB-RyanNeural',
];

const ALLOWED_VOICES = new Set([...EDGE_TTS_VOICES.map((v) => v.id), ...LEGACY_ALLOWED_VOICES]);

/**
 * Spoken English Humanizer (inspired by blader/humanizer + chatterbox-skills/create-script):
 * - Strips stray CJK characters and emojis so English TTS never stumbles
 * - Removes stiff written/AI transitions ("Moreover,", "Furthermore,", etc.)
 * - Converts formal phrasing into natural spoken contractions ("you are" -> "you're")
 * - Turns dashes, semicolons, and bullets into natural breathing pauses
 */
export function humanizeSpokenScript(raw: string): string {
  return String(raw || '')
    .replace(/[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]+/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(
      /\b(?:Moreover|Furthermore|Additionally|In addition|In conclusion|Notably|Consequently),\s*/gi,
      '',
    )
    .replace(/\bdo not\b/gi, (m) => (m[0] === 'D' ? "Don't" : "don't"))
    .replace(/\byou are\b/gi, (m) => (m[0] === 'Y' ? "You're" : "you're"))
    .replace(/\bit is\b/gi, (m) => (m[0] === 'I' ? "It's" : "it's"))
    .replace(/\bthat is\b/gi, (m) => (m[0] === 'T' ? "That's" : "that's"))
    .replace(/\bI am\b/g, "I'm")
    .replace(/\bcannot\b/gi, (m) => (m[0] === 'C' ? "Can't" : "can't"))
    .replace(/\bwill not\b/gi, (m) => (m[0] === 'W' ? "Won't" : "won't"))
    .replace(/\bwould not\b/gi, (m) => (m[0] === 'W' ? "Wouldn't" : "wouldn't"))
    .replace(/\bthey are\b/gi, (m) => (m[0] === 'T' ? "They're" : "they're"))
    .replace(/\bwe are\b/gi, (m) => (m[0] === 'W' ? "We're" : "we're"))
    .replace(/\byou would\b/gi, (m) => (m[0] === 'Y' ? "You'd" : "you'd"))
    .replace(/\byou will\b/gi, (m) => (m[0] === 'Y' ? "You'll" : "you'll"))
    .replace(/\s*[—–]+\s*/g, ', ')
    .replace(/\s*[·•|]+\s*/g, ', ')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/;\s*/g, ', ')
    .replace(/\r?\n+/g, '. ')
    .replace(/\.\s*\./g, '.')
    .replace(/([!?])\./g, '$1')
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export type WordBoundaryLike = {
  offset: number; // 100-nanosecond units
  duration: number; // 100-nanosecond units
  text: string;
};

export type TtsGenerateResult =
  | {
      ok: true;
      id: string;
      audioUrl: string;
      srt: string;
      voice: string;
      engine?: string;
      durationSec: number;
      cueCount: number;
    }
  | { ok: false; message: string };

function formatSrtTimestamp(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const h = Math.floor(clamped / 3600000);
  const m = Math.floor((clamped % 3600000) / 60000);
  const s = Math.floor((clamped % 60000) / 1000);
  const rem = clamped % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(rem).padStart(3, '0')}`;
}

/** Group raw Edge-TTS word boundaries into TikTok-friendly 5-8 word subtitle cues. */
export function groupWordBoundariesToSrt(
  boundaries: WordBoundaryLike[],
  fallbackText = '',
): { srt: string; durationSec: number; cueCount: number } {
  if (!boundaries.length) {
    const clean = fallbackText.trim();
    if (!clean) return { srt: '', durationSec: 0, cueCount: 0 };
    const estMs = Math.max(2500, Math.round((clean.split(/\s+/).length / 2.6) * 1000));
    return {
      srt: `1\n00:00:00,000 --> ${formatSrtTimestamp(estMs)}\n${clean}\n`,
      durationSec: Number((estMs / 1000).toFixed(1)),
      cueCount: 1,
    };
  }

  const cues: Array<{ startMs: number; endMs: number; text: string }> = [];
  let currentWords: string[] = [];
  let cueStartMs = 0;
  let cueEndMs = 0;

  const flush = () => {
    if (!currentWords.length) return;
    cues.push({
      startMs: cueStartMs,
      endMs: Math.max(cueStartMs + 350, cueEndMs),
      text: currentWords
        .join(' ')
        .replace(/\s+([,.;!?])/g, '$1')
        .trim(),
    });
    currentWords = [];
  };

  for (const b of boundaries) {
    const word = String(b.text || '').trim();
    if (!word) continue;
    const startMs = Math.round(b.offset / 10000);
    const endMs = Math.round((b.offset + b.duration) / 10000);
    if (!currentWords.length) cueStartMs = startMs;
    currentWords.push(word);
    cueEndMs = endMs;

    const hitPunct = /[.!?。！？]$/.test(word);
    const hitPause = currentWords.length >= 6 || (currentWords.length >= 4 && /[,;:—]$/.test(word));
    if (hitPunct || hitPause) flush();
  }
  flush();

  const srt = cues
    .map(
      (c, idx) =>
        `${idx + 1}\n${formatSrtTimestamp(c.startMs)} --> ${formatSrtTimestamp(c.endMs)}\n${c.text}\n`,
    )
    .join('\n');
  const durationSec = cues.length ? Number((cues[cues.length - 1].endMs / 1000).toFixed(1)) : 0;
  return { srt, durationSec, cueCount: cues.length };
}

function getProxyUrl(): string {
  return (
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    process.env.TIKTOK_PROXY_URL ||
    ''
  ).trim();
}

function parseSpeedFromRate(rate: string): number {
  const m = /^([+-])(\d{1,2})%$/.exec(rate.trim());
  if (!m) return 1.0;
  const pct = Number(m[2]) / 100;
  return Number((m[1] === '-' ? 1 - pct : 1 + pct).toFixed(2));
}

async function runKokoroOnnxTts(
  baseDir: string,
  text: string,
  kokoroVoiceId: string,
  rate: string,
  mp3Path: string,
  srtPath: string,
): Promise<{ srt: string; durationSec: number; cueCount: number }> {
  const scriptPath = resolve(baseDir, 'scripts', 'kokoro_tts.py');
  if (!existsSync(scriptPath)) throw new Error('kokoro_tts.py not found');

  const voice = kokoroVoiceId.replace(/^kokoro:/, '');
  const speed = parseSpeedFromRate(rate);
  const wavPath = mp3Path.replace(/\.mp3$/i, '.wav');
  const modelDir = join(baseDir, '.local-studio', 'models', 'kokoro');
  const pyCmd = process.env.TIKTOK_PYTHON?.trim() || (process.platform === 'win32' ? 'python' : 'python3');

  const { stdout } = await execFileAsync(
    pyCmd,
    [
      scriptPath,
      '--text',
      text,
      '--voice',
      voice,
      '--speed',
      String(speed),
      '--out',
      wavPath,
      '--model-dir',
      modelDir,
    ],
    {
      timeout: 180_000,
      windowsHide: true,
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
    },
  );

  let parsed: { ok?: boolean; durationSec?: number; error?: string } = {};
  try {
    const lines = stdout.trim().split(/\r?\n/);
    parsed = JSON.parse(lines[lines.length - 1] || '{}');
  } catch {}
  if (!parsed.ok || !existsSync(wavPath)) {
    throw new Error(parsed.error || 'kokoro synthesis failed');
  }

  const ffmpegBin =
    process.env.MAKEMYCLIP_FFMPEG_PATH || (process.platform === 'win32' ? 'ffmpeg' : '/usr/bin/ffmpeg');
  try {
    await execFileAsync(
      ffmpegBin,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        wavPath,
        '-c:a',
        'libmp3lame',
        '-b:a',
        '128k',
        mp3Path,
      ],
      { timeout: 30_000, windowsHide: true },
    );
  } finally {
    try {
      if (existsSync(wavPath)) unlinkSync(wavPath);
    } catch {}
  }

  if (!existsSync(mp3Path) || statSync(mp3Path).size < 100) throw new Error('kokoro mp3 conversion failed');
  const words = text.trim().split(/\s+/);
  const step = ((parsed.durationSec || words.length / 2.6) * 1e7) / words.length;
  const srtObj = groupWordBoundariesToSrt(
    words.map((text, i) => ({ text, offset: i * step, duration: step })),
    text,
  );
  writeFileSync(srtPath, srtObj.srt, 'utf8');
  return {
    srt: srtObj.srt,
    durationSec: parsed.durationSec || srtObj.durationSec,
    cueCount: srtObj.cueCount,
  };
}

async function runPythonEdgeTts(
  text: string,
  voice: string,
  rate: string,
  mp3Path: string,
  srtPath: string,
  proxy: string,
): Promise<{ srt: string; durationSec: number; cueCount: number }> {
  const candidates: Array<{ cmd: string; prefix: string[] }> = [];
  if (process.env.TIKTOK_PYTHON?.trim()) {
    candidates.push({ cmd: process.env.TIKTOK_PYTHON.trim(), prefix: ['-m', 'edge_tts'] });
  }
  candidates.push(
    { cmd: process.platform === 'win32' ? 'python' : 'python3', prefix: ['-m', 'edge_tts'] },
    { cmd: 'edge-tts', prefix: [] },
  );

  const baseArgs = [
    '--voice',
    voice,
    `--rate=${rate}`,
    '--text',
    text,
    '--write-media',
    mp3Path,
    '--write-subtitles',
    srtPath,
  ];
  const argsWithProxy = proxy ? ['--proxy', proxy, ...baseArgs] : baseArgs;

  let lastErr: unknown = null;
  for (const cand of candidates.filter((c, i) => candidates.findIndex((x) => x.cmd === c.cmd) === i)) {
    try {
      for (const file of [mp3Path, srtPath]) if (existsSync(file)) unlinkSync(file);
      await execFileAsync(cand.cmd, [...cand.prefix, ...argsWithProxy], {
        timeout: 18_000,
        windowsHide: true,
        env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
      });
      if (!existsSync(mp3Path) || statSync(mp3Path).size < 100) throw new Error('mp3_not_written');
      const srt = existsSync(srtPath)
        ? readFileSync(srtPath, 'utf8')
        : groupWordBoundariesToSrt([], text).srt;
      const estSec = Math.max(2, Number((text.split(/\s+/).length / 2.6).toFixed(1)));
      return {
        srt,
        durationSec: estSec,
        cueCount: Math.max(1, srt.split(/\r?\n\r?\n+/).filter(Boolean).length),
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('python edge-tts unavailable');
}

async function runNodeEdgeTts(
  text: string,
  voice: string,
  rate: string,
  mp3Path: string,
  srtPath: string,
): Promise<{ srt: string; durationSec: number; cueCount: number }> {
  const worker = new Worker(new URL('./edge-synthesis.mjs', import.meta.url), {
    workerData: { text, voice, rate },
    execArgv: [],
  });
  let result: { audio: ArrayBuffer; subtitle?: WordBoundaryLike[] };
  let timer: NodeJS.Timeout | undefined;
  try {
    result = await new Promise<typeof result>((resolve, reject) => {
      timer = setTimeout(() => reject(Error('Edge-TTS timeout')), 12000);
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => reject(Error('Edge-TTS exited')));
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
  const audioBuf = Buffer.from(result.audio);
  if (audioBuf.length < 100) throw Error('empty_audio');
  writeFileSync(mp3Path, audioBuf);

  const boundaries: WordBoundaryLike[] = Array.isArray(result.subtitle)
    ? result.subtitle.map((s) => ({
        offset: Number(s.offset || 0),
        duration: Number(s.duration || 0),
        text: String(s.text || ''),
      }))
    : [];
  const { srt, durationSec, cueCount } = groupWordBoundariesToSrt(boundaries, text);
  writeFileSync(srtPath, srt, 'utf8');
  return { srt, durationSec, cueCount };
}

export function createLocalTtsService(baseDir = process.cwd()) {
  const ttsDir = join(baseDir, '.local-studio', 'tts');

  async function generate(input: {
    text: string;
    voice?: string;
    rate?: string;
  }): Promise<TtsGenerateResult> {
    const rawText = String(input.text || '').trim();
    if (!rawText || rawText.length > 2400) {
      return { ok: false, message: '请输入 1–2400 字的英文口播文案再生成配音。' };
    }
    const text = humanizeSpokenScript(rawText);
    if (!/[a-z]/i.test(text)) {
      return { ok: false, message: '请提供有效的英文口播文案（不能全为中文或符号）。' };
    }
    const requestedVoice = input.voice && ALLOWED_VOICES.has(input.voice) ? input.voice : 'kokoro:af_heart';
    const rate = input.rate && /^[+-]\d{1,2}%$/.test(input.rate) ? input.rate : '+0%';
    mkdirSync(ttsDir, { recursive: true });
    const id = randomUUID();
    const mp3Path = join(ttsDir, `${id}.mp3`);
    const srtPath = join(ttsDir, `${id}.srt`);
    const proxy = getProxyUrl();

    // 1. Try local Kokoro-82M ONNX first when a Kokoro voice is selected
    let edgeVoice = requestedVoice;
    if (requestedVoice.startsWith('kokoro:')) {
      try {
        const res = await runKokoroOnnxTts(baseDir, text, requestedVoice, rate, mp3Path, srtPath);
        return {
          ok: true,
          id,
          audioUrl: `/api/tts/audio/${id}`,
          srt: res.srt,
          voice: requestedVoice,
          engine: 'kokoro-82m',
          durationSec: res.durationSec,
          cueCount: res.cueCount,
        };
      } catch (err) {
        console.info('[TTS] Kokoro unavailable, trying Edge.');
        edgeVoice = KOKORO_FALLBACK_MAP[requestedVoice] || 'en-US-EmmaMultilingualNeural';
      }
    }

    // 2. Fallback / direct Edge-TTS MultilingualNeural
    const order: Array<'python' | 'node'> = proxy ? ['python', 'node'] : ['node', 'python'];
    const clearAttempt = () => {
      for (const file of [mp3Path, srtPath, mp3Path.replace(/\.mp3$/, '.wav')]) {
        try {
          unlinkSync(file);
        } catch {}
      }
    };

    for (const backend of order) {
      clearAttempt();
      try {
        const res =
          backend === 'python'
            ? await runPythonEdgeTts(text, edgeVoice, rate, mp3Path, srtPath, proxy)
            : await runNodeEdgeTts(text, edgeVoice, rate, mp3Path, srtPath);
        return {
          ok: true,
          id,
          audioUrl: `/api/tts/audio/${id}`,
          srt: res.srt,
          voice: edgeVoice,
          engine: requestedVoice.startsWith('kokoro:') ? 'edge-multilingual-fallback' : 'edge-multilingual',
          durationSec: res.durationSec,
          cueCount: res.cueCount,
        };
      } catch (err) {
        console.warn('[TTS] Edge unavailable', backend);
      }
    }

    clearAttempt();
    return {
      ok: false,
      message: requestedVoice.startsWith('kokoro:')
        ? '配音失败，请检查 Kokoro 模型和 Edge 网络连接，或关闭口播后导出。'
        : 'Edge 配音服务不可用，请检查网络或选择本地 Kokoro。',
    };
  }

  function readAudio(id: string): Buffer | null {
    if (!/^[a-f0-9-]{36}$/i.test(id)) return null;
    const file = join(ttsDir, `${id}.mp3`);
    if (!existsSync(file)) return null;
    return readFileSync(file);
  }

  return { generate, readAudio, voices: EDGE_TTS_VOICES };
}
