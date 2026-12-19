'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Loader2 } from 'lucide-react';
import { asset, showcase } from '../lib/mode';
import { studioRequest } from '../lib/studio';

type DemoProps = {
  disabled?: boolean;
  inEditor?: boolean;
  compact?: boolean;
  onPendingChange?: (pending: boolean) => void;
};

export function LuosifenDemo({ disabled = false, inEditor = false, compact = false, onPendingChange }: DemoProps) {
  const starting = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // Back navigation can restore the pending state from the browser cache.
    function restore(event: PageTransitionEvent) {
      if (event.persisted && starting.current) {
        starting.current = false;
        setPending(false);
        onPendingChange?.(false);
      }
    }
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, [onPendingChange]);

  async function start() {
    if (starting.current || disabled) return;
    starting.current = true;
    setPending(true);
    onPendingChange?.(true);
    setError('');
    try {
      const { id } = await studioRequest('/demo/luosifen', { method: 'POST' });
      // Open a fresh workspace, including when switching from the single-video editor.
      window.location.assign(asset('/studio/?creation_id=' + encodeURIComponent(id)));
    } catch (e) {
      starting.current = false;
      setPending(false);
      onPendingChange?.(false);
      setError((e as Error).message);
    }
  }

  return (
    <div className={compact ? 'luosifen-demo sample-action' : 'luosifen-demo'}>
      <button type="button" onClick={start} disabled={disabled || pending} aria-busy={pending}>
        {!compact && <img src={asset('/luosifen-demo.jpg')} width="44" height="44" alt="" />}
        {!compact && <span>
          螺蛳粉 · 10 段实拍
          <small>{showcase ? '18 秒预生成样片 · 可编辑时间线' : '随包英文音轨 · 本机试剪 18 秒短片'}</small>
        </span>}
        <strong>
          {pending ? '正在打开…' : inEditor ? '一键试剪' : compact ? '用这组素材试剪' : '体验试剪'}
          {pending ? <Loader2 className="spin" size={16} /> : <ArrowUpRight size={16} />}
        </strong>
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
