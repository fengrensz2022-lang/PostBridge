'use client';
import { demo,showcase,live,asset,casePath } from '../lib/mode';
import { useState, useEffect } from 'react';
import { Check, Plus, ExternalLink, UserRound, ImageOff, Eye, Headphones } from 'lucide-react';
import { Button, TikTokMark, Badge } from './ui';
import { languageLabels, type TikTokPost } from '../lib/discovery';
import { formatCompactViews } from '../lib/trend-playbook';

function mediaSrc(url?: string): string {
  if (!url) return '';
  if (url.startsWith('/api/media') || url.startsWith('data:')) return url;
  return `/api/media?url=${encodeURIComponent(url)}`;
}

export default function PostCard({
  post,
  index,
  rank,
  selected,
  full,
  onToggle,
  onTranscribe,
}: {
  post: TikTokPost;
  index: number;
  rank?: number;
  selected: boolean;
  full: boolean;
  onToggle: () => void;
  onTranscribe?: (post: TikTokPost) => void;
}) {
  const [imageFailed, setImageFailed] = useState(false),
    [avatarFailed, setAvatarFailed] = useState(false);
  useEffect(() => {
    setImageFailed(false);
    setAvatarFailed(false);
  }, [post.thumbnail, post.avatar]);
  const rankClass = rank === 1 ? 'rank-1' : rank === 2 ? 'rank-2' : rank === 3 ? 'rank-3' : 'rank-n';
  return (
    <article className={`post-card tone-${index % 6} ${selected ? 'is-selected' : ''}`}>
      <div className="post-cover">
        {demo?<><img src={casePath([2,6,9][index%3]+'.jpg')} alt="螺蛳粉实拍示意"/><span className="own-shot">自摄示意 · 非原封面</span></>:post.thumbnail && !imageFailed ? (
          <img
            src={mediaSrc(post.thumbnail)}
            alt={post.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onLoad={() => console.info('PostBridge image loaded', { id: post.id, kind: 'cover' })}
            onError={() => {
              setImageFailed(true);
              console.info('PostBridge image failed', {
                id: post.id,
                kind: 'cover',
                reason: 'browser_load_failed',
              });
            }}
          />
        ) : (
          <div className="geometric-cover" aria-label="几何占位图，无可用封面">
            <span className="cover-circle" />
            <span className="cover-square" />
            <span className="cover-ring" />
            <span className="cover-word">味</span>
            <span className="cover-note">
              <ImageOff size={13} />
              暂无可用封面
            </span>
          </div>
        )}
        <span className="platform-mark">
          <TikTokMark />
          TikTok
        </span>
        {rank !== undefined && (
          <span className={`rank-ribbon ${rankClass}`}>{rank <= 3 ? `TOP ${rank}` : `#${rank}`}</span>
        )}
        {post.viewCount !== undefined && (
          <span className="cover-views-pill">
            <Eye size={12} />
            {formatCompactViews(post.viewCount)}
          </span>
        )}
        {selected && (
          <span className="selected-cover">
            <Check size={15} />
            已加入参考
          </span>
        )}
      </div>
      <div className="post-content">
        <div className="author-line">
          <span className="author-placeholder">
            {post.avatar && !avatarFailed ? (
              <img
                src={mediaSrc(post.avatar)}
                alt="作者头像"
                loading="lazy"
                referrerPolicy="no-referrer"
                style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }}
                onLoad={() => console.info('PostBridge image loaded', { id: post.id, kind: 'avatar' })}
                onError={() => {
                  setAvatarFailed(true);
                  console.info('PostBridge image failed', {
                    id: post.id,
                    kind: 'avatar',
                    reason: 'browser_load_failed',
                  });
                }}
              />
            ) : (
              <UserRound size={18} />
            )}
          </span>
          <div>
            {post.authorName && <b>{post.authorName}</b>}
            <span>
              {post.username ? '@' + post.username : post.authorName ? 'TikTok 作者' : '作者信息未提供'}
            </span>
          </div>
        </div>
        <h3>
          {demo && <a href={post.metricsSource} target="_blank" rel="noopener noreferrer">数据来源</a>}
          <a href={post.url} target="_blank" rel="noopener noreferrer" title={post.title}>
            {post.title || '标题未提供'}
          </a>
        </h3>
        <p className="post-summary">{post.summary || '搜索引擎未提供摘要，请打开原帖查看。'}</p>
        <div className="post-facts">
          <Badge>{languageLabels[post.language]}</Badge>
          {post.publishedAt && <span>{new Date(post.publishedAt).toLocaleDateString('zh-CN')}</span>}
          {post.viewCount !== undefined && (
            <strong className="views-fact">{demo?'约 '+formatCompactViews(post.viewCount).replace('.0K','K'):post.viewCount.toLocaleString('zh-CN')} 次观看</strong>
          )}
          <span
            title={post.metricsAt ? `采集：${new Date(post.metricsAt).toLocaleString('zh-CN')}` : undefined}
          >
            {post.dailyGrowth !== undefined
              ? `24h +${post.dailyGrowth.toLocaleString('zh-CN')}`
              : demo?'24h · 未收录':'24h · 数据积累中'}
          </span>
          {demo && <a href={post.metricsSource} target="_blank" rel="noopener noreferrer">数据来源</a>}
          <a href={post.url} target="_blank" rel="noopener noreferrer">
            查看原帖
            <ExternalLink size={13} />
          </a>
        </div>
        <div className="post-card-actions">
          <Button
            className="reference-button"
            aria-pressed={selected}
            disabled={!selected && full}
            onClick={onToggle}
          >
            {selected ? <Check size={16} /> : <Plus size={16} />}{' '}
            {selected ? '已加入 · 取消参考' : full ? '参考已满（3/3）' : '加入参考'}
          </Button>
          {onTranscribe && (
            <Button
              variant="outline"
              className="transcribe-button"
              onClick={() => onTranscribe(post)}
              title="使用 yt-dlp + faster-whisper 提取该爆款视频的原声口播与前 3 秒 Hook"
            >
              <Headphones size={15} />
              扒原声口播
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
