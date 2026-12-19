'use client';

import './home.css';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { Search, ArrowRight, ArrowUpRight, Loader2, Play } from 'lucide-react';
import { BrandFooter, Header } from '../components/header';
import { RiverArt } from '../components/river-art';
import { LuosifenDemo } from '../components/luosifen-demo';
import { searchHref } from '../lib/search-client';
import { foodExamples } from '../lib/discovery';
import { asset } from '../lib/mode';
import toppings from '../demo-media/preview/01.jpg';
import broth from '../demo-media/preview/04.jpg';
import lift from '../demo-media/preview/07.jpg';
import noodles from '../demo-media/preview/09.jpg';

const FilmPreview = dynamic(() => import('../components/film-preview'), { ssr: false });

const paths = [
  ['discover', '爆款拆解', '看懂热门视频的拍法', '/search'],
  ['write', '跨文化二创', '为海外观众写分镜', '/rewrite'],
  ['sail', '老片出海', '从原片中重剪高光', '/studio?mode=recut'],
  ['cut', '一键剪辑', '把多段素材剪成短片', '/studio?mode=clips'],
] as const;

export default function HomePage() {
  const router = useRouter();
  const [keyword, setKeyword] = useState('');
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const [screening, setScreening] = useState(false);
  function search(q: string) {
    if (pending) return;
    if (!q.trim()) return setError('输入菜名，或选择下方的示例。');
    setError('');
    start(() => router.push(searchHref(q.trim())));
  }
  return (
    <>
      <div className="home-shell">
        <Header>
          <button type="button" className="watch-film" aria-haspopup="dialog" onClick={() => setScreening(true)}>
            <Play size={13} fill="currentColor" aria-hidden />观看样片
          </button>
        </Header>
        <main>
          <div className="pb-hero">
            <section className="pb-hero-copy">
              <p className="pb-kicker">中国美食 · 短视频出海</p>
              <h1>把家乡的味道，<br />讲给<em>世界<svg viewBox="0 0 196 16" aria-hidden="true">
                <path d="M1 11C47 1 138-1 194 9L173 8 183 12C114 3 65 9 16 15L25 11Z" />
              </svg></em>听。</h1>
              <p className="hero-description">从 TikTok 热门视频找灵感，用 AI 写分镜、剪短片。</p>
              <form role="search" onSubmit={e => { e.preventDefault(); search(keyword); }}>
                <div className="entry-bar">
                  <Search size={21} strokeWidth={1.7} aria-hidden />
                  <input
                    aria-label="美食关键词" value={keyword} maxLength={120} enterKeyHint="search"
                    placeholder="想拍哪道菜？试试柳州螺蛳粉"
                    onChange={e => { setKeyword(e.target.value); setError(''); }}
                  />
                  <button type="submit" disabled={pending} aria-busy={pending}>
                    {pending ? <><Loader2 className="spin" size={17} />正在打开</> :
                      <>找灵感<ArrowRight size={18} aria-hidden /></>}
                  </button>
                </div>
                {error && <p role="alert" className="form-error">{error}</p>}
              </form>
              <div className="food-chips">
                <span>试试</span>
                {foodExamples.map(q => (
                  <button key={q} type="button" disabled={pending} onClick={() => { setKeyword(q); search(q); }}>
                    {q}
                  </button>
                ))}
              </div>
            </section>
            <RiverArt />
          </div>
          <section className="pb-entries" aria-labelledby="tools-heading">
            <h2 id="tools-heading" className="studio-heading">创作工具<span lang="en">Studio</span></h2>
            <div className="pb-paths">
              {paths.map(([art, name, detail, href], i) => (
                <Link key={art} href={href} className={'path-' + art}>
                  <span className="path-number" aria-hidden>0{i + 1}</span>
                  <ArrowUpRight size={19} strokeWidth={1.7} aria-hidden />
                  <strong>{name}</strong>
                  <span className="path-detail">{detail}</span>
                  <img src={asset('/art/' + art + '.svg')} width="240" height="170" alt="" />
                </Link>
              ))}
            </div>
          </section>
          <section className="home-film" aria-label="螺蛳粉实拍作品">
            <div className="film-caption">
              <p className="pb-kicker">实拍案例 · 预生成样片</p>
              <h2>一碗柳州螺蛳粉</h2>
              <p>10 段素材，14 个镜头，18 秒看完从浇汤到第一口。</p>
              <LuosifenDemo compact />
            </div>
            <button type="button" className="film-strip" aria-label="播放柳州螺蛳粉样片" aria-haspopup="dialog" onClick={() => setScreening(true)}>
              {[toppings, broth, lift, noodles].map(frame => <img src={frame.src} key={frame.src} alt="" loading="lazy" />)}
              <span><Play size={19} fill="currentColor" aria-hidden /></span>
              <time>00:18</time>
            </button>
          </section>
        </main>
      </div>
      <BrandFooter />
      {screening && <FilmPreview onClose={() => setScreening(false)} />}
    </>
  );
}
