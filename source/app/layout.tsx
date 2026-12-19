import type { Metadata } from 'next';
import './globals.css';
import { asset } from '../lib/mode';
export const metadata: Metadata = {
  icons: { icon: asset('/art/bridge.svg') },
  title: 'PostBridge｜发现中国美食的另一种表达',
  description: '从真实 TikTok 内容中寻找灵感，用更贴近世界的方式讲述中国味道。',
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body style={{ '--paper-texture': `url("${asset('/art/paper.svg')}")` } as React.CSSProperties}>{children}</body>
    </html>
  );
}
