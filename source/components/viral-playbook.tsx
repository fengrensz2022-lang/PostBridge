'use client';
import { demo,showcase,live,asset,casePath } from '../lib/mode';
import {cachedAnalysis} from '../lib/portfolio';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Clapperboard,
  Copy,
  Loader2,
  RefreshCw,
  Sparkles,
  Volume2,
  Eye,
  Globe2,
  Zap,
} from 'lucide-react';
import type { TikTokPost } from '../lib/discovery';
import {
  formatCompactViews,
  selectTopSamples,
  type PlaybookDimension,
  type ViralFormula,
  type ViralPlaybook as ViralPlaybookData,
} from '../lib/trend-playbook';
import { API_SETTINGS_EVENT, apiSettingsHeaders } from 'pb-settings';

const DIMENSION_META: Record<PlaybookDimension, { accent: string; badgeBg: string; icon: typeof Zap }> = {
  hook: { accent: '#e94b27', badgeBg: '#fff1ed', icon: Zap },
  visual: { accent: '#1d56e8', badgeBg: '#edf3ff', icon: Eye },
  audio: { accent: '#161614', badgeBg: '#f3f2ea', icon: Volume2 },
  culture: { accent: '#7a8a00', badgeBg: '#f6fad4', icon: Globe2 },
};

type Props = {
  keyword: string;
  posts: TikTokPost[];
  opening: boolean;
  onSelectFormula: (formula: ViralFormula) => void;
};

export default function ViralPlaybook({ keyword, posts, opening, onSelectFormula }: Props) {
  const samples = useMemo(() => selectTopSamples(posts, 10), [posts]);
  const sampleMap = useMemo(() => new Map(samples.map((s) => [s.id, s])), [samples]);
  const cacheKey = useMemo(
    () => 'pb-playbook-v43:' + JSON.stringify([keyword, samples]),
    [keyword, samples],
  );

  const [playbook, setPlaybook] = useState<ViralPlaybookData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [needsKey, setNeedsKey] = useState(false);
  const [activeTab, setActiveTab] = useState<'patterns' | 'formulas'>('patterns');
  const [activeFormulaId, setActiveFormulaId] = useState<string>('formula-1');
  const [copiedId, setCopiedId] = useState<string>('');
  const [copyError, setCopyError] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const topViews = useMemo(() => {
    const nums = samples.map((s) => s.viewCount).filter((v): v is number => typeof v === 'number');
    return nums.length ? Math.max(...nums) : undefined;
  }, [samples]);

  const avgViews = useMemo(() => {
    const nums = samples.map((s) => s.viewCount).filter((v): v is number => typeof v === 'number');
    return nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : undefined;
  }, [samples]);

  async function runAnalysis(force = false) {
    if (!samples.length || !keyword) return;
    if(demo){const saved=cachedAnalysis();setPlaybook(saved);setActiveFormulaId(saved.formulas[0].id);setError('');return;}
    if (!force) {
      try {
        const cached = sessionStorage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached) as ViralPlaybookData;
          if (parsed && Array.isArray(parsed.techniques) && Array.isArray(parsed.formulas)) {
            setPlaybook(parsed);
            setActiveFormulaId(parsed.formulas[0]?.id || 'formula-1');
            setError('');
            setNeedsKey(false);
            return;
          }
        }
      } catch {}
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError('');
    setNeedsKey(false);

    try {
      const res = await fetch('/api/analyze-trends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...apiSettingsHeaders() },
        body: JSON.stringify({ keyword, samples }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(115000)]),
      });
      if(live && res.status===401)window.dispatchEvent(new Event('pb-expired'));
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok) {
        if (res.status === 503) setNeedsKey(!live);
        throw new Error(data.error || 'AI 爆款拆解暂未完成，请稍后重试。');
      }
      if (data.mode === 'ai' && data.playbook) {
        setPlaybook(data.playbook as ViralPlaybookData);
        setActiveFormulaId(data.playbook.formulas?.[0]?.id || 'formula-1');
        try {
          sessionStorage.setItem(cacheKey, JSON.stringify(data.playbook));
        } catch {}
      } else {
        throw new Error('AI 爆款拆解返回格式异常，请重试。');
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(
        e instanceof DOMException && e.name === 'TimeoutError'
          ? '拆解超时，仍可选择视频进入二创。'
          : e instanceof Error
            ? e.message
            : '网络异常，请重试。',
      );
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  }

  useEffect(() => {
    setLoading(false);
    setPlaybook(null);
    setError('');
    setNeedsKey(false);
    if (!samples.length || !keyword) return;
    const timer = setTimeout(() => void runAnalysis(false), 0);
    return () => {
      clearTimeout(timer);
      clearTimeout(copyTimer.current);
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [cacheKey]);

  useEffect(() => {
    const onApiChanged = () => {
      if (needsKey && samples.length && keyword) {
        void runAnalysis(true);
      }
    };
    window.addEventListener(API_SETTINGS_EVENT, onApiChanged);
    return () => window.removeEventListener(API_SETTINGS_EVENT, onApiChanged);
  }, [needsKey, cacheKey]);

  async function copyHook(text: string, id: string) {
    try {
      setCopyError(false);
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopiedId(''), 1800);
    } catch {
      setCopiedId('');
      setCopyError(true);
    }
  }

  if (!samples.length) return null;

  return (
    <section className="vp-shell" aria-label="TikTok 热门视频 AI 爆款手法拆解">
      <div className="vp-masthead">
        <div className="vp-masthead-left">
          <h3>热门视频拆解</h3>
          <p className="vp-verdict">
            {playbook
              ? playbook.verdict
              : loading
                ? `正在分析 ${samples.length} 条视频的标题、摘要和播放数据…`
                : '根据标题、摘要与可用播放数据，提炼开场和分镜思路。'}
          </p>
        </div>

        <div className="vp-masthead-right">
          <div className="vp-kpi-row">
            <div className="vp-kpi">
              <strong>Top {samples.length}</strong>
              <span>拆解样本</span>
            </div>
            <div className="vp-kpi vp-kpi-accent">
              <strong>{formatCompactViews(topViews)}</strong>
              <span>榜首播放</span>
            </div>
            <div className="vp-kpi">
              <strong>{formatCompactViews(avgViews)}</strong>
              <span>样本均播</span>
            </div>
          </div>

          <button
            type="button"
            className="vp-run-btn" hidden={demo}
            disabled={loading}
            onClick={() => void runAnalysis(true)}
          >
            {loading ? (
              <>
                <Loader2 size={15} className="spin" /> 正在拆解 Top {samples.length}…
              </>
            ) : playbook ? (
              <>
                <RefreshCw size={14} /> 重新拆解
              </>
            ) : (
              <>
                <Sparkles size={15} /> 开始拆解
              </>
            )}
          </button>
        </div>
      </div>

      {loading && !playbook && (
        <div className="vp-loading-grid" aria-busy="true">
          <div className="vp-skel-card" />
          <div className="vp-skel-card" />
          <div className="vp-skel-card" />
          <div className="vp-skel-card" />
        </div>
      )}

      {copyError && (
        <p className="vp-alert" role="status">
          复制失败，请选中文案后手动复制。
        </p>
      )}
      {error && !loading && (
        <div className={`vp-alert ${needsKey ? 'is-key' : ''}`} role="alert">
          <AlertCircle size={18} />
          <div>
            <strong>{needsKey ? '配置文本模型后可拆解' : '爆款拆解暂未完成'}</strong>
            <p>{needsKey ? '模型暂不可用，可直接选择参考进入二创。' : error}</p>
          </div>
          {!needsKey && (
            <button type="button" className="vp-retry-btn" onClick={() => void runAnalysis(true)}>
              重试拆解
            </button>
          )}
        </div>
      )}

      {playbook && (
        <div className="vp-body">
          <div className="vp-tabs" role="tablist" aria-label="拆解视图切换">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'patterns'}
              className={activeTab === 'patterns' ? 'active' : ''}
              onClick={() => setActiveTab('patterns')}
            >
              <Sparkles size={15} />
              <span>爆款手法拆解</span>
              <em>{demo?'文案与启发':'4 维共性'}</em>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'formulas'}
              className={activeTab === 'formulas' ? 'active' : ''}
              onClick={() => setActiveTab('formulas')}
            >
              <Clapperboard size={15} />
              <span>拍摄方案</span>
              <em>{playbook.formulas.length} 套</em>
            </button>
          </div>

          {activeTab === 'patterns' ? (
            <div className="vp-patterns-grid" role="tabpanel">
              {playbook.techniques.map((tech) => {
                const meta = DIMENSION_META[tech.dimension];
                const Icon = meta.icon;
                return (
                  <article key={tech.dimension} className="vp-pattern-card">
                    <div className="vp-pattern-top">
                      <span
                        className="vp-dim-tag"
                        style={{ backgroundColor: meta.badgeBg, color: meta.accent }}
                      >
                        <Icon size={13} /> {tech.label}
                      </span>
                      <span className="vp-hit-pill">{tech.hitCount}</span>
                    </div>

                    <h4>{tech.headline}</h4>

                    <div className="vp-meter-row" aria-label={`命中率 ${tech.hitRate}%`}>
                      <div className="vp-meter-track">
                        <div
                          className="vp-meter-fill"
                          style={{ width: `${tech.hitRate}%`, backgroundColor: meta.accent }}
                        />
                      </div>
                      <b style={{ color: meta.accent }}>{tech.hitRate}%</b>
                    </div>

                    <p className="vp-pattern-insight">{tech.insight}</p>

                    {tech.evidenceIds.length > 0 && (
                      <div className="vp-evidence-row">
                        <span>来源印证：</span>
                        {tech.evidenceIds.map((id) => {
                          const s = sampleMap.get(id);
                          if (!s) return null;
                          return (
                            <a
                              key={id}
                              href={s.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="vp-evidence-chip"
                              title={s.title}
                            >
                              <b>TOP {s.rank}</b>
                              <span>{s.author}</span>
                              {s.viewCount !== undefined && <i>{formatCompactViews(s.viewCount)}</i>}
                              <ArrowUpRight size={12} />
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}

              <div className="vp-patterns-cta-bar">
                <div></div>
                <button
                  type="button"
                  className="vp-switch-formula-btn"
                  onClick={() => setActiveTab('formulas')}
                >
                  查看拍摄方案 →
                </button>
              </div>
            </div>
          ) : (
            <div className="vp-formulas-grid" role="tabpanel">
              {playbook.formulas.map((formula, idx) => {
                const isSelected = activeFormulaId === formula.id;
                return (
                  <article
                    key={formula.id}
                    className={`vp-formula-card ${isSelected ? 'is-active' : ''}`}
                    onClick={() => setActiveFormulaId(formula.id)}
                  >
                    <div className="vp-formula-head">
                      <span className="vp-formula-tag">
                        0{idx + 1} · {formula.tag}
                      </span>
                      <span className="vp-duration-pill">{formula.duration}</span>
                    </div>

                    <h4>{formula.title}</h4>
                    <p className="vp-formula-why">{formula.whyItWorks}</p>

                    <div className="vp-hook-box">
                      <div className="vp-hook-label">
                        <span>开场 3 秒</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void copyHook(formula.hookEn, formula.id);
                          }}
                          title="复制英文开场"
                        >
                          {copiedId === formula.id ? <Check size={12} /> : <Copy size={12} />}
                          {copiedId === formula.id ? '已复制' : '复制'}
                        </button>
                      </div>
                      <blockquote>“{formula.hookEn}”</blockquote>
                      <p className="vp-hook-zh">{formula.hookZh}</p>
                    </div>

                    <ol className="vp-shot-list">
                      {formula.shotChecklist.map((step, sIdx) => (
                        <li key={sIdx}>
                          <b>0{sIdx + 1}</b>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>

                    <p className="vp-cta-hint">
                      <span>互动钩子：</span>
                      {formula.ctaHint}
                    </p>

                    <button
                      type="button"
                      disabled={opening}
                      className="vp-apply-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectFormula(formula);
                      }}
                    >
                      <Clapperboard size={15} />
                      <span>带入跨文化二创</span>
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
