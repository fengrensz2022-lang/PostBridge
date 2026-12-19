'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { StudioPlayer } from './studio-player';
import { LuosifenDemo } from './luosifen-demo';
import { casePath } from '../lib/mode';

const chapters = [
  [0, '挑起米粉', '先看红油挂在粉上的一刻'],
  [4, '酸笋与汤底', '从配料切到浇汤的动作'],
  [8, '腐竹吸汤', '靠近一点，看汤汁和质地'],
  [11, '第一口', '把最后几秒留给真实反应'],
] as const;

export default function FilmPreview({ onClose }: { onClose: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [position, setPosition] = useState(0);
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog className="film-preview" ref={modal} aria-labelledby="film-title"
      onClose={e => { if (!e.currentTarget.open) onClose(); }}
      onClick={e => { if (e.target === e.currentTarget) modal.current?.close(); }}>
      <div className="film-layout">
        <button className="film-close" type="button" aria-label="关闭样片" onClick={() => modal.current?.close()}><X size={19}/></button>
        <div className="studio-monitor">
          <StudioPlayer player={video} bundled src={casePath('luosifen.mp4')} onPosition={setPosition}
            onReady={v => { setReady(true); void v.play().catch(() => {}); }} />
        </div>
        <div className="film-index">
          <p className="pb-kicker">预生成样片 · 18 秒</p>
          <h2 id="film-title">柳州螺蛳粉</h2>
          <div className="film-chapters" role="group" aria-label="按段落跳转">
            {chapters.map(([time, title, detail], i) =>
              <button key={time} disabled={!ready}
                aria-current={position >= time && position < (chapters[i + 1]?.[0] ?? Infinity) ? 'true' : undefined}
                onClick={() => {
                  const v = video.current;
                  if (!v) return;
                  v.currentTime = time;
                  void v.play().catch(() => {});
                }}>
                <time>00:{String(time).padStart(2,'0')}</time>
                <span>{title}<small>{detail}</small></span>
              </button>)}
          </div>
          <LuosifenDemo compact />
        </div>
      </div>
    </dialog>
  );
}
