'use client';
import Link from 'next/link';
import { Bookmark } from 'lucide-react';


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
  if (publishHref) items.push(['publish', '预览与发布', publishHref]);
  return (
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

      </div>
    </header>
  );
}

export function BrandFooter() {
  return (
    <footer className="brand-footer">
      <span>POSTBRIDGE · CREATOR LAB · OVERSEAS FOOD ENGINE</span>
    </footer>
  );
}
