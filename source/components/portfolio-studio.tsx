'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Upload, Film, X, ArrowUp, ArrowDown, Play } from 'lucide-react';
import { Header, BrandFooter } from './header';
import { recipe, snapshot } from '../lib/portfolio';
import { casePath } from '../lib/mode';
import type { Creation } from '../lib/studio';
type Clip = { id: string; title: string; src: string; local?: File; error?: boolean };
const names = [
  '配料入碗',
  '红油与浇汤',
  '米粉特写',
  '夹起配菜',
  '拌粉',
  '举起米粉',
  '挑粉开场',
  '试吃与起雾',
  '腐竹吸汤',
  '另一碗米粉',
];
const examples = names.map((title, i) => ({
  title,
  id: 'sample-' + i,
  src: casePath('clips/' + String(i + 1).padStart(2, '0') + '.mp4'),
}));
function ClipLibrary({ pause }: { pause: () => void }) {
  const [clips, setClips] = useState<Clip[]>([]),
    [active, setActive] = useState(''),
    [message, setMessage] = useState(''),
    [drag, setDrag] = useState(false),
    [sequence, setSequence] = useState(false),
    [attempt, setAttempt] = useState(0);
  const selected = clips.find((c) => c.id === active),
    input = useRef<HTMLInputElement>(null),
    urls = useRef(new Set<string>()),
    preview = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const leased = urls.current;
    return () => {
      for (const u of leased) URL.revokeObjectURL(u);
      leased.clear();
    };
  }, []);
  useEffect(() => {
    if (sequence && selected)
      void preview.current?.play().catch(() => {
        setSequence(false);
        setMessage('请点击播放器继续预览。');
      });
  }, [sequence, active, attempt]);
  function show(c: Clip) {
    pause();
    preview.current?.pause();
    setSequence(false);
    setActive(c.id);
  }
  function samples() {
    const locals = clips.filter((c) => c.local);
    if (locals.length > 10) {
      setMessage('请先将本地素材减少到 10 段以内。');
      return;
    }
    setClips([...examples, ...locals]);
    show(examples[0]);
    setMessage('已载入 10 段实拍预览。本地素材保留在下方。');
  }
  function add(files: FileList | null) {
    if (!files?.length) return;
    if (clips.length + files.length > 20) {
      setMessage('最多 20 段，请先移除部分素材。');
      return;
    }
    const next: Clip[] = [];
    let skipped = 0;
    for (const f of Array.from(files)) {
      if (
        !/\.(mp4|mov|webm)$/i.test(f.name) ||
        !f.size ||
        f.size > 200 * 1024 * 1024 ||
        [...clips, ...next].some(
          (c) => c.local?.name === f.name && c.local.size === f.size && c.local.lastModified === f.lastModified,
        )
      ) {
        skipped++;
        continue;
      }
      const src = URL.createObjectURL(f);
      urls.current.add(src);
      next.push({ id: src, src, title: f.name, local: f });
    }
    if (next.length) {
      setClips([...clips, ...next]);
      show(next[0]);
    }
    setMessage(
      '加入 ' +
        next.length +
        ' 段本地视频。' +
        (skipped ? '已跳过 ' + skipped + ' 个重复、空白、超限或格式不支持的文件。' : ''),
    );
  }
  function remove(c: Clip) {
    setSequence(false);
    if (active === c.id) setActive('');
    if (c.local) {
      URL.revokeObjectURL(c.src);
      urls.current.delete(c.src);
    }
    setClips((old) => old.filter((x) => x.id !== c.id));
    setMessage('');
  }
  function move(i: number, d: number) {
    setSequence(false);
    const next = [...clips];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setClips(next);
  }
  function play(i: number) {
    const next = clips.slice(i).find((c) => !c.error);
    if (!next) {
      setSequence(false);
      setMessage('顺序预览结束。');
      return;
    }
    if (next.id === active && preview.current) preview.current.currentTime = 0;
    pause();
    setActive(next.id);
    setSequence(true);
    setAttempt((n) => n + 1);
  }
  return (
    <section className="studio-panel">
      <header>素材库 · {clips.length}/20</header>
      <div className="studio-body">
        <button className="load-sample" onClick={samples}>
          <Film size={18} />
          一键载入示例素材
        </button>
        <p className="studio-help">螺蛳粉 · 10 段自摄视频，静音预览版</p>
        <button
          className={'studio-upload' + (drag ? ' studio-upload-drag' : '')}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            add(e.dataTransfer.files);
          }}
        >
          <span className="studio-upload-title">
            <Upload size={16} />
            拖入视频或点击上传
          </span>
          <span className="studio-upload-hint">MP4、MOV、WebM · 每段 ≤ 200 MB</span>
        </button>
        <input
          ref={input}
          hidden
          multiple
          type="file"
          aria-label="选择本地视频"
          accept=".mp4,.mov,.webm"
          onChange={(e) => {
            add(e.target.files);
            e.target.value = '';
          }}
        />
        <p className="studio-help">本地文件仅在本页预览，刷新后清空。排序不改变已渲染的成片。</p>
        {message && <p role="status">{message}</p>}
        {selected && (
          <>
            <video
              className="source-preview"
              ref={preview}
              controls
              playsInline
              key={selected.id}
              src={selected.src}
              onPlay={pause}
              onEnded={() => {
                if (sequence) play(clips.indexOf(selected) + 1);
              }}
              onError={() => {
                setClips((old) => old.map((c) => (c.id === active ? { ...c, error: true } : c)));
                setSequence(false);
                setMessage('无法播放，请检查文件或改用 H.264 MP4。');
              }}
            />
            <b>{selected.title}</b>
          </>
        )}
        {!!clips.length && (
          <button
            className="ui-button"
            onClick={() => {
              if (sequence) {
                preview.current?.pause();
                setSequence(false);
              } else play(0);
            }}
          >
            {sequence ? '停止顺序预览' : '按当前顺序预览'}
          </button>
        )}
        <div className="case-list">
          {clips.map((clip, i) => (
            <div className="clip-row" key={clip.id}>
              <button aria-pressed={active === clip.id} onClick={() => show(clip)}>
                {i + 1}　{clip.title}
                {clip.error ? ' · 不可播放' : ''}
              </button>
              <button aria-label={'上移 ' + clip.title} disabled={!i} onClick={() => move(i, -1)}>
                <ArrowUp size={15} />
              </button>
              <button
                aria-label={'下移 ' + clip.title}
                disabled={i === clips.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown size={15} />
              </button>
              <button aria-label={'移除 ' + clip.title} onClick={() => remove(clip)}>
                <X size={15} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
const shots = recipe.plan.segments;
const timeline = shots.map((shot, i) => ({
  ...shot,
  clip: Number(recipe.assets.find((a) => a.id === shot.assetId)!.name.split('.')[0]),
  time: Math.round(shots.slice(0, i).reduce((t, s) => t + (s.end - s.start) / s.speed, 0) * 30) / 30,
}));
export default function PortfolioStudio({ publish = false }: { publish?: boolean }) {
  const player = useRef<HTMLVideoElement>(null),
    [index, setIndex] = useState(0),
    [project, setProject] = useState<Creation | null>(null);
  const [title, setTitle] = useState(snapshot.copy.title.target),
    [caption, setCaption] = useState(snapshot.copy.caption.target),
    [tags, setTags] = useState(snapshot.copy.hashtags.join(' ')),
    [notice, setNotice] = useState('');
  const shot = timeline[index],
    suffix = project ? '?creation_id=' + encodeURIComponent(project.id) : '';
  useEffect(() => {
    try {
      const id = new URLSearchParams(location.search).get('creation_id');
      if (!id) return;
      const value = JSON.parse(sessionStorage.getItem('pb-portfolio:' + id) || 'null') as Creation | null;
      if (value?.id !== id) return;
      setProject(value);
      if (value.topic === '螺蛳粉' && value.result) {
        setTitle(value.result.copy.title.target);
        setCaption(value.result.copy.caption.target);
        setTags(value.result.copy.hashtags.join(' '));
      }
    } catch {}
  }, []);
  const [videoSrc, setVideoSrc] = useState(casePath('luosifen.mp4'));
  const fallback = useRef<AbortController | null>(null),
    objectUrl = useRef(''),
    requested = useRef<number | null>(null);
  useEffect(
    () => () => {
      fallback.current?.abort();
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    },
    [],
  );
  async function jump(i: number) {
    const v = player.current;
    if (!v) return;
    const time = timeline[i].time;
    setIndex(i);
    // Hosts ignoring HTTP Range need a seekable Blob for frame navigation.
    if (!fallback.current && v.seekable.length && v.seekable.end(v.seekable.length - 1) >= time) {
      v.currentTime = time;
      return;
    }
    requested.current = time;
    if (fallback.current || objectUrl.current) return;
    const controller = new AbortController();
    fallback.current = controller;
    v.pause();
    setNotice('正在载入可跳转的成片…');
    try {
      const r = await fetch(casePath('luosifen.mp4'), {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
      });
      if (!r.ok) throw Error();
      const file = await r.blob();
      if (controller.signal.aborted) return;
      objectUrl.current = URL.createObjectURL(file);
      setVideoSrc(objectUrl.current);
    } catch {
      if (!controller.signal.aborted) {
        requested.current = null;
        setNotice('视频载入失败，请重新选择镜头。');
      }
    } finally {
      fallback.current = null;
    }
  }
  const preview = (
    <video
      ref={player}
      src={videoSrc}
      controls
      playsInline
      preload="metadata"
      onLoadedMetadata={(e) => {
        if (requested.current !== null && e.currentTarget.src === objectUrl.current) {
          e.currentTarget.currentTime = requested.current;
          requested.current = null;
          setNotice('');
        }
      }}
      onPlay={() => document.querySelector<HTMLVideoElement>('.source-preview')?.pause()}
      poster={casePath('0.jpg')}
      aria-label="螺蛳粉成片"
      onTimeUpdate={(e) => {
        if (requested.current !== null) return;
        const t = e.currentTarget.currentTime;
        setIndex(timeline.reduce((n, s, i) => (s.time <= t + 0.001 ? i : n), 0));
      }}
    />
  );
  return (
    <>
      <div className="pb-studio portfolio">
        <Header
          step={publish ? 'publish' : 'studio'}
          studioHref={'/studio' + suffix}
          publishHref={'/publish' + suffix}
        />
        <main>
          <div className="studio-banner">
            <h1>{publish ? '成片预览' : '一键成片'}</h1>
            <span className="studio-badge">9:16 · 1080P · 18 秒</span>
          </div>
          {publish ? (
            <div className="publish-grid">
              <section className="studio-panel">
                <header>螺蛳粉 · 预生成成片</header>
                <div className="case-video">{preview}</div>
              </section>
              <section className="studio-panel">
                <header>发布文案</header>
                <div className="studio-body">
                  <p>可复制到 TikTok 手动发布。此处不连接账号，不会发布视频。</p>
                  <label>
                    标题
                    <input value={title} onChange={(e) => setTitle(e.target.value)} />
                  </label>
                  <label>
                    描述
                    <textarea rows={5} value={caption} onChange={(e) => setCaption(e.target.value)} />
                  </label>
                  <label>
                    话题
                    <input value={tags} onChange={(e) => setTags(e.target.value)} />
                  </label>
                  <button
                    className="ui-button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText([title, caption, tags].join('\n'));
                        setNotice('已复制发布文案');
                      } catch {
                        setNotice('请在上方手动选择文字复制');
                      }
                    }}
                  >
                    复制发布文案
                  </button>
                  <span role="status">{notice}</span>
                  <a
                    className="studio-output-link"
                    href={casePath('luosifen.mp4')}
                    download="PostBridge-Luosifen.mp4"
                  >
                    下载 MP4
                  </a>
                  <Link href={'/studio' + suffix}>← 返回剪辑时间线</Link>
                </div>
              </section>
            </div>
          ) : (
            <div className="studio-grid">
              <ClipLibrary pause={() => player.current?.pause()} />
              <section className="studio-panel">
                <header>TikTok 精剪 · 预生成成片</header>
                <div className="case-video">{preview}</div>
                <div className="studio-body">
                  {notice && <p role="status">{notice}</p>}
                  <b>
                    镜头 {index + 1} / {shots.length}　{shot.time.toFixed(1)} 秒 · {names[shot.clip - 1]} ·{' '}
                    {shot.speed}×
                  </b>
                  <p>{shot.caption || '保留现场声'}</p>
                  <div className="case-timeline" aria-label="剪辑时间线">
                    {timeline.map((s, i) => (
                      <button
                        key={s.shotId}
                        aria-label={'镜头 ' + (i + 1)}
                        aria-pressed={i === index}
                        onClick={() => jump(i)}
                      >
                        {i + 1}
                      </button>
                    ))}
                  </div>
                  <div className="studio-oneclick-card">
                    <b>
                      <Play size={18} />
                      14 镜实拍方案
                    </b>
                    <Link className="ui-button" href={'/publish' + suffix}>
                      预览与下载 →
                    </Link>
                  </div>
                </div>
              </section>
              <aside className="studio-panel">
                <header>剪辑方案</header>
                <div className="studio-body">
                  <h3>先看辣椒，最后看眼镜。</h3>
                  <p>0–2 秒　挑粉接红油，抛出辣度挑战。</p>
                  <p>2–11 秒　浇汤、夹菜、腐竹吸汤，跟随节拍切镜。</p>
                  <p>11–18 秒　让出现场声，以眼镜起雾收尾。</p>
                  <p className="studio-help">
                    预生成结果 · 9 段入片，1 段备选。重新渲染请在 V45 本地版导入原片与剪辑方案。
                  </p>
                  <a
                    className="studio-output-link"
                    href={casePath('recipe.json')}
                    download="PostBridge-recipe.json"
                  >
                    下载剪辑方案
                  </a>
                  {project?.result && (
                    <details open>
                      <summary>带入的文稿 · {project.topic}</summary>
                      <p>{project.result.filming.theme}</p>
                      <p>{project.result.copy.narration.target}</p>
                      <small>成片为固定案例，不随草稿重新渲染。</small>
                    </details>
                  )}
                </div>
              </aside>
            </div>
          )}
        </main>
      </div>
      <BrandFooter />
    </>
  );
}
