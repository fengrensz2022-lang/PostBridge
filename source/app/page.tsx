'use client';
import { demo,showcase,live,asset,casePath } from '../lib/mode';
import { LuosifenDemo } from '../components/luosifen-demo';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Search, ArrowRight, ArrowUpRight, Loader2, Scissors, Film } from 'lucide-react';
import { BrandFooter, Header } from '../components/header';
import { TikTokMark } from '../components/ui';
import { searchHref } from '../lib/search-client';

import { foodExamples as examples } from '../lib/discovery';
function NoodleArt() {
  return (
    <svg className="noodle" viewBox="0 0 480 400" aria-hidden="true">
      <path fill="var(--blue)" d="M80 0h400v400H80z" />
      <path fill="var(--lime)" d="M0 218h240v182H0z" />
      <circle fill="var(--orange)" cx="113" cy="124" r="110" />
      <path stroke="var(--ink)" strokeWidth="11" d="m151 108 293-87M153 113l312-32" />
      <g fill="none" stroke="var(--paper)" strokeWidth="10">
        {[0, 1, 2, 3, 4].map((i) => (
          <path key={i} transform={`translate(${i * 19},${-i * 2})`} d="M188 111v34q0 20 17 37t17 36v46" />
        ))}
      </g>
      <path d="M84 236h342c0 76-79 131-171 131S84 312 84 236" fill="var(--ink)" />
      <path d="M83 244h344" stroke="var(--paper)" strokeWidth="6" />
      <path d="M192 365h126" stroke="var(--ink)" strokeWidth="15" />
      <circle cx="255" cy="299" r="26" fill="var(--lime)" />
      <path d="M249 287l19 12-19 12z" fill="var(--ink)" />
      <g stroke="var(--lime)" strokeWidth="6">
        <path d="M387 143v50m-25-25h50m-42-17 34 34m0-34-34 34" />
      </g>
    </svg>
  );
}
export default function HomePage() {
  const router = useRouter();
  const [keyword, setKeyword] = useState(demo?'螺蛳粉':'');
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  function search(q: string) {
    if (pending) return;
    if (!q.trim()) return setError('输入菜名，或选择下方的示例。');
    setError('');
    start(() => router.push(searchHref(q.trim())));
  }
  return (
    <>
      <div className="home-shell">
        <Header />
        <main>
          <div className="pb-hero">
            <h1>
              把中国味道
              <br />
              <span>拍给世界看。</span>
            </h1>
            <NoodleArt />
          </div>
          <div className="pb-entries">
            <section>
              <h2>热点搜索</h2>
              <p>{demo?'点击拆解爆款，查看 3 条螺蛳粉视频的历史快照。':'看看 TikTok 上的创作者怎么讲这道菜。'}</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  search(keyword);
                }}
              >
                <div className="entry-bar">
                  <Search size={19} />
                  <input
                    aria-label="美食关键词"
                    value={keyword} readOnly={demo}
                    maxLength={120}
                    placeholder="输入你想拍的菜：如 螺蛳粉、麻辣烫、冰糖葫芦"
                    onChange={(e) => {
                      setKeyword(e.target.value);
                      setError('');
                    }}
                  />
                  <button type="submit" disabled={pending} aria-busy={pending}>
                    {pending ? <Loader2 className="spin" size={19} /> : <TikTokMark />}
                    <span>{pending ? '正在打开' : '拆解爆款'}</span>
                    <ArrowRight size={17} />
                  </button>
                </div>
                {error && (
                  <p role="alert" className="form-error">
                    {error}
                  </p>
                )}
              </form>
              <div className="food-chips">
                {(demo?['螺蛳粉']:examples).map((q) => (
                  <button
                    key={q}
                    disabled={pending}
                    onClick={() => {
                      setKeyword(q);
                      search(q);
                    }}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </section>
            <section>
              <h2>一键成片</h2>
              <p>{showcase?'看 10 段螺蛳粉实拍，如何剪成 18 秒竖屏短片。':'用自己的视频，剪出带英文字幕和口播的竖屏短片。'}</p>
              <div className="pb-paths">
                {showcase ? <><Link href="/studio"><Scissors/><strong>剪辑时间线</strong><span>载入 10 段实拍或上传视频</span><ArrowUpRight/></Link><Link href="/publish"><Film/><strong>预览成片</strong><span>播放与下载 1080P 视频</span><ArrowUpRight/></Link></> : <><Link href="/studio?mode=recut">
                  <Film />
                  <strong>老片出海</strong>
                  <span>上传一条成片，重剪高光</span>
                  <ArrowUpRight />
                </Link>
                <Link href="/studio?mode=clips">
                  <Scissors />
                  <strong>一键剪辑</strong>
                  <span>上传多段素材，自动编排</span>
                  <ArrowUpRight />
                </Link>
              </>} </div>
              {!showcase && <LuosifenDemo />}
            </section>
          </div>
        </main>
      </div>
      <BrandFooter />
    </>
  );
}
