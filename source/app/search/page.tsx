import { Suspense } from 'react';
import SearchWorkspace from '../../components/search-workspace';
export default function SearchPage() {
  return (
    <Suspense fallback={<main className="route-loading">正在打开搜索工作台…</main>}>
      <SearchWorkspace />
    </Suspense>
  );
}
