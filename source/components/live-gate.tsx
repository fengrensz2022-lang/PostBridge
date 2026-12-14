'use client';
import { useState, useEffect, type ReactNode } from 'react';
import { live } from '../lib/mode';
export function LiveGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false),
    [busy, setBusy] = useState(true),
    [error, setError] = useState('');
  useEffect(() => {
    if (!live) return;
    let active = true;
    fetch('/api/session', { cache: 'no-store', signal: AbortSignal.timeout(8000) })
      .then((r) => {
        if (active) setReady(r.ok);
      })
      .catch(() => {
        if (active) setError('连接失败，请刷新重试。');
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    const expired = () => {
      setReady(false);
      setError('体验已过期，请重新输入体验码。');
    };
    window.addEventListener('pb-expired', expired);
    return () => {
      active = false;
      window.removeEventListener('pb-expired', expired);
    };
  }, []);
  if (!live || ready) return children;
  return (
    <main className="pb-access">
      <div className="wordmark">
        PostBridge <span />
      </div>
      <h1>实时体验</h1>
      <p>输入作品集提供的体验码。搜索与创作会请求第三方服务，请勿输入隐私信息。</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const form = e.currentTarget,
            code = new FormData(form).get('code');
          setBusy(true);
          setError('');
          try {
            const r = await fetch('/api/unlock', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ code }),
              signal: AbortSignal.timeout(12000),
            });
            if (!r.ok) {
              setError((await r.json()).error || '暂时无法验证');
              return;
            }
            form.reset();
            setReady(true);
          } catch {
            setError('验证超时，请稍后重试。');
          } finally {
            setBusy(false);
          }
        }}
      >
        <input
          name="code"
          type="password"
          aria-label="体验码"
          autoComplete="off"
          maxLength={128}
          placeholder="输入体验码"
          required
        />
        <button disabled={busy}>{busy ? '验证中…' : '进入体验 →'}</button>
      </form>
      <p role="alert">{error}</p>
    </main>
  );
}
