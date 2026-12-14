import type { Metadata } from 'next';
import RewriteWorkspace from '../../components/rewrite-workspace';
import './rewrite.css';

export const metadata: Metadata = {
  title: '跨文化内容改写 · PostBridge',
  description: '从真实参考内容出发，制定跨文化美食短视频拍摄计划与发布文案。',
};
export default function RewritePage() {
  return <RewriteWorkspace />;
}
