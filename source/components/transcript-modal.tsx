'use client';
import { useEffect, useRef, useState } from 'react';
import { showcase } from '../lib/mode';
import { X, Headphones, Loader2, Sparkles, Copy, Check, ArrowRight, Terminal } from 'lucide-react';
import { Button } from './ui';
import { apiSettingsHeaders } from 'pb-settings';
import type { TikTokPost } from '../lib/discovery';

type TranscriptPayload = {
  ok: true;
  videoId: string;
  language: string;
  duration: number;
  segments: Array<{ start: number; end: number; text: string }>;
  fullText: string;
  hook3s: string;
  cached: boolean;
  aiAnalysis?: {
    whyItWorks?: string;
    hookType?: string;
    reusableHooks?: Array<{ en: string; zh: string }>;
  } | null;
};

type TranscriptError = {
  ok: false;
  code?: string;
  message: string;
  missingDeps?: string[];
  installCommand?: string;
};

function fmtSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function TranscriptModal({
  post,
  keyword,
  onClose,
  onUseHook,
}: {
  post: TikTokPost;
  keyword: string;
  onClose: () => void;
  onUseHook: (hookText: string, transcript: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<TranscriptPayload | null>(null);
  const [err, setErr] = useState<TranscriptError | null>(null);
  const [copied, setCopied] = useState(false);

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const ctrl = new AbortController();
    let active = true;
    setLoading(true);
    setData(null);
    setErr(null);
    if(showcase) {
      setLoading(false);
      setErr({ok:false,message:'原帖音频转写需要本地 V45 的 yt-dlp 和 Whisper。网页版可按原帖标题和简介拆解。'});
      return;
    }
    fetch('/api/transcribe-hook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...apiSettingsHeaders() },
      body: JSON.stringify({ url: post.url, title: post.title, keyword }),
      signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(150000)]),
    })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({ ok: false, message: '接口返回格式异常' }))) as
          TranscriptPayload | TranscriptError;
        if (!active) return;
        if (r.ok && body.ok) setData(body);
        else setErr(body.ok ? { ok: false, message: '提取失败' } : body);
      })
      .catch((e) => {
        if (active) setErr({ ok: false, message: e instanceof Error ? e.message : '网络请求超时' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      ctrl.abort();
      clearTimeout(timer.current);
    };
  }, [post.url, post.title, keyword]);

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div
      className="pb-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="爆款原声口播拆解"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="pb-transcript-modal">
        <header className="pb-transcript-head">
          <div>
            <h3>
              <Headphones size={18} />
              扒爆款原声口播与前 3 秒 Hook
            </h3>
          </div>
          <button type="button" className="pb-modal-close" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </header>

        <div className="pb-transcript-meta">
          <b>{post.title}</b>
          <span>
            {post.username ? `@${post.username}` : 'TikTok'}{' '}
            {post.viewCount ? `· ${post.viewCount.toLocaleString('zh-CN')} 次观看` : ''}
          </span>
        </div>

        {loading && (
          <div className="pb-transcript-loading">
            <Loader2 size={22} className="spin" />
            <div>
              <strong>正在提取视频音轨并本地转写原声口播…</strong>
              <p>首次运行 faster-whisper 会自动下载轻量语音模型（约 140MB），后续单条仅需 5–15 秒。</p>
            </div>
          </div>
        )}

        {!loading && err && (
          <div className="pb-transcript-error">
            <strong>暂时无法提取这条视频的原声</strong>
            <p>{err.message}</p>
            {err.installCommand && (
              <div className="pb-install-box">
                <div>
                  <Terminal size={14} />
                  <code>{err.installCommand}</code>
                </div>
                <Button
                  variant="outline"
                  onClick={() => copyText(err.installCommand!)}
                  style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                  {copied ? '已复制' : '复制安装命令'}
                </Button>
              </div>
            )}
          </div>
        )}

        {!loading && data && (
          <div className="pb-transcript-body">
            <section className="pb-hook3s-box">
              <div className="pb-hook3s-label">
                <span>🔥 0–3 秒原声 Hook（真实口播）</span>
                <small>
                  {data.language.toUpperCase()} · {data.duration}s {data.cached ? '· 本地缓存' : ''}
                </small>
              </div>
              <blockquote>{data.hook3s || '（前 3 秒为纯画面 / ASMR 音效，无口播台词）'}</blockquote>
            </section>

            {data.aiAnalysis && (
              <section className="pb-hook-ai-box">
                <div className="pb-hook3s-label">
                  <span>
                    <Sparkles size={13} /> AI 拆解：为什么这句开场能留人
                  </span>
                  {data.aiAnalysis.hookType && <small>{data.aiAnalysis.hookType}</small>}
                </div>
                <p>{data.aiAnalysis.whyItWorks}</p>
                {Array.isArray(data.aiAnalysis.reusableHooks) && data.aiAnalysis.reusableHooks.length > 0 && (
                  <div className="pb-reusable-hooks">
                    {data.aiAnalysis.reusableHooks.map((h, i) => (
                      <div key={i} className="pb-reusable-hook-item">
                        <div>
                          <b>{h.en}</b>
                          <span>{h.zh}</span>
                        </div>
                        <Button
                          variant="outline"
                          onClick={() => onUseHook(h.en, data.fullText)}
                          style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
                        >
                          套用进分镜
                          <ArrowRight size={13} />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            <section className="pb-segments-box">
              <div className="pb-hook3s-label">
                <span>完整带时间戳逐字稿（{data.segments.length} 句）</span>
                <button type="button" className="pb-copy-mini" onClick={() => copyText(data.fullText)}>
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  {copied ? '已复制全文' : '复制全文'}
                </button>
              </div>
              <ul className="pb-segments-list">
                {data.segments.map((seg, idx) => (
                  <li key={idx} className={seg.start <= 4.2 ? 'is-hook' : ''}>
                    <time>{fmtSec(seg.start)}</time>
                    <span>{seg.text}</span>
                  </li>
                ))}
              </ul>
            </section>

            <footer className="pb-transcript-foot">
              <Button onClick={() => onUseHook(data.hook3s || data.fullText.slice(0, 140), data.fullText)}>
                用这条原声 Hook 生成我的分镜 <ArrowRight size={15} />
              </Button>
            </footer>
          </div>
        )}
      </div>
    </div>
  );
}
