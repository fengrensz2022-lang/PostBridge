'use client';
import { useEffect, useRef, useState } from 'react';
import { Volume2, Loader2, Film, Check } from 'lucide-react';
import { showcase } from '../lib/mode';
import { Button } from './ui';

export const NATURAL_VOICES = [
  { id: 'kokoro:af_heart', label: '美式自然女声 (Kokoro Heart)' },
  { id: 'kokoro:af_bella', label: '美式轻快女声 (Kokoro Bella)' },
  { id: 'kokoro:am_michael', label: '美式随性男声 (Kokoro Michael)' },
  { id: 'kokoro:bf_emma', label: '英式质感女声 (Kokoro Emma)' },
  { id: 'en-US-EmmaMultilingualNeural', label: '美式自然女声 (Emma · 免安装云端)' },
  { id: 'en-US-AvaMultilingualNeural', label: '美式亲和女声 (Ava · 云端)' },
  { id: 'en-US-BrianMultilingualNeural', label: '美式轻松男声 (Brian · 云端)' },
  { id: 'en-GB-SoniaNeural', label: '英式自然女声 (Sonia · 云端)' },
] as const;

const VOICE_RATES = [
  { id: '-6%', label: '舒缓 (0.94x)' },
  { id: '+0%', label: '自然 (1.0x)' },
  { id: '+8%', label: '轻快 TikTok (1.08x)' },
] as const;

export default function TtsVoicePanel({
  scriptText,
  onTextChange,
  onLoading,
  voice,
  rate,
  onVoiceChange,
  onRateChange,
  onApplyToVideo,
  applying = false,
  canApply = false,
  mixing = false,
}: {
  scriptText: string;
  onTextChange: (text: string) => void;
  onLoading: (loading: boolean) => void;
  voice: string;
  rate: string;
  onVoiceChange: (v: string) => void;
  onRateChange: (r: string) => void;
  onApplyToVideo?: (payload: {
    audioId: string;
    text: string;
    voice: string;
    rate: string;
  }) => Promise<boolean>;
  applying?: boolean;
  canApply?: boolean;
  mixing?: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    id: string;
    audioUrl: string;
    durationSec: number;
    voice: string;
    engine?: string;
  } | null>(null);
  const [appliedId, setAppliedId] = useState('');

  const controller = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      controller.current?.abort();
    },
    [],
  );
  useEffect(() => {
    controller.current?.abort();
    setResult(null);
    setAppliedId('');
    setError('');
  }, [scriptText, voice, rate]);
  async function submit(next: NonNullable<typeof result>, text: string) {
    if (
      onApplyToVideo &&
      canApply &&
      (await onApplyToVideo({ audioId: next.id, text, voice: next.voice, rate }))
    )
      setAppliedId(next.id);
  }

  async function generateVoice(autoApply = false) {
    const text = scriptText.trim();
    if (!text) {
      setError('请先生成时间线或填写英文口播文案。');
      return;
    }
    if (text.length > 2400 || !/[a-z]/i.test(text)) {
      setError('请检查英文口播，长度上限为 2400 个字符。');
      return;
    }
    if (controller.current || applying) return;
    if (autoApply && result) {
      await submit(result, text);
      return;
    }
    const active = new AbortController();
    controller.current = active;
    setLoading(true);
    onLoading(true);
    setError('');
    try {
      const r = showcase
        ? await (await import('../lib/browser-speech')).audition({text,voice,rate},AbortSignal.any([active.signal,AbortSignal.timeout(300000)]))
        : await fetch('/api/tts/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice, rate }),
        signal: AbortSignal.any([active.signal, AbortSignal.timeout(300000)]),
      });
      const data = (await r.json().catch(() => ({}))) as {
        ok?: boolean;
        id?: string;
        audioUrl?: string;
        durationSec?: number;
        voice?: string;
        engine?: string;
        message?: string;
      };
      if (!r.ok || !data.ok || !data.audioUrl || !data.id) {
        throw new Error(data.message || (data as { error?: string }).error || '配音生成失败，请稍后重试。');
      }
      const next = {
        id: data.id,
        audioUrl: data.audioUrl,
        durationSec: data.durationSec || 0,
        voice: data.voice || voice,
        engine: data.engine,
      };
      if (active.signal.aborted) return;
      setResult(next);
      if (autoApply) await submit(next, text);
    } catch (e) {
      if (active.signal.aborted) return;
      setError(
        e instanceof DOMException && e.name === 'TimeoutError'
          ? '配音超时，请检查模型下载或切换音色。'
          : e instanceof Error
            ? e.message
            : '网络异常，请重试。',
      );
    } finally {
      controller.current = null;
      setLoading(false);
      onLoading(false);
    }
  }

  return (
    <section className="tts-voice-panel" aria-label="一键英文自然口播混音">
      <div className="tts-voice-head">
        <div>
          <h4>
            <Volume2 size={16} />
            英文口播
          </h4>
        </div>
        <div className="tts-controls">
          <select
            disabled={loading || applying}
            value={voice}
            onChange={(e) => onVoiceChange(e.target.value)}
            aria-label="选择配音音色"
          >
            {NATURAL_VOICES.filter(v=>!showcase || v.id.startsWith("kokoro:")).map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
          <select
            disabled={loading || applying}
            value={rate}
            onChange={(e) => onRateChange(e.target.value)}
            aria-label="选择语速"
          >
            {VOICE_RATES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
          <Button
            type="button"
            variant="outline"
            disabled={loading || applying || !scriptText.trim()}
            onClick={() => generateVoice(false)}
          >
            {loading ? <Loader2 size={15} className="studio-spin" /> : <Volume2 size={15} />}
            {loading ? '合成中…' : '试听配音'}
          </Button>
          {loading && !applying && (
            <Button type="button" variant="ghost" onClick={() => controller.current?.abort()}>
              取消等待
            </Button>
          )}
          {onApplyToVideo && (
            <Button
              type="button"
              disabled={loading || applying || !scriptText.trim() || !canApply}
              onClick={() => generateVoice(true)}
            >
              {mixing ? <Loader2 size={15} className="studio-spin" /> : <Film size={15} />}
              {mixing ? '正在混入视频…' : '混入视频'}
            </Button>
          )}
        </div>
      </div>

      <label style={{ display: 'grid', gap: 6, fontSize: 13 }}>
        <span style={{ fontWeight: 600 }}>口播稿</span>
        <textarea
          rows={3}
          maxLength={2400}
          disabled={loading || applying}
          value={scriptText}
          onChange={(e) => onTextChange(e.target.value)}
          placeholder="输入英文口播，或通过自动剪辑从字幕生成"
        />
      </label>

      <p className="studio-help">
        {showcase ? '浏览器本地合成。自定义口播首次需加载约 115 MB 的模型与引擎。' : voice.startsWith('kokoro:')
          ? 'Kokoro 在本地合成，失败时会将口播稿发送到 Edge 云端。'
          : '口播稿将发送到 Edge 云端合成。'}
        {!canApply ? '混音前请先准备有效时间线并连接渲染服务。' : ''}
      </p>
      {error && (
        <p className="tts-error" role="alert">
          {error}
        </p>
      )}

      {result && (
        <div className="tts-result">
          <audio controls src={result.audioUrl} style={{ width: '100%', height: 38 }} />
          <div className="tts-result-bar">
            <span>
              时长约 {result.durationSec}s ·{' '}
              {result.engine === 'kokoro-82m'
                ? 'Kokoro-82M 本地拟真引擎'
                : result.engine === 'edge-multilingual-fallback'
                  ? '已切换至 Edge 云端配音'
                  : '云端自然音色'}
            </span>
            {appliedId === result.id && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontWeight: 700,
                  color: '#1d56e8',
                }}
              >
                <Check size={14} />
                已提交混入成片
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
