import {LiveGate} from '../components/live-gate';
import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: 'PostBridge｜发现中国美食的另一种表达',
  description: '从真实 TikTok 内容中寻找灵感，用更贴近世界的方式讲述中国味道。',
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body><LiveGate>{children}</LiveGate></body>
    </html>
  );
}
