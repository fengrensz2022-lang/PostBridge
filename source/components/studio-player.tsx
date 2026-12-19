'use client';

import { useEffect, useState, type RefObject } from 'react';
import { asset, casePath } from '../lib/mode';
import { sampleBlob } from '../lib/browser-studio';

// Cache only the public, fixed preview across client-side navigation. Never retain
// user uploads or custom renders here. Each mounted player owns its own URL.
let trialPreview: Blob | undefined;

type Props = {
  player: RefObject<HTMLVideoElement | null>;
  src: string;
  bundled?: boolean;
  onReady?: (video: HTMLVideoElement) => void;
  onPosition?: (seconds: number) => void;
};

// Mounted with key={src}. Keep the same object URL across project polls and release it
// when switching between raw shots, the original sample and a new export.
export function StudioPlayer({ player, src, bundled, onReady, onPosition }: Props) {
  const sample = bundled ? casePath('luosifen-preview.mp4') :
    src.startsWith(casePath('clips/')) ? src : '';
  const [buffer, setBuffer] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!sample) return;
    const ctrl = new AbortController();
    let url = '';
    const load = bundled && trialPreview ? Promise.resolve(trialPreview) : sampleBlob(sample, ctrl.signal);
    load.then(blob => {
      if (ctrl.signal.aborted) return;
      if (bundled) trialPreview = blob;
      url = URL.createObjectURL(blob);
      setBuffer(url);
    }).catch(e => {
      if (!ctrl.signal.aborted) setError(e.message);
    });
    return () => {
      ctrl.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [sample, bundled, attempt]);
  if (error) return (
    <div className="studio-no-video" role="alert">
      <span>{error}</span>
      <button onClick={() => { setBuffer(''); setError(''); setAttempt(n => n+1); }}>重新加载</button>
      {bundled && <a href={src} download="螺蛳粉.mp4">下载高清样片</a>}
    </div>
  );
  if (sample && !buffer) return (
    <div className="studio-no-video" role="status">
      {bundled && <img src={asset('/luosifen-demo.jpg')} width="76" height="76" alt="" />}
      {bundled ? '正在载入 18 秒样片…' : '正在载入镜头…'}
    </div>
  );
  return <video ref={player} src={sample ? buffer : src} controls playsInline preload="auto"
    onTimeUpdate={onPosition && (event => onPosition(event.currentTarget.currentTime))}
    onLoadedMetadata={event => onReady?.(event.currentTarget)}
    onError={() => {
      if (bundled) trialPreview = undefined;
      setError('视频无法播放，请检查文件或使用兼容 H.264 的浏览器。');
    }} />;
}
