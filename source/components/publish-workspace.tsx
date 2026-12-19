'use client';
import { useEffect, useRef, useState } from 'react';
import { asset } from '../lib/mode';
import { StudioHeader, EmptyVideo } from './studio-workspace';
import { StudioPlayer } from './studio-player';
import { studioRequest, type Creation } from '../lib/studio';
import { Button } from './ui';
export default function PublishWorkspace() {
  const [c, setC] = useState<Creation | null>(null),
    [title, setTitle] = useState(''),
    [description, setDescription] = useState(''),
    [tags, setTags] = useState(''),
    [account, setAccount] = useState<any>(null),
    [configured, setConfigured] = useState(false),
    [privacy, setPrivacy] = useState(''),
    [cover, setCover] = useState(0),
    [confirmed, setConfirmed] = useState(false),
    [comment, setComment] = useState(false),
    [duet, setDuet] = useState(false),
    [stitch, setStitch] = useState(false),
    [aigc, setAigc] = useState(false),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const inFlight = useRef(false);
  const video = useRef<HTMLVideoElement>(null),
    id = useRef('');
  useEffect(() => {
    const ctrl = new AbortController();
    id.current = new URLSearchParams(location.search).get('creation_id') || '';
    if (!id.current)
      try {
        id.current = localStorage.getItem('postbridge-last-studio') || '';
      } catch {}
    if (!/^[a-f0-9-]{36}$/i.test(id.current)) {
      id.current = '';
      setLoading(false);
      return;
    }
    studioRequest('/creations/' + id.current, { signal: ctrl.signal })
      .then((d) => {
        if (ctrl.signal.aborted) return;
        setC(d);
        setTitle(d.publish?.title ?? d.result?.copy.title.target ?? '');
        setDescription(d.publish?.description ?? d.result?.copy.caption.target ?? '');
        setTags(d.publish?.hashtags ?? d.result?.copy.hashtags.join(' ') ?? '');
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setMessage(e.message);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    studioRequest('/status', { signal: ctrl.signal })
      .then((d) => {
        setConfigured(d.tiktok);
        if (d.tiktok)
          studioRequest('/tiktok/account', { signal: ctrl.signal })
            .then(setAccount)
            .catch(() => {});
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setConfigured(false);
      });
    return () => ctrl.abort();
  }, []);
  const job = c?.jobs?.find((j) => j.kind === 'render' && j.status === 'completed');
  async function save() {
    if (c)
      await studioRequest('/creations/' + c.id, {
        method: 'PATCH',
        body: JSON.stringify({ publish: { title, description, hashtags: tags } }),
      });
  }
  async function act(run: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage('');
    try {
      await run();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="pb-studio">
      <StudioHeader id={id.current} topic={c?.topic} step="publish" />
      {message && (
        <div role="status" className="studio-note">
          {message}
        </div>
      )}
      {loading ? (
        <p role="status">正在载入成片…</p>
      ) : (
        <main className="publish-grid">
          <section className="studio-panel">
            <header>成片预览</header>
            <div className="studio-monitor">
              {job?.output ? (
                <StudioPlayer key={job.output} player={video} src={job.output} bundled={job.bundled}
                  onReady={player => { if (cover > 0) player.currentTime = cover; }} />
              ) : (
                <EmptyVideo publish id={c?.id} />
              )}
            </div>
            <div className="studio-body">
              <p>
                {job?.bundled && '预生成样片 · 540p 预览 · 原版下载 '}{job
                  ? `${job.width}×${job.height} · ${job.duration?.toFixed(1)}秒 · ${job.output?.endsWith('#webm')?'WebM':'H.264 MP4'}`
                  : '完成视频制作后，成片会出现在这里。'}
              </p>
              {job && (
                <label>
                  <span>封面时间/秒（取自成片）</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, (job.duration || 1) - 0.1)}
                    step=".1"
                    value={cover}
                    onChange={(e) => {
                      const time = Math.max(
                        0,
                        Math.min(Number(e.target.value) || 0, Math.max(0, (job.duration || 1) - 0.1)),
                      );
                      setCover(time);
                      setConfirmed(false);
                      if (video.current) video.current.currentTime = time;
                    }}
                  />
                </label>
              )}
            </div>
          </section>
          <section className="studio-panel">
            <header>发布设置</header>
            <div className="studio-body">
              <label>
                <span>发布标题</span>
                <input
                  value={title}
                  maxLength={200}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setConfirmed(false);
                  }}
                />
              </label>
              <label>
                <span>发布描述</span>
                <textarea
                  rows={5}
                  maxLength={1800}
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    setConfirmed(false);
                  }}
                />
              </label>
              <label>
                <span>话题标签</span>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={tags}
                  onChange={(e) => {
                    setTags(e.target.value);
                    setConfirmed(false);
                  }}
                />
              </label>
              <div className="studio-actions">
                <Button
                  variant="outline"
                  disabled={busy || !c}
                  onClick={() =>
                    act(async () => {
                      await save();
                      setMessage('发布文案已保存');
                    })
                  }
                >
                  保存文案
                </Button>
                <Button
                  disabled={busy || ![title, description, tags].join('').trim()}
                  variant="outline"
                  onClick={() =>
                    act(async () => {
                      await navigator.clipboard.writeText(
                        [title, description, tags].filter(Boolean).join('\n'),
                      );
                      setMessage('已复制发布文案');
                    })
                  }
                >
                  复制文案
                </Button>
              </div>
              <div className="studio-privacy">
                <h3>TikTok 账号</h3>
                {account ? (
                  <>
                    <p>发布至：{account.creator_nickname || account.creator_username}</p>
                    <label>
                      <span>可见范围（请主动选择）</span>
                      <select
                        value={privacy}
                        onChange={(e) => {
                          setPrivacy(e.target.value);
                          setConfirmed(false);
                        }}
                      >
                        <option value="">请选择</option>
                        {account.privacy_level_options?.map((p: string) => (
                          <option key={p} value={p}>
                            {(
                              {
                                SELF_ONLY: '仅自己',
                                PUBLIC_TO_EVERYONE: '所有人',
                                MUTUAL_FOLLOW_FRIENDS: '互相关注的朋友',
                                FOLLOWER_OF_CREATOR: '粉丝',
                              } as any
                            )[p] || p}
                          </option>
                        ))}
                      </select>
                    </label>
                    {[
                      [comment, setComment, account.comment_disabled, '允许评论'],
                      [duet, setDuet, account.duet_disabled, '允许合拍'],
                      [stitch, setStitch, account.stitch_disabled, '允许拼接'],
                    ].map(([value, setter, disabled, label], i) => (
                      <label key={i}>
                        <input
                          type="checkbox"
                          checked={Boolean(value)}
                          disabled={Boolean(disabled)}
                          onChange={(e) => {
                            (setter as (b: boolean) => void)(e.target.checked);
                            setConfirmed(false);
                          }}
                        />{' '}
                        {label as string}
                      </label>
                    ))}
                    <label>
                      <input
                        type="checkbox"
                        checked={aigc}
                        onChange={(e) => {
                          setAigc(e.target.checked);
                          setConfirmed(false);
                        }}
                      />{' '}
                      视频包含AI生成画面或声音
                    </label>
                    <p className="studio-help">
                      当前支持普通非商业内容；商业合作内容请下载后在TikTok设置披露并发布。
                    </p>
                  </>
                ) : (
                  <>
                    <p>
                      {configured
                        ? '连接TikTok 账号后检查实际发布权限。'
                        : '下载成片并复制文案，即可手动发布。自动发布需配置 TikTok 开发者应用。'}
                    </p>
                    {configured && c && (
                      <a
                        className="studio-output-link"
                        href={'/api/studio/tiktok/connect?creation_id=' + c.id}
                      >
                        授权TikTok 账号
                      </a>
                    )}
                  </>
                )}
              </div>
              {account && job && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />{' '}
                    我已审核画面、字幕和发布设置，拥有素材权利，并同意将该成片发布到上述账号（普通非商业内容）。
                  </label>
                  <p className="studio-help">
                    提交即同意{' '}
                    <a
                      href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en"
                      target="_blank"
                      rel="noreferrer"
                    >
                      TikTok音乐使用确认
                    </a>
                    。最终状态以平台返回为准。
                  </p>
                  <div className="studio-actions">
                    <Button
                      disabled={busy || !job || !account || !privacy || !confirmed}
                      onClick={() =>
                        act(async () => {
                          await save();
                          const d = await studioRequest('/tiktok/publish', {
                            method: 'POST',
                            body: JSON.stringify({
                              creationId: c!.id,
                              jobId: job!.id,
                              title: [title, description, tags].filter(Boolean).join('\n'),
                              privacy,
                              confirmed,
                              coverMs: Math.floor(cover * 1000),
                              disableComment: !comment,
                              disableDuet: !duet,
                              disableStitch: !stitch,
                              isAigc: aigc,
                            }),
                          });
                          setConfirmed(false);
                          setMessage(d.message);
                        })
                      }
                    >
                      {busy ? '处理中…' : '审核并发布'}
                    </Button>
                    {account && job && (
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          act(async () => {
                            const d = await studioRequest('/tiktok/status', {
                              method: 'POST',
                              body: JSON.stringify({ jobId: job.id }),
                            });
                            setMessage(
                              'TikTok状态：' + d.status + (d.fail_reason ? ' · ' + d.fail_reason : ''),
                            );
                          })
                        }
                      >
                        查询发布状态
                      </Button>
                    )}
                  </div>
                </>
              )}
            </div>
          </section>
        </main>
      )}
      <footer className="studio-footer">
        <a href={asset('/studio/?creation_id=' + id.current)}>返回视频制作</a>
        {job?.output && (
          <a className="studio-output-link" href={job.output} download={`${c?.topic || 'postbridge'}.${job.output.endsWith('#webm')?'webm':'mp4'}`}>
            下载 MP4
          </a>
        )}
        <a href="https://www.tiktok.com/tiktokstudio/upload" target="_blank" rel="noreferrer">
          打开 TikTok 手动发布
        </a>
      </footer>
    </div>
  );
}
