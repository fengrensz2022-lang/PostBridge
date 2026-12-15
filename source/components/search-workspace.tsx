'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { saveReferenceCovers } from '../lib/reference-cover';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Search,
  SlidersHorizontal,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Info,
  Loader2,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import Link from 'next/link';
import { Header } from './header';
import { Button, Input, TikTokMark } from './ui';
import PostCard from './post-card';
import ViralPlaybook from './viral-playbook';
import TranscriptModal from './transcript-modal';
import {
  discoveryTerms,
  filterPosts,
  toggleReference,
  languageLabels,
  type ContentLanguage,
  type DiscoveryData,
  type TikTokPost,
  type SortOrder,
} from '../lib/discovery';
import { fetchDiscovery, searchHref } from '../lib/search-client';
import { foodExamples } from '../lib/discovery';
import { ensureCreation } from '../lib/studio';
import { referenceStorageKey, selectedSources } from '../lib/creation';
import type { ViralFormula } from '../lib/trend-playbook';

const languages = ['all', 'zh', 'en', 'es'] as const;
const SCRAPE_LIMITS = [100, 200, 300] as const;
const PAGE_SIZE = 12;

function pageWindow(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const items: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) items.push('ellipsis');
  for (let p = start; p <= end; p++) items.push(p);
  if (end < total - 1) items.push('ellipsis');
  items.push(total);
  return items;
}

export default function SearchWorkspace() {
  const params = useSearchParams(),
    router = useRouter();
  const query = params.get('q')?.trim() || '',
    mode = params.get('mode') === 'image' ? 'image' : 'text',
    termParam = params.get('terms');
  const [keyword, setKeyword] = useState(query),
    [terms, setTerms] = useState<string[]>([]),
    [data, setData] = useState<DiscoveryData | null>(null);
  const [scrapeLimit, setScrapeLimit] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem('pb:scrape-limit'));
      return SCRAPE_LIMITS.includes(v as 100 | 200 | 300) ? v : 100;
    } catch {
      return 100;
    }
  });
  const [loading, setLoading] = useState(false),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0),
    [bypassOnce, setBypassOnce] = useState(false);
  const [opening, setOpening] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const version = useRef(0);
  const extraAbort = useRef<AbortController | null>(null);
  const [transcribingPost, setTranscribingPost] = useState<TikTokPost | null>(null);
  const [more, setMore] = useState(false),
    [moreDone, setMoreDone] = useState(false),
    [moreMessage, setMoreMessage] = useState('');
  const [language, setLanguage] = useState<ContentLanguage | 'all'>('all'),
    [sort, setSort] = useState<SortOrder>('relevance'),
    [page, setPage] = useState(1);
  const [selected, setSelected] = useState<TikTokPost[]>([]),
    [loadedTopic, setLoadedTopic] = useState<string | null>(null),
    [storageError, setStorageError] = useState('');
  const referenceRef = useRef<HTMLElement>(null),
    topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem('pb:scrape-limit', String(scrapeLimit));
    } catch {}
  }, [scrapeLimit]);
  useEffect(() => {
    setStorageError('');
    try {
      setSelected(selectedSources(JSON.parse(localStorage.getItem(referenceStorageKey(query)) || '[]')));
    } catch {
      setSelected([]);
      setStorageError('浏览器存储不可用，参考内容仅保留在本次页面中。');
    }
    setLoadedTopic(query);
  }, [query]);
  useEffect(() => {
    if (loadedTopic === query)
      try {
        localStorage.setItem(referenceStorageKey(query), JSON.stringify(selected));
      } catch {
        setStorageError('浏览器未能保存参考内容，离开页面后可能丢失。');
      }
  }, [selected, loadedTopic, query]);
  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();
    setOpening(false);
    setMore(false);
    setFiltersOpen(false);
    setTranscribingPost(null);
    setKeyword(query);
    setData(null);
    setError('');
    setPage(1);
    setLanguage('all');
    setSort('relevance');
    setMoreDone(false);
    setMoreMessage('');
    let supplied: string[] | undefined;
    try {
      if (termParam !== null) {
        const parsed = JSON.parse(termParam);
        if (
          !Array.isArray(parsed) ||
          parsed.length > 8 ||
          parsed.some((t) => typeof t !== 'string' || t.length > 100)
        )
          throw Error();
        supplied = parsed;
      }
    } catch {
      setError('链接中的扩展词无效，请重新搜索。');
      setLoading(false);
      return;
    }
    const nextTerms = query ? supplied || discoveryTerms(query).terms : [];
    setTerms(nextTerms);
    if (!query) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void Promise.resolve()
      .then(() => fetchDiscovery(query, supplied, false, bypassOnce, scrapeLimit, ctrl.signal))
      .then((result) => {
        if (!active) return;
        setData(result);
        setTerms(result.expandedTerms);
        if (result.posts.some((p) => typeof p.viewCount === 'number')) setSort('views');
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : '网络异常，请重试。');
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setBypassOnce(false);
        }
      });
    return () => {
      active = false;
      version.current++;
      ctrl.abort();
      extraAbort.current?.abort();
      extraAbort.current = null;
    };
  }, [query, termParam, retry, scrapeLimit]);

  const posts = data?.posts || [];
  const { visible } = useMemo(() => filterPosts(posts, language, 'all', sort), [data, language, sort]);
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE)),
    currentPage = Math.min(page, pages);
  const current = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const latestAvailable =
    visible.length > 0 && visible.every((p) => p.publishedAt && Number.isFinite(Date.parse(p.publishedAt)));
  const viewsAvailable = visible.some((p) => typeof p.viewCount === 'number');
  const growthAvailable = visible.some((p) => typeof p.dailyGrowth === 'number');
  useEffect(() => {
    if (
      (sort === 'views' && !viewsAvailable) ||
      (sort === 'growth' && !growthAvailable) ||
      (sort === 'latest' && !latestAvailable)
    )
      setSort('relevance');
  }, [sort, viewsAvailable, growthAvailable, latestAvailable]);
  async function openCreation(
    formula?: ViralFormula,
    spokenHook?: { hook: string; transcript: string; post: TikTokPost },
  ) {
    if (opening || !query || loading) return;
    setOpening(true);
    const scope = version.current;
    const qs = new URLSearchParams();
    qs.set('topic', query);
    qs.set('mode', 'fresh');
    qs.set('from', `/search?${params.toString()}`);
    let refsToUse = selected;
    if (spokenHook) {
      qs.set('angle', '爆款原声 Hook 复刻');
      qs.set('useCase', `复刻「${query}」高播视频原声开场 Hook`);
      qs.set(
        'note',
        `参考爆款原声前 3 秒 Hook：${spokenHook.hook}\n完整原声参考：${spokenHook.transcript.slice(0, 500)}`,
      );
      refsToUse = [spokenHook.post, ...refsToUse.filter((r) => r.id !== spokenHook.post.id)].slice(0, 3);
      setSelected(refsToUse);
      try {
        localStorage.setItem(referenceStorageKey(query), JSON.stringify(refsToUse));
      } catch {}
    } else if (formula) {
      qs.set('angle', `${formula.tag} · ${formula.title}`);
      qs.set(
        'useCase',
        `从零开拍「${query}」海外爆款（参考公式：${formula.title}，建议时长 ${formula.duration}）`,
      );
      qs.set(
        'note',
        `优先参考以下爆款公式与 3 步拍摄清单：\n开场 Hook：${formula.hookEn}（${formula.hookZh}）\n${formula.shotChecklist.map((s, i) => `镜头${i + 1}：${s}`).join('\n')}\n互动引导：${formula.ctaHint}`,
      );
      if (!refsToUse.length && posts.length) {
        refsToUse = [...posts].sort((a, b) => (b.viewCount ?? -1) - (a.viewCount ?? -1)).slice(0, 3);
        setSelected(refsToUse);
        try {
          localStorage.setItem(referenceStorageKey(query), JSON.stringify(refsToUse));
        } catch {}
      }
    }
    refsToUse = refsToUse.map(ref => {
      const current=posts.find(post=>post.id===ref.id);
      return current?.thumbnail ? {...ref, thumbnail:current.thumbnail} : ref;
    });
    saveReferenceCovers(refsToUse);
    try { localStorage.setItem(referenceStorageKey(query),JSON.stringify(refsToUse)); } catch {}
    try {
      const c = await ensureCreation(query, {
        references: refsToUse,
        searchResults: posts
          .slice(0, 150)
          .map(({ thumbnail, avatar, ...p }) => ({ ...p, summary: p.summary?.slice(0, 180) })),
      });
      qs.set('creation_id', c.id);
    } catch {
      // Graceful fallback when local D1 storage is not active yet
    }
    if (scope !== version.current) return;
    router.push(`/rewrite?${qs.toString()}`);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!keyword.trim() || loading) return;
    const next = searchHref(
      keyword.trim(),
      mode,
      terms.filter((t) => t.trim()),
    );
    if (next === '/search?' + params.toString()) setRetry((x) => x + 1);
    else router.push(next);
  }
  function selectLanguage(value: typeof language) {
    setLanguage(value);
    setPage(1);
  }
  function changePage(value: number) {
    setPage(value);
    topRef.current?.scrollIntoView({ block: 'start' });
  }

  async function loadMore() {
    if (more || !data || extraAbort.current) return;
    const scope = version.current;
    const controller = new AbortController();
    extraAbort.current = controller;
    setMore(true);
    setMoreMessage('');
    const base = data.expandedTerms[0] || query;
    const extra = [
      `${base} homemade preparation`,
      `${base} authentic restaurant review`,
      `${base} food travel vlog`,
    ].filter((t) => !data.diagnostics.queries.includes(t));
    try {
      if (data.diagnostics.strategy === 'public-posts') {
        const next = await fetchDiscovery(query, data.expandedTerms, false, false, scrapeLimit, controller.signal, data.diagnostics.checkedIds);
        if (scope !== version.current) return;
        const merged = new Map(data.posts.map(p=>[p.id,p]));
        for (const post of next.posts) if (merged.size<scrapeLimit) merged.set(post.id,post);
        setData({...next, posts:[...merged.values()], diagnostics:{...next.diagnostics,valid:merged.size}});
        setMoreMessage('本批新增 '+(merged.size-data.posts.length)+' 条，累计 '+merged.size+' 条。');
        setMoreDone(!next.diagnostics.hasMore || merged.size>=scrapeLimit);
        return;
      }
      if (!extra.length) {
        setMoreDone(true);
        return;
      }
      const result = await fetchDiscovery(query, extra, true, false, scrapeLimit, controller.signal);
      if (scope !== version.current) return;
      const combined = new Map(data.posts.map((p) => [p.id, p]));
      for (const p of result.posts) if (!combined.has(p.id)) combined.set(p.id, p);
      setMoreMessage(`新增 ${combined.size - data.posts.length} 条视频。`);
      setData({
        ...data,
        posts: [...combined.values()],
        warnings: [...new Set([...data.warnings, ...result.warnings])],
        diagnostics: {
          ...data.diagnostics,
          valid: combined.size,
          queries: [...data.diagnostics.queries, ...result.diagnostics.queries],
        },
      });
      setMoreDone(true);
    } catch (e) {
      if (scope === version.current) setMoreMessage(e instanceof Error ? e.message : '补充检索失败');
    } finally {
      if (scope === version.current) {
        setMore(false);
        extraAbort.current = null;
      }
    }
  }

  return (
    <div className="results-page">
      <Header
        step="search"
        rewriteHref={
          query
            ? '/rewrite?' +
              new URLSearchParams({ topic: query, from: '/search?' + params.toString() }).toString()
            : '/rewrite'
        }
        count={selected.length}
        onReferences={
          !query
            ? undefined
            : () => {
                setFiltersOpen(true);
                requestAnimationFrame(() => referenceRef.current?.scrollIntoView({ block: 'center' }));
              }
        }
      />
      <main className="discovery-layout">
        <aside className={`search-sidebar ${filtersOpen ? 'filters-open' : ''}`} aria-label="搜索管理与筛选">
          <section className="sidebar-intro">
            <h1>爆款拆解</h1>
            <span className="intro-circle" aria-hidden="true" />
          </section>
          <form onSubmit={submit} className="sidebar-form">
            <div className="current-search">
              <label htmlFor="current-keyword">搜索菜品</label>
              <div className="current-input">
                <Input
                  id="current-keyword"
                  value={keyword}
                  maxLength={120}
                  readOnly={loading}
                  required
                  placeholder="输入美食关键词"
                  onChange={(e) => {
                    setKeyword(e.target.value);
                    setTerms(e.target.value.trim() ? discoveryTerms(e.target.value).terms : []);
                  }}
                />
                <button type="submit" aria-label="搜索当前关键词" disabled={loading || !keyword.trim()}>
                  <Search size={22} />
                </button>
              </div>
            </div>
            <button
              type="button"
              className="mobile-filters"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen(!filtersOpen)}
            >
              <SlidersHorizontal size={15} />
              {filtersOpen ? '收起' : '展开'}筛选 · {selected.length}/3
            </button>
            <section className="sidebar-section">
              <h2>检索上限</h2>
              <div className="scrape-limit-group" role="group" aria-label="抓取条数选择">
                {SCRAPE_LIMITS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={scrapeLimit === n}
                    className={scrapeLimit === n ? 'active' : ''}
                    disabled={loading}
                    onClick={() => setScrapeLimit(n)}
                  >
                    {n} 条
                  </button>
                ))}
              </div>
              <p className="helper">免登录搜索，数量越多耗时越长。</p>
            </section>
            <section hidden={!keyword.trim()} className="sidebar-section terms-section">
              <h2>
                英文扩展词 <span className="tiny-label">可编辑</span>
              </h2>
              <div className="term-inputs">
                {(terms.length ? terms : ['', '', '']).map((term, i) => (
                  <Input
                    key={i}
                    aria-label={`英文扩展词 ${i + 1}`}
                    value={term}
                    readOnly={loading}
                    maxLength={100}
                    placeholder={i === 0 ? '输入英文搜索词' : '可添加相关英文表达'}
                    onChange={(e) =>
                      setTerms((prev) => {
                        const next = prev.length ? [...prev] : ['', '', ''];
                        next[i] = e.target.value;
                        return next;
                      })
                    }
                  />
                ))}
              </div>
              {terms.length === 0 && (
                <p className="helper">词库暂未匹配这个菜名。可补充英文，或直接检索中文。</p>
              )}
              <Button
                type="submit"
                variant="outline"
                className="search-again"
                disabled={loading || !keyword.trim()}
              >
                {loading ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}重新搜索
              </Button>
            </section>
          </form>
          <div className="sidebar-controls" hidden={!query}>
            {' '}
            <section className="sidebar-section">
              <h2>
                搜索结果 <span>{loading ? '检索中' : `${posts.length} 条`}</span>
              </h2>
            </section>
            <section className="sidebar-section language-section">
              <h2>
                <SlidersHorizontal size={16} />
                语言筛选
              </h2>
              <div className="language-options" role="group" aria-label="语言筛选">
                {languages.map((l) => (
                  <button
                    key={l}
                    className={language === l ? 'active' : ''}
                    aria-pressed={language === l}
                    onClick={() => selectLanguage(l)}
                  >
                    {languageLabels[l]}
                    {language === l && <Check size={13} />}
                  </button>
                ))}
              </div>
              <p className="helper">依据实际标题与摘要判断；不确定的内容保留在「不限」。</p>
            </section>
            <section ref={referenceRef} className="sidebar-section reference-section" tabIndex={-1}>
              {storageError && (
                <p className="helper" role="status">
                  {storageError}
                </p>
              )}
              <Button
                className="search-again"
                disabled={!query || opening || loading}
                onClick={() => openCreation()}
              >
                {opening ? '正在保存…' : '进入跨文化二创'}
              </Button>
            </section>
          </div>
          <div className="sidebar-watermark" aria-hidden="true">
            <span />
            <TikTokMark />
            <b>
              GOOD FOOD.
              <br />
              NEW STORIES.
            </b>
          </div>
        </aside>
        <section className="results-main" aria-label="TikTok 搜索结果">
          <div ref={topRef} className="results-heading">
            <div>
              <h2>
                {query ? (
                  <>
                    {query}
                    <span> · TikTok 热门视频</span>
                  </>
                ) : (
                  '寻找视频灵感'
                )}
              </h2>
              <p>{query ? '选择参考视频，或从拆解方案开始二创。' : '输入菜名，查看公开视频和热门表达。'}</p>
            </div>
            {query && !error && (
              <div className="result-total" aria-live="polite">
                <strong>{loading ? '…' : posts.length}</strong>
                <span>条视频</span>
                <small>上限 {scrapeLimit} 条</small>
              </div>
            )}
          </div>

          {query && data && !loading && posts.length > 0 && (
            <ViralPlaybook
              keyword={query}
              posts={posts}
              opening={opening}
              onSelectFormula={(formula) => void openCreation(formula)}
            />
          )}

          {data && !!posts.length && (
            <div className="results-toolbar">
              <div>
                <b>TikTok 热门视频榜</b>
                <span>
                  {languageLabels[language]}
                  {data ? ` · ${visible.length} 条` : ''}
                  {sort === 'views' && viewsAvailable ? ' · 已按播放量降序' : ''}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {data && !loading && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setBypassOnce(true);
                      setRetry((x) => x + 1);
                    }}
                    style={{ minHeight: 34, padding: '5px 11px', fontSize: 12.5 }}
                  >
                    <RefreshCw size={13} />
                    刷新封面与排行
                  </Button>
                )}
                <label className="sort-control">
                  <span className="sr-only">排序方式</span>
                  <select
                    value={sort}
                    onChange={(e) => {
                      setSort(e.target.value as SortOrder);
                      setPage(1);
                    }}
                  >
                    <option value="views" disabled={!viewsAvailable}>
                      总播放量降序{!viewsAvailable ? ' · 数据积累中' : ''}
                    </option>
                    <option value="relevance">相关度</option>
                    <option value="latest" disabled={!latestAvailable}>
                      最新发布{!latestAvailable ? ' · 无数据' : ''}
                    </option>
                    <option value="growth" disabled={!growthAvailable}>
                      最近24小时新增播放量{!growthAvailable ? ' · 数据积累中' : ''}
                    </option>
                  </select>
                  <ChevronDown size={15} />
                </label>
              </div>
            </div>
          )}
          {data && !!posts.length && (
            <p className="index-note">
              <Info size={14} />
              <span>
                仅统计本次检索到的公开视频。{data.cached ? '当前显示本地缓存。' : ''}
                {sort === 'growth'
                  ? '增量按间隔 24 ± 1 小时的两次采集计算。'
                  : sort === 'views'
                    ? '未获取播放量的视频排在末尾。'
                    : ''}
              </span>
            </p>
          )}
          {loading ? (
            <div className="results-loading" role="status">
              <div className="loading-message">
                <Loader2 size={20} className="spin" />
                <span>正在检索「{query}」的 TikTok 视频…</span>
              </div>
              <div className="card-grid skeleton-grid">
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="skeleton-card">
                    <span />
                    <i />
                    <i />
                    <i />
                  </div>
                ))}
              </div>
            </div>
          ) : error ? (
            <div className="result-empty error-state" role="alert">
              <Search size={34} />
              <h3>这次搜索未能完成</h3>
              <p>{error}</p>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                <Button onClick={() => setRetry((x) => x + 1)}>重试搜索</Button>
              </div>
            </div>
          ) : !query ? (
            <div className="result-empty">
              <Search size={34} />
              <h3>选一道菜，看看大家怎么拍</h3>
              <div className="food-chips">
                {foodExamples.map((food) => (
                  <Link key={food} className="ui-button ui-button-outline" href={searchHref(food)}>
                    {food}
                  </Link>
                ))}
              </div>
              <Link href="/studio?mode=recut" className="text-link">
                已有成片，直接剪辑
              </Link>
            </div>
          ) : (
            data && (
              <>
                {data.warnings.length > 0 && (
                  <details className="search-warnings">
                    <summary>检索说明（{data.warnings.length}）</summary>
                    {data.warnings.map((w, i) => (
                      <p key={i}>{w}</p>
                    ))}
                    {data.pendingResults.map((p) => (
                      <a key={p.url} href={p.url} target="_blank" rel="noopener noreferrer">
                        待验证：{p.title}
                        <ExternalLink size={13} />
                      </a>
                    ))}
                  </details>
                )}
                {current.length ? (
                  <div className="card-grid">
                    {current.map((p, i) => (
                      <PostCard
                        key={p.id}
                        post={p}
                        index={(currentPage - 1) * PAGE_SIZE + i}
                        rank={
                          sort === 'views' && p.viewCount !== undefined
                            ? (currentPage - 1) * PAGE_SIZE + i + 1
                            : undefined
                        }
                        selected={selected.some((s) => s.id === p.id)}
                        full={selected.length >= 3}
                        onToggle={() => setSelected((s) => toggleReference(s, p))}
                        onTranscribe={(post) => setTranscribingPost(post)}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="result-empty">
                    <Search size={36} />
                    <h3>{posts.length ? '没有符合当前筛选的内容' : '暂未检索到相关公开帖子'}</h3>
                    <p>
                      {posts.length
                        ? '将语言切换为「不限」，查看本次检索的所有内容。'
                        : '试试其他英文表达，或更短的菜品关键词。'}
                    </p>
                    {posts.length > 0 && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setLanguage('all');
                          setPage(1);
                        }}
                      >
                        重置筛选
                      </Button>
                    )}
                  </div>
                )}
                <footer className="results-pagination">
                  <p>
                    {visible.length
                      ? `${String((currentPage - 1) * PAGE_SIZE + 1).padStart(2, '0')}—${String(Math.min(currentPage * PAGE_SIZE, visible.length)).padStart(2, '0')} / ${visible.length}`
                      : '0 / 0'}
                    <span>每页 {PAGE_SIZE} 条</span>
                  </p>
                  <nav aria-label="搜索结果分页">
                    <Button
                      variant="ghost"
                      aria-label="上一页"
                      disabled={currentPage <= 1}
                      onClick={() => changePage(currentPage - 1)}
                    >
                      <ChevronLeft size={18} />
                    </Button>
                    {pageWindow(currentPage, pages).map((item, idx) =>
                      item === 'ellipsis' ? (
                        <span key={`e-${idx}`} className="page-ellipsis" aria-hidden="true">
                          …
                        </span>
                      ) : (
                        <Button
                          key={item}
                          variant="ghost"
                          aria-label={`第 ${item} 页`}
                          aria-current={currentPage === item ? 'page' : undefined}
                          className={currentPage === item ? 'current-page' : ''}
                          onClick={() => changePage(item)}
                        >
                          {item}
                        </Button>
                      ),
                    )}
                    <Button
                      variant="ghost"
                      aria-label="下一页"
                      disabled={currentPage >= pages}
                      onClick={() => changePage(currentPage + 1)}
                    >
                      <ChevronRight size={18} />
                    </Button>
                  </nav>
                </footer>
              </>
            )
          )}
          {data && !loading && (
            <div className="results-bottom">
              <Button variant="outline" disabled={more || moreDone} onClick={loadMore}>
                {more ? '补充检索中…' : moreDone ? '本轮补充检索已完成' : data.diagnostics.strategy==='public-posts'?'继续核验更多原帖':'加载更多 · 新关键词检索'}
              </Button>
              <span role="status">{moreMessage || '尝试更多英文表达，自动合并重复视频。'}</span>
            </div>
          )}
          {selected.length > 0 && (
            <div className="selection-bar">
              <span>已选 {selected.length} / 3</span>
              <button onClick={() => setSelected([])}>清空</button>
              <Button disabled={opening} onClick={() => openCreation()}>
                {opening ? '正在保存…' : '进入跨文化二创'}
              </Button>
            </div>
          )}
        </section>
      </main>
      {transcribingPost && (
        <TranscriptModal
          post={transcribingPost}
          keyword={query}
          onClose={() => setTranscribingPost(null)}
          onUseHook={(hook, transcript) => {
            const p = transcribingPost;
            setTranscribingPost(null);
            void openCreation(undefined, { hook, transcript, post: p });
          }}
        />
      )}
    </div>
  );
}
