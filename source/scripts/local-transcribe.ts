import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { inspectURL } from '../server/filter';

const execFileAsync = promisify(execFile);
const IS_WIN = process.platform === 'win32';

export type TranscriptSegment = {
  start: number;
  end: number;
  text: string;
};

export type TranscribeOutcome =
  | {
      ok: true;
      videoId: string;
      language: string;
      duration: number;
      segments: TranscriptSegment[];
      fullText: string;
      hook3s: string;
      cached: boolean;
    }
  | {
      ok: false;
      code: 'INVALID_URL' | 'MISSING_DEPS' | 'DOWNLOAD_FAILED' | 'TRANSCRIBE_FAILED';
      message: string;
      missingDeps?: string[];
      installCommand?: string;
    };

export function extractHook3s(segments: TranscriptSegment[]): string {
  const early = segments
    .filter((s) => s.start <= 4.2)
    .map((s) => s.text.trim())
    .filter(Boolean);
  if (early.length) return early.join(' ');
  return segments[0]?.text?.trim() || '';
}

async function resolveCommand(
  candidates: Array<{ cmd: string; prefix: string[] }>,
): Promise<{ cmd: string; prefix: string[] } | null> {
  for (const c of candidates) {
    try {
      await execFileAsync(c.cmd, [...c.prefix, '--version'], { timeout: 5000, windowsHide: true });
      return c;
    } catch {
      // try next
    }
  }
  return null;
}

async function resolvePythonWithWhisper(): Promise<string | null> {
  for (const py of new Set([
    process.env.TIKTOK_PYTHON,
    ...(IS_WIN ? ['python', 'py'] : ['python3', 'python']),
  ])) {
    try {
      if (!py) continue;
      const args =
        py === 'py'
          ? ['-3', '-c', 'import faster_whisper; print("ok")']
          : ['-c', 'import faster_whisper; print("ok")'];
      const { stdout } = await execFileAsync(py, args, { timeout: 8000, windowsHide: true });
      if (stdout.includes('ok')) return py;
    } catch {
      // try next
    }
  }
  return null;
}

export function createLocalTranscribeService(baseDir = process.cwd()) {
  const cacheDir = join(baseDir, '.local-studio', 'transcripts');
  const scriptPath = join(baseDir, 'scripts', 'transcribe_whisper.py');

  return async function transcribeTikTokVideo(rawUrl: string): Promise<TranscribeOutcome> {
    const link = inspectURL(rawUrl);
    if (!link || link.platform !== 'TikTok') {
      return { ok: false, code: 'INVALID_URL', message: '请提供有效的 TikTok 视频链接。' };
    }
    const videoId = link.identity.replace(/[^a-zA-Z0-9_-]/g, '_');
    mkdirSync(cacheDir, { recursive: true });
    const cacheFile = join(cacheDir, `${videoId}.json`);
    if (existsSync(cacheFile)) {
      try {
        const cached = JSON.parse(readFileSync(cacheFile, 'utf8')) as Omit<
          Extract<TranscribeOutcome, { ok: true }>,
          'cached'
        >;
        if (cached.ok && Array.isArray(cached.segments)) {
          return { ...cached, cached: true };
        }
      } catch {
        // ignore corrupt cache
      }
    }

    const ytDlp = await resolveCommand([
      { cmd: 'yt-dlp', prefix: [] },
      { cmd: IS_WIN ? 'python' : 'python3', prefix: ['-m', 'yt_dlp'] },
      ...(IS_WIN ? [{ cmd: 'py', prefix: ['-3', '-m', 'yt_dlp'] }] : []),
    ]);
    const pyWhisper = await resolvePythonWithWhisper();

    const missingDeps: string[] = [];
    if (!ytDlp) missingDeps.push('yt-dlp');
    if (!pyWhisper) missingDeps.push('faster-whisper');

    if (missingDeps.length) {
      return {
        ok: false,
        code: 'MISSING_DEPS',
        missingDeps,
        installCommand: 'pip install yt-dlp faster-whisper',
        message: `本机尚未安装爆款扒词依赖（${missingDeps.join('、')}）。请重新双击「双击启动网页.bat」（会自动安装），或手动运行 pip install yt-dlp faster-whisper 后重试。`,
      };
    }

    const audioPrefix = `${videoId}.audio`;
    const audioBase = join(cacheDir, audioPrefix);
    const proxy = (process.env.HTTPS_PROXY || process.env.HTTP_PROXY || '').trim();
    const ytArgs = [
      ...ytDlp!.prefix,
      '-f',
      'bestaudio[ext=m4a]/bestaudio/best',
      '--no-playlist',
      '--max-filesize',
      '25M',
      '-o',
      `${audioBase}.%(ext)s`,
      '--print',
      'after_move:filepath',
      ...(proxy ? ['--proxy', proxy] : []),
      link.url,
    ];

    let downloadedAudio = '';
    try {
      const { stdout } = await execFileAsync(ytDlp!.cmd, ytArgs, {
        timeout: 60_000,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
      });
      const printed =
        stdout
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
          .pop() || '';
      if (printed && existsSync(printed)) {
        downloadedAudio = printed;
      } else {
        const match = readdirSync(cacheDir).find((name) => name.startsWith(`${audioPrefix}.`));
        if (match) downloadedAudio = join(cacheDir, match);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        code: 'DOWNLOAD_FAILED',
        message: `yt-dlp 提取音频失败（请确认代理正常或原帖公开可访问）：${msg.slice(0, 140)}`,
      };
    }

    if (!downloadedAudio || !existsSync(downloadedAudio)) {
      return {
        ok: false,
        code: 'DOWNLOAD_FAILED',
        message: '未找到下载的音频文件，请确认 yt-dlp 可访问该视频。',
      };
    }

    try {
      const pyArgs =
        pyWhisper === 'py'
          ? ['-3', scriptPath, downloadedAudio, 'base']
          : [scriptPath, downloadedAudio, 'base'];
      const { stdout } = await execFileAsync(pyWhisper!, pyArgs, {
        timeout: 120_000,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
      });
      const jsonStart = stdout.indexOf('{');
      const parsed = JSON.parse(jsonStart >= 0 ? stdout.slice(jsonStart) : stdout) as {
        ok?: boolean;
        language?: string;
        duration?: number;
        segments?: TranscriptSegment[];
        error?: string;
      };
      if (!parsed.ok || !Array.isArray(parsed.segments)) {
        return { ok: false, code: 'TRANSCRIBE_FAILED', message: parsed.error || '语音转文字失败。' };
      }
      const segments = parsed.segments;
      const fullText = segments
        .map((s) => s.text)
        .join(' ')
        .trim();
      const hook3s = extractHook3s(segments);
      const out: Extract<TranscribeOutcome, { ok: true }> = {
        ok: true,
        videoId,
        language: parsed.language || 'unknown',
        duration: parsed.duration || 0,
        segments,
        fullText,
        hook3s,
        cached: false,
      };
      writeFileSync(cacheFile, JSON.stringify(out), 'utf8');
      return out;
    } catch (err: unknown) {
      return {
        ok: false,
        code: 'TRANSCRIBE_FAILED',
        message: `faster-whisper 转写失败：${err instanceof Error ? err.message.slice(0, 140) : String(err)}`,
      };
    } finally {
      try {
        if (downloadedAudio && existsSync(downloadedAudio)) unlinkSync(downloadedAudio);
      } catch {
        // ignore cleanup error
      }
    }
  };
}

export async function transcribeAsset(file: string): Promise<TranscriptSegment[]> {
  const py = await resolvePythonWithWhisper();
  if (!py) return [];
  const args = [
    ...(py === 'py' ? ['-3'] : []),
    join(process.cwd(), 'scripts', 'transcribe_whisper.py'),
    file,
    'base',
  ];
  const { stdout } = await execFileAsync(py, args, {
    timeout: 175000,
    windowsHide: true,
    maxBuffer: 1024 * 1024,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  });
  const result = JSON.parse(stdout);
  if (!result.ok || !Array.isArray(result.segments)) return [];
  return result.segments.slice(0, 400).map((s: TranscriptSegment) => ({
    start: s.start,
    end: s.end,
    text: s.text.slice(0, 180),
  }));
}
