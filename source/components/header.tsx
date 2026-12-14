'use client';
import { demo, showcase, live, asset, casePath } from '../lib/mode';
import Link from 'next/link';
import { Bookmark } from 'lucide-react';
import { ApiSettingsButton } from 'pb-access';

type Props = {
  step?: 'home' | 'search' | 'rewrite' | 'studio' | 'publish';
  count?: number;
  onReferences?: () => void;
  searchHref?: string;
  rewriteHref?: string;
  studioHref?: string;
  publishHref?: string;
};
export function Header({
  step = 'home',
  count = 0,
  onReferences,
  searchHref = '/search',
  rewriteHref = '/rewrite',
  studioHref = '/studio',
  publishHref,
}: Props) {
  const items = [
    ['home', '首页', '/'],
    ['search', '爆款拆解', searchHref],
    ['rewrite', '跨文化二创', rewriteHref],
    ['studio', '一键成片', studioHref],
  ];
  if (showcase && !publishHref) publishHref = '/publish';
  if (publishHref) items.push(['publish', showcase ? '成片预览' : '预览与发布', publishHref]);
  return (
    <>
      <header className="site-header">
        <Link className="wordmark" href="/" aria-label="PostBridge 首页">
          PostBridge
          <span />
        </Link>
        <nav aria-label="主导航">
          {items.map(([name, label, href]) => (
            <Link
              key={name}
              aria-current={step === name ? 'page' : undefined}
              href={href}
              onClick={
                step === name
                  ? (e) => {
                      e.preventDefault();
                      window.scrollTo(0, 0);
                    }
                  : undefined
              }
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="header-actions">
          {onReferences && (
            <button className="ref-count" onClick={onReferences}>
              <Bookmark size={15} />
              参考 {count}/3
            </button>
          )}
          {!showcase && <ApiSettingsButton />}
          {demo && (
            <a className="pb-mode" href="#case-note">
              DEMO
            </a>
          )}
          {live && (
            <button
              className="pb-mode"
              onClick={async () => {
                await fetch('/api/logout', { method: 'POST' });
                location.reload();
              }}
            >
              退出体验
            </button>
          )}
        </div>
      </header>
      {showcase && (
        <div id="case-note" className="case-note">
          {demo
            ? '静态演示 · 螺蛳粉  /  2026.12.14 00:52 北京时间摘录 · 播放量为公开索引近似值，非实时。'
            : '实时体验 · 搜索和创作使用在线服务，剪辑与预览展示预生成的实拍案例。'}
        </div>
      )}
    </>
  );
}

export function BrandFooter() {
  return (
    <footer className="brand-footer">
      <span>POSTBRIDGE · CREATOR LAB · OVERSEAS FOOD ENGINE</span>
    </footer>
  );
}
