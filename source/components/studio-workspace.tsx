'use client';
import {asset,showcase} from '../lib/mode';
import {creationModes,type CreationMode} from '../lib/creation';
import { LuosifenDemo } from './luosifen-demo';
import { StudioPlayer } from './studio-player';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import Link from 'next/link';
import { Loader2, Trash2, Upload, Zap, Film } from 'lucide-react';
import { Button } from './ui';
import {
  studioRequest,
  StudioError,
  editPlanSchema,
  segmentSchema,
  stripCjk,
  type Creation,
  type EditPlan,
  type Asset,
} from '../lib/studio';
import TtsVoicePanel, { NATURAL_VOICES } from './tts-voice-panel';
import { importRecipe, exportRecipe } from '../lib/recipe';
import { API_SETTINGS_EVENT } from 'pb-settings';
import { BrandFooter, Header } from './header';

export function StudioHeader({
  id,
  topic,
  step,
}: {
  id: string;
  topic?: string;
  step: 'studio' | 'publish';
}) {
  const rewriteHref = id
    ? `/rewrite?creation_id=${id}&from=${encodeURIComponent('/search?q=' + encodeURIComponent(topic || ''))}`
    : '/rewrite';
  const studioHref = id ? `/studio?creation_id=${id}` : '/studio';
  const publishHref = id ? `/publish?creation_id=${id}` : '/publish';
  return (
    <>
      <Header
        step={step}
        searchHref={topic ? '/search?q=' + encodeURIComponent(topic) : '/search'}
        rewriteHref={rewriteHref}
        studioHref={studioHref}
        publishHref={publishHref}
      />
      <div className="studio-banner">
        <h1>{step === 'studio' ? '一键成片' : '预览与发布'}</h1>
        {topic && <p>{topic}</p>}
        <span className="studio-badge">9:16 · 1080P</span>
      </div>
    </>
  );
}
export function EmptyVideo({ publish = false, id }: { publish?: boolean; id?: string }) {
  return (
    <div className="studio-no-video">
      <Film size={32} />
      <p>{publish ? '暂无成片' : '选择素材预览画面'}</p>
      {publish ? (
        <Link href={id ? '/studio?creation_id=' + id : '/studio'}>返回剪辑</Link>
      ) : (
        <small>成片将在这里播放</small>
      )}
    </div>
  );
}

const blankPlan = (): EditPlan => ({ segments: [], width: 1080, height: 1920, fps: 30 });
const ALLOWED_EXT = /\.(mp4|mov|webm)$/i;
const ALLOWED_MIME = new Set(['video/mp4', 'video/quicktime', 'video/webm']);

function guessMime(file: File): string {
  if (ALLOWED_MIME.has(file.type)) return file.type;
  const n = file.name.toLowerCase();
  if (n.endsWith('.mov')) return 'video/quicktime';
  if (n.endsWith('.webm')) return 'video/webm';
  return 'video/mp4';
}

function isSupportedVideo(file: File): boolean {
  return ALLOWED_MIME.has(file.type) || ALLOWED_EXT.test(file.name);
}

export default function StudioWorkspace() {
  const [c, setC] = useState<Creation | null>(null),
    [status, setStatus] = useState<{ renderer: boolean; vision: boolean; ai: boolean } | null>(null),
    [plan, setPlan] = useState<EditPlan>(blankPlan),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(''),
    [selected, setSelected] = useState(''),
    [topic, setTopic] = useState(''),
    [ready, setReady] = useState(false),
    [dragging, setDragging] = useState(false);
  const [shot, setShot] = useState(0);
  const [assetOpen, setAssetOpen] = useState(false);
  const [focusAsset, setFocusAsset] = useState('');
  const [demoPending, setDemoPending] = useState(false);
  const [stopBatch, setStopBatch] = useState(false);
  const stopAfterCurrent = useRef(false);
  const rail = useRef<HTMLDivElement>(null);
  const [smart, setSmart] = useState(true);
  const [music, setMusic] = useState(true);
  const [recut, setRecut] = useState(false);
  const [useModel, setAI] = useState<boolean | null>(null);
  const ai = !!status?.ai && (useModel ?? !showcase);
  const [track,setTrack]=useState<CreationMode>('subtitles');
  const uploadInput = useRef<HTMLInputElement>(null);
  const [linked, setLinked] = useState(true);
  const [voice, setVoice] = useState<string>(NATURAL_VOICES[0].id);
  const [rate, setRate] = useState<string>('+0%');
  const [autoVoiceover, setAutoVoiceover] = useState<boolean>(true);
  const id = useRef(''),
    loaded = useRef(false),
    video = useRef<HTMLVideoElement>(null),
    dragDepth = useRef(0);

  const [voiceDraft, setVoiceDraft] = useState<string | null>(null);
  const [synthesizing, setSynthesizing] = useState(false);
  const [syncError, setSyncError] = useState('');
  const requestSeq = useRef(0),
    locked = useRef(false),
    session = useRef(new AbortController());
  const seek = useRef<number | null>(null);
  const activeJobs = useRef(false),
    wake = useRef<() => void>(() => {});
  const request = (url: string, opts: RequestInit = {}) =>
    studioRequest(url, { ...opts, signal: session.current.signal });

  async function refresh() {
    const cid = id.current;
    if (!cid) return;
    const current = ++requestSeq.current;
    try {
      const d: Creation = await request('/creations/' + cid);
      if (current !== requestSeq.current || cid !== id.current) return;
      activeJobs.current = !!d.jobs?.some((j) => j.status === 'running' || j.status === 'queued');
      setSyncError('');
      setC(d);
      setSelected((old) => (old && !d.assets?.some((a) => a.id === old) ? '' : old));
      if (!loaded.current) {
        setRecut(!!d.recut);
        if (d.luosifenDemo) setAI(false);
        if (!d.jobs?.some((j) => j.kind === 'render' && j.status !== 'failed') && d.assets?.length)
          setSelected(d.assets[0].id);
        setPlan(d.plan || blankPlan());
        loaded.current = true;
        const vo = d.plan?.voiceover;
        setVoiceDraft(vo?.text ?? null);
        if (vo?.voice) setVoice(vo.voice);
        if (vo?.rate) setRate(vo.rate);
        if (d.plan) {
          setAutoVoiceover(!!vo);
          setSmart(!!d.recut || d.plan.style === 'tiktok');
          setMusic(d.plan.music !== false);
          setLinked(
            !vo?.text ||
              vo.text ===
                d.plan.segments
                  .map((s) => s.caption)
                  .filter(Boolean)
                  .join(' '),
          );
        }
      }
      try {
        localStorage.setItem('postbridge-last-studio', d.id);
      } catch {}
    } catch (e) {
      if (current !== requestSeq.current || cid !== id.current || session.current.signal.aborted) return;
      if (e instanceof StudioError && e.status === 404) {
        id.current = '';
        loaded.current = false;
        activeJobs.current = false;
        setC(null);
        setSyncError('');
        setShot(0);
        setFocusAsset('');
        setSelected('');
        setPlan(blankPlan());
        setVoiceDraft(null);
        try {
          if (localStorage.getItem('postbridge-last-studio') === cid)
            localStorage.removeItem('postbridge-last-studio');
        } catch {}
        history.replaceState(null, '', asset('/studio/'));
        setMessage('原项目已失效，可以重新上传素材或从二创页带入方案。');
      } else setSyncError((e as Error).message);
    } finally {
      if (current === requestSeq.current) setReady(true);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    session.current = controller;
    let timer: ReturnType<typeof setTimeout>;
    let stored = '';
    try {
      stored = localStorage.getItem('postbridge-last-studio') || '';
    } catch {}
    const params = new URLSearchParams(location.search);
    const mode = params.get('mode');
    setRecut(mode === 'recut');
    const cid = params.get('creation_id') || (mode === 'recut' || mode === 'clips' ? '' : stored);
    id.current = /^[a-f0-9-]{36}$/i.test(cid) ? cid : '';
    if (!id.current) setReady(true);
    let polling = false;
    function schedule(delay: number) {
      clearTimeout(timer);
      if (!controller.signal.aborted) timer = setTimeout(() => void poll(), delay);
    }
    wake.current = () => {
      if (!polling && !document.hidden) schedule(250);
    };
    function resume() {
      if (!document.hidden) wake.current();
      else clearTimeout(timer);
    }
    document.addEventListener('visibilitychange', resume);
    async function poll(initial = false) {
      if (controller.signal.aborted) return;
      polling = true;
      let online = false;
      if (!document.hidden || initial) {
        const statusTask = request('/status')
          .then((d) => {
            online = !!d.renderer;
            if (!controller.signal.aborted) setStatus(d);
          })
          .catch(() => {
            if (!controller.signal.aborted) setStatus(null);
          });
        if (!locked.current) await refresh();
        await statusTask;
      }
      polling = false;
      if (!document.hidden) schedule(activeJobs.current && online ? 2500 : 15000);
    }
    window.addEventListener(API_SETTINGS_EVENT, resume);
    void poll(true);
    return () => {
      window.removeEventListener(API_SETTINGS_EVENT, resume);
      document.removeEventListener('visibilitychange', resume);
      controller.abort();
      clearTimeout(timer);
      requestSeq.current++;
    };
  }, []);

  async function openCreation(d: Creation) {
    id.current = d.id;
    loaded.current = false;
    requestSeq.current++;
    history.replaceState(null, '', asset('/studio/?creation_id=' + d.id));
    try {
      localStorage.setItem('postbridge-last-studio', d.id);
    } catch {}
    setSelected('');
    setC(d);
    await refresh();
  }

  async function ensureActiveCreation(fallbackTopic = '我的美食短片'): Promise<string> {
    if (id.current) return id.current;
    const d = await request('/creations', {
      method: 'POST',
      body: JSON.stringify({
        topic: topic.trim() || (recut ? '老片出海' : fallbackTopic),
        recut,
        references: [],
      }),
    });
    await openCreation(d);
    return d.id;
  }

  async function start() {
    await action('创建', async () => {
      await ensureActiveCreation();
    });
  }

  async function action(name: string, run: () => Promise<void>) {
    if (locked.current) return false;
    locked.current = true;
    requestSeq.current++;
    setBusy(name);
    setMessage('');
    try {
      await run();
      return true;
    } catch (e) {
      setMessage((e as Error).message);
      return false;
    } finally {
      if (!session.current.signal.aborted) await refresh();
      locked.current = false;
      setBusy('');
      if (activeJobs.current && !document.hidden) wake.current();
    }
  }

  const path = '/creations/' + id.current,
    assets = c?.assets || [],
    jobs = c?.jobs || [];
  const activeShot = Math.max(0, Math.min(shot, plan.segments.length - 1));
  const currentAsset = assets.find((a) => a.id === focusAsset) || assets[0];
  useEffect(() => {
    const list = rail.current;
    const target = list?.children[activeShot] as HTMLElement | undefined;
    if (!list || !target) return;
    const left = target.getBoundingClientRect().left - list.getBoundingClientRect().left;
    if (left < 0 || left + target.offsetWidth > list.clientWidth)
      list.scrollLeft += left + (target.offsetWidth - list.clientWidth) / 2;
  }, [activeShot, plan.segments.length]);
  const renderJob = jobs.find((j) => j.kind === 'render' && ['queued', 'running'].includes(j.status));
  const latest = renderJob || jobs.find((j) => j.kind === 'render');
  const rendering = !!renderJob;
  const inspecting = jobs.some(
    (j) => j.kind === 'inspect' && (j.status === 'queued' || j.status === 'running'),
  );
  const output = jobs.find((j) => j.kind === 'render' && j.status === 'completed');
  const readyAssets = assets.filter((a) => getInspectStatus(a) === 'done');
  const preview = selected ? (showcase ? assets.find(a=>a.id===selected)?.src : '/api/studio' + path + '/assets/' + selected) : output?.output;
  const isRenderingUI = rendering || ['一键成片', '提交制作', '混音成片'].includes(busy);
  const blocked = !ready || demoPending || !!busy || rendering || synthesizing || !!syncError;

  const voiceWarning =
    latest?.logs.find((l) => l.includes('口播长 ')) || latest?.logs.find((l) => l.includes('已保留原声成片'));
  const inspectCount = jobs.filter(
    (j) => j.kind === 'inspect' && ['queued', 'running'].includes(j.status),
  ).length;
  function showClip(assetId: string, time = 0) {
    setFocusAsset(assetId);
    if (selected === assetId && video.current && video.current.readyState >= 1)
      video.current.currentTime = time;
    else seek.current = time;
    setSelected(assetId);
  }

  function getInspectStatus(a: Asset): 'done' | 'inspecting' | 'failed' | 'pending' {
    const j = jobs.find((x) => x.kind === 'inspect' && x.assetId === a.id);
    if (j?.status === 'queued' || j?.status === 'running') return 'inspecting';
    if (j?.status === 'failed') return 'failed';
    if (typeof a.duration === 'number') return a.duration >= 0.6 && a.duration <= 600 ? 'done' : 'failed';
    return 'pending';
  }

  async function uploadFiles(fileList: FileList | File[]) {
    if (blocked || locked.current) return;
    const all = Array.from(fileList);
    if (!all.length) return;
    if (recut && (assets.length > 0 || all.length !== 1)) {
      setMessage(
        assets.length
          ? '请先移除当前原片，再上传新片。'
          : '老片出海一次上传一条成片。多段素材请使用一键剪辑。',
      );
      return;
    }
    const valid: File[] = [],
      skippedType: string[] = [],
      skippedSize: string[] = [];
    for (const f of all) {
      if (!f.size || !isSupportedVideo(f)) {
        skippedType.push(f.name);
        continue;
      }
      if (f.size > 200 * 1024 * 1024) {
        skippedSize.push(`${f.name}(${(f.size / 1048576).toFixed(0)}MB)`);
        continue;
      }
      valid.push(f);
    }
    if (!valid.length) {
      const reasons: string[] = [];
      if (skippedType.length)
        reasons.push(
          `已跳过 ${skippedType.length} 个空文件或非视频文件（请上传 MP4 / MOV / WebM，不支持图片）`,
        );
      if (skippedSize.length) reasons.push(`以下视频超过 200MB 上限：${skippedSize.slice(0, 3).join('、')}`);
      setMessage(reasons.join('；') || '请选择 MP4 / MOV / WebM 格式的视频素材');
      return;
    }

    const remain = Math.max(0, 20 - assets.length);
    if (remain === 0) {
      setMessage('当前项目已达 20 段素材上限，请先删除不需要的素材');
      return;
    }
    const batch = valid.slice(0, remain);
    const trimmed = valid.length - batch.length;
    locked.current = true;
    requestSeq.current++;
    setBusy('上传');
    stopAfterCurrent.current = false;
    setStopBatch(false);
    setMessage('');
    let okCount = 0,
      lastId = '';
    const failed: string[] = [];
    try {
      const cid = await ensureActiveCreation(assets.length ? '我的美食短片' : '美食短片');
      const base = '/creations/' + cid;
      for (let i = 0; i < batch.length; i++) {
        if (session.current.signal.aborted) return;
        if (stopAfterCurrent.current) break;
        const f = batch[i];
        setBusy(batch.length > 1 ? `上传第 ${i + 1}/${batch.length} 段` : '上传');
        try {
          const a = await request(base + '/assets', {
            method: 'POST',
            headers: { 'Content-Type': guessMime(f), 'X-File-Name': encodeURIComponent(f.name) },
            body: f,
          });
          lastId = a.id;
          okCount += 1;
          try {
            await request(base + '/assets/' + a.id + '/inspect', { method: 'POST' });
          } catch {
            failed.push(f.name + '（已上传，请点重新检测）');
          }
          if (i < batch.length - 1) await refresh();
        } catch (err) {
          failed.push(`${f.name}（${(err as Error).message || '上传失败'}）`);
        }
      }
      if (session.current.signal.aborted) return;
      if (lastId) showClip(lastId);
      await refresh();
      const notes: string[] = [];
      if (okCount) notes.push(`已上传 ${okCount} 段视频`);
      if (skippedType.length) notes.push(`跳过 ${skippedType.length} 个空文件或非视频文件`);
      if (skippedSize.length) notes.push(`跳过 ${skippedSize.length} 个超过 200MB 的大视频`);
      if (stopAfterCurrent.current) notes.push('已停止后续上传');
      if (trimmed > 0) notes.push(`超出 20 段上限跳过 ${trimmed} 个`);
      if (failed.length) notes.push(`失败 ${failed.length} 个：${failed.slice(0, 3).join('、')}`);
      setMessage(notes.join('；'));
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      locked.current = false;
      setBusy('');
      if (activeJobs.current && !document.hidden) wake.current();
    }
  }

  function onDragEnter(e: DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dragDepth.current += 1;
    if (!blocked) setDragging(true);
  }
  function onDragOver(e: DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  }
  function onDragLeave(e: DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }
  function onDrop(e: DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dragDepth.current = 0;
    setDragging(false);
    if (blocked) return;
    if (e.dataTransfer?.files?.length) void uploadFiles(e.dataTransfer.files);
  }

  function restorePlan(next: EditPlan) {
    setShot(0);
    setPlan(next);
    setSmart(recut || next.style === 'tiktok');
    setMusic(next.music !== false);
    setAutoVoiceover(!!next.voiceover);
    if (next.voiceover || autoVoiceover) setVoiceDraft(next.voiceover?.text ?? null);
    setLinked(
      !next.voiceover && !autoVoiceover
        ? linked
        : !next.voiceover?.text ||
            next.voiceover.text ===
              next.segments
                .map((s) => s.caption)
                .filter(Boolean)
                .join(' '),
    );
    if (next.voiceover?.voice) setVoice(next.voiceover.voice);
    if (next.voiceover?.rate) setRate(next.voiceover.rate);
    showClip(next.segments[0].assetId, next.segments[0].start);
  }

  function downloadRecipe() {
    const blob = new Blob([exportRecipe(currentPlan, assets)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'PostBridge-cut.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }

  async function oneClickRender(previewOnly = false) {
    await action(previewOnly ? '编排镜头' : '一键成片', async () => {
      const cid = await ensureActiveCreation(assets.length ? '我的美食短片' : '美食短片');
      const d = await request('/creations/' + cid + '/one-click', {
        method: 'POST',
        body: JSON.stringify({
          style: smart ? 'tiktok' : undefined,
          music,
          ai: smart && ai,
          previewOnly,
          silent: !autoVoiceover && track==='asmr',
          script: smart ? (!linked ? voiceDraft : c?.result ? originalScript : undefined) : undefined,
          voiceover: autoVoiceover
            ? {
                voice,
                rate,
                text: smart ? undefined : (voiceDraft ?? (c?.result ? defaultVoiceText : undefined)),
              }
            : null,
        }),
      });
      if (d.plan) {
        restorePlan(d.plan);
      }
      if (d.queued) setSelected('');
      setMessage([d.notice, !d.queued && d.message].filter(Boolean).join(' '));
    });
  }

  async function applyVoiceoverToVideo(vo: { audioId: string; text: string; voice: string; rate: string }) {
    if (!planValid) {
      setMessage('请先点击「一键成片」生成时间线，再将口播混入视频。');
      return false;
    }
    return action('混音成片', async () => {
      const nextPlan: EditPlan = {
        ...plan,
        music,
        voiceover: { audioId: vo.audioId, text: vo.text, voice: vo.voice, rate: vo.rate },
      };
      await request(path + '/render', { method: 'POST', body: JSON.stringify(nextPlan) });
      setSelected('');
      setPlan(nextPlan);
      setAutoVoiceover(true);
    });
  }

  function change(i: number, patch: Partial<EditPlan['segments'][number]>) {
    setPlan((p) => ({ ...p, segments: p.segments.map((s, n) => (n === i ? { ...s, ...patch } : s)) }));
  }
  function move(i: number, by: number) {
    setShot(i + by);
    setPlan((p) => {
      const s = [...p.segments];
      if (i + by < 0 || i + by >= s.length) return p;
      [s[i], s[i + by]] = [s[i + by], s[i]];
      return { ...p, segments: s };
    });
  }
  function add(a: Asset) {
    if (!a.duration) return;
    if (plan.segments.length >= 20) {
      setMessage('时间线最多 20 个镜头。');
      return;
    }
    setShot(plan.segments.length);
    showClip(a.id);
    setPlan((p) => ({
      ...p,
      ...(p.segments.length === 0 && smart ? { style: 'tiktok' as const } : {}),
      segments: [
        ...p.segments,
        {
          assetId: a.id,
          shotId: c?.trend?.storyboard[p.segments.length]?.id || 'manual-' + (p.segments.length + 1),
          start: 0,
          end: Math.min(a.duration!, 5),
          caption: '',
        },
      ],
    }));
  }

  const originalScript = stripCjk(
    c?.result && (!c.brief || c.brief.language === 'en')
      ? [c.result.filming.hook.target, c.result.copy.narration.target].join(' ')
      : '',
  );
  const defaultVoiceText = stripCjk(
    originalScript ||
      plan.segments
        .map((s) => s.caption)
        .filter(Boolean)
        .join(' '),
  ).slice(0, 2400);
  const voiceText =
    plan.style === 'tiktok' && linked
      ? stripCjk(
          plan.segments
            .map((s) => s.caption)
            .filter(Boolean)
            .join(' '),
        )
      : (voiceDraft ?? defaultVoiceText);
  const seconds = (s: EditPlan['segments'][number]) =>
    plan.style === 'tiktok' ? Math.round((30 * (s.end - s.start)) / (s.speed ?? 1)) / 30 : s.end - s.start;
  const invalidShot = plan.segments.findIndex(
    (s) =>
      !segmentSchema.safeParse(s).success ||
      s.end > (assets.find((a) => a.id === s.assetId)?.duration ?? 0) + 0.01,
  );
  const tooLong = autoVoiceover && voiceText.trim().length > 2400;
  const currentPlan: EditPlan = {
    ...plan,
    segments: !autoVoiceover && track==='asmr' ? plan.segments.map(s=>({...s,caption:''})) : plan.segments,
    music: plan.style === 'tiktok' ? music : undefined,
    voiceover:
      autoVoiceover && voiceText.trim()
        ? {
            text: voiceText,
            voice,
            rate,
            audioId:
              plan.voiceover?.text === voiceText &&
              plan.voiceover.voice === voice &&
              plan.voiceover.rate === rate
                ? plan.voiceover.audioId
                : undefined,
          }
        : undefined,
  };
  const planValid = invalidShot < 0 && editPlanSchema.safeParse(currentPlan).success;
  return (
    <>
      <div className="pb-studio">
        <StudioHeader id={c?.id || ''} topic={c?.topic} step="studio" />
        {!ready && <div role="status">正在载入方案与素材…</div>}
        {syncError && (
          <div className="studio-note" role="alert">
            {syncError}{' '}
            <Button variant="outline" onClick={() => void refresh()}>
              重新连接
            </Button>
          </div>
        )}
        {message && (
          <div className="studio-note" role="status">
            {message}
          </div>
        )}
        {latest?.status === 'failed' && (
          <div className="studio-note" role="alert">
            本次制作失败，已保留时间线。{latest.error}
          </div>
        )}
        {voiceWarning && (
          <div className="studio-note" role="alert">
            {voiceWarning}。可在下方调整口播后重新混音。
          </div>
        )}
        <div className="studio-grid">
          <section className="studio-panel">
            <header>
              素材库{' '}
              {assets.length > 0 && (
                <small className="asset-count">
                  ({readyAssets.length}/{assets.length} 已完成)
                </small>
              )}
            </header>
            <div className="studio-body">
              {!c && (
                <>
                  <label>
                    菜品主题
                    <input
                      value={topic}
                      onChange={(e) => setTopic(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !blocked && topic.trim() && !e.nativeEvent.isComposing)
                          void start();
                      }}
                      maxLength={120}
                      placeholder="例如：螺蛳粉"
                    />
                  </label>
                  <Button disabled={blocked || !topic.trim()} onClick={() => start()}>
                    开始剪辑
                  </Button>
                </>
              )}
              {c?.sample && (
                <p className="studio-help">
                  测试素材：FASTILY ·{' '}
                  <a
                    href="https://commons.wikimedia.org/wiki/File:Noodle_cooking_1_2020-05-18.webm"
                    target="_blank"
                    rel="noreferrer"
                  >
                    原始视频
                  </a>{' '}
                  ·{' '}
                  <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">
                    CC BY-SA 4.0
                  </a>
                  。
                </p>
              )}
              {(!recut || !assets.length) && (
                <label
                  className={`studio-upload${dragging ? ' studio-upload-drag' : ''}`}
                  onDragEnter={onDragEnter}
                  onDragOver={onDragOver}
                  onDragLeave={onDragLeave}
                  onDrop={onDrop}
                >
                  <span className="studio-upload-title">
                    <Upload size={18} />
                    {dragging
                      ? '松开鼠标即可上传视频素材'
                      : busy.startsWith('上传')
                        ? `${busy}中…`
                        : '拖入视频或点击上传'}
                  </span>
                  <span className="studio-upload-hint">
                    MP4、MOV、WebM · {recut ? '一条成片' : '最多 20 段'} · 每段 ≤ 200 MB
                  </span>
                  <input
                    aria-label="上传真实视频"
                    type="file"
                    ref={uploadInput}
                    multiple={!recut}
                    accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                    disabled={blocked}
                    onChange={(e) => {
                      if (e.target.files?.length) void uploadFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}

              {!c && recut && !assets.length && <LuosifenDemo disabled={blocked} onPendingChange={setDemoPending} />}
              {busy.startsWith('上传第') && (
                <Button
                  variant="outline"
                  disabled={stopBatch}
                  onClick={() => {
                    stopAfterCurrent.current = true;
                    setStopBatch(true);
                  }}
                >
                  {stopBatch ? '正在完成当前文件…' : '当前文件上传后停止'}
                </Button>
              )}
              {!!assets.length && (
                <>
                  <div className="asset-picker" role="group" aria-label="选择素材预览">
                    {assets.map((a, i) => (
                      <button
                        key={a.id}
                        type="button"
                        title={a.name}
                        aria-label={'预览素材 ' + (i + 1) + ' ' + a.name}
                        aria-pressed={currentAsset?.id === a.id}
                        onClick={() => showClip(a.id)}
                      >
                        {a.frame ? <img src={a.frame} alt="" /> : <Film size={18} />}
                        <span>{i + 1}</span>
                        {getInspectStatus(a) === 'failed' && <b>失败</b>}
                      </button>
                    ))}
                  </div>
                  <Button
                    className="asset-toggle"
                    variant="outline"
                    onClick={() => setAssetOpen(!assetOpen)}
                    aria-expanded={assetOpen}
                  >
                    {assetOpen ? '收起素材详情' : '素材详情与镜头标记'}
                  </Button>
                </>
              )}
              {assets.map((a) => (
                <AssetEditor
                  active={currentAsset?.id === a.id}
                  expanded={assetOpen}
                  key={a.id}
                  asset={a}
                  inspectStatus={getInspectStatus(a)}
                  disabled={blocked || getInspectStatus(a) === 'inspecting'}
                  onPreview={() => showClip(a.id)}
                  marker={
                    smart && selected === a.id && a.duration
                      ? () => {
                          const player = video.current;
                          if (!player || player.readyState < 1) {
                            setMessage('请等预览载入后标记。');
                            return null;
                          }
                          player.pause();
                          return player.currentTime.toFixed(2);
                        }
                      : undefined
                  }
                  onAdd={() => add(a)}
                  onInspect={() =>
                    action('检测', async () => {
                      await request(path + '/assets/' + a.id + '/inspect', { method: 'POST' });
                    })
                  }
                  onDelete={() =>
                    action('删除素材', async () => {
                      await request(path + '/' + 'assets/' + a.id, { method: 'DELETE' });
                      if (selected === a.id) setSelected('');
                      if (plan.segments[activeShot]?.assetId === a.id) setShot(0);
                      if (
                        plan.segments.some((s) => s.assetId === a.id) &&
                        voiceDraft === plan.voiceover?.text
                      )
                        setVoiceDraft(null);
                      setPlan((p) => ({ ...p, segments: p.segments.filter((s) => s.assetId !== a.id) }));
                    })
                  }
                  onSave={(text) =>
                    action('保存描述', async () => {
                      await request(path + '/assets/' + a.id, {
                        method: 'PATCH',
                        body: JSON.stringify({ description: text }),
                      });
                    })
                  }
                />
              ))}
            </div>
          </section>

          <section className="studio-panel">
            <header>
              {recut ? '老片出海' : '一键剪辑'}
              <small className="asset-count">{selected ? '原片预览' : output?.bundled ? '预生成样片' : output ? '已导出成片' : ''}</small>
            </header>
            <div
              className={'studio-monitor pb-monitor' + (dragging ? ' is-dragging' : '')}
              onDragEnter={onDragEnter}
              onDragOver={onDragOver}
              onDrop={onDrop}
              onDragLeave={onDragLeave}
            >
              {preview ? (
                <StudioPlayer
                  player={video}
                  key={preview}
                  src={preview}
                  bundled={!selected && output?.bundled}
                  onReady={(player) => {
                    if (seek.current !== null && selected) player.currentTime = seek.current;
                    seek.current = null;
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="pb-drop"
                  disabled={blocked}
                  onClick={() => (assets.length ? showClip(assets[0].id) : uploadInput.current?.click())}
                >
                  <img className="tool-print" width="240" height="170" alt=""
                    src={asset(recut ? '/art/sail.svg' : '/art/cut.svg')} />
                  <strong>
                    {assets.length
                      ? '预览素材'
                      : dragging
                        ? '松开即可上传'
                        : recut
                          ? '拖入一条国内成片'
                          : '拖入拍好的视频素材'}
                  </strong>
                  <span>
                    {assets.length
                      ? '点击播放原片'
                      : recut
                        ? '提取高光，添加英文字幕与口播'
                        : '按动作选镜，自动拼接多段视频'}
                  </span>
                  {!assets.length && <b><Upload size={16} />选择视频</b>}
                </button>
              )}
              {isRenderingUI && (
                <div className="studio-render-overlay" role="status" aria-live="polite">
                  <Loader2 size={36} className="studio-spin" />
                  <b>
                    {busy === '混音成片'
                      ? '正在将英文口播混入视频…'
                      : ai && busy === '一键成片'
                        ? '正在分析素材并编排镜头…'
                        : '正在一键剪辑合成 1080P 成片…'}
                  </b>
                  <p>
                    {status && !status.renderer
                      ? '本地渲染服务已断开，请检查启动窗口。恢复连接后会自动同步。'
                      : renderJob?.status === 'queued'
                        ? '正在排队启动本地 FFmpeg 引擎…'
                        : '合成期间请保持页面在前台，首次加载模型可能较久'}
                  </p>
                  <div className="studio-progress-bar">
                    <span />
                  </div>
                </div>
              )}
            </div>
            {output?.bundled && !selected && <p className="studio-help sample-notice" role="status">{output.logs.join(' ')}</p>}
            <div className="pb-preview-footer">
              <span>{!selected && output?.bundled ? '预览 540p · 下载 1080p' : '9:16 · 1080p'}</span>
              {selected && output && <button onClick={() => setSelected('')}>返回成片</button>}
              {!selected && output?.bundled && <a href={output.output} download="螺蛳粉.mp4">下载高清样片</a>}
              {plan.segments.length > 0 ? (
                <span>预计 {plan.segments.reduce((n, s) => n + seconds(s), 0).toFixed(1)} 秒</span>
              ) : null}
              {!assets.length && !c && !blocked && (
                <button
                  onClick={() => {
                    history.replaceState(null, '', asset(recut ? '/studio/?mode=clips' : '/studio/?mode=recut'));
                    setRecut(!recut);
                    setSmart(true);
                    setMessage('');
                  }}
                >
                  {recut ? '切换到多素材剪辑' : '切换到老片出海'}
                </button>
              )}
            </div>
            <div className="studio-body">
              <fieldset className="cut-tools" disabled={blocked}>
                {!recut && (
                  <div className="cut-switch">
                    <button aria-pressed={smart} onClick={() => setSmart(true)}>
                      TikTok 精剪
                    </button>
                    <button aria-pressed={!smart} onClick={() => setSmart(false)}>
                      经典剪辑
                    </button>
                  </div>
                )}
                {showcase && <label>创作模式
                  <select value={autoVoiceover?'english':track} onChange={e=>{
                    const next=e.target.value as CreationMode;
                    setAutoVoiceover(next==='english');
                    setTrack(next==='english'?'subtitles':next);
                    if(next==='asmr')setMusic(false);
                  }}>
                    {Object.entries(creationModes).map(([id,label])=><option key={id} value={id}>{label}</option>)}
                  </select>
                  {!autoVoiceover && (track==='chinese'?'请导入含中文口播的原片，保留中文原声并叠加英文字幕。':track==='asmr'?'仅保留现场声，不烧录字幕。':'保留原声，叠加英文字幕。')}
                </label>}
                <div className="cut-options">
                  <label>
                    <input
                      type="checkbox"
                      checked={autoVoiceover}
                      onChange={(e) => setAutoVoiceover(e.target.checked)}
                    />
                    英文口播
                  </label>
                  {smart && (
                    <>
                      <label>
                        <input type="checkbox" checked={music} onChange={(e) => setMusic(e.target.checked)} />
                        节奏配乐
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={ai}
                          disabled={!status?.ai}
                          onChange={(e) => setAI(e.target.checked)}
                        />
                        AI 编排
                      </label>
                    </>
                  )}
                </div>
                {smart && (
                  <p className="studio-help">
                    {ai
                      ? recut
                        ? '根据素材说明和候选切点编排。网页端不上传原片，也不自动转写。'
                        : '模型根据脚本、素材说明和候选动作选择镜头和时长。'
                      : '本地按画面变化选镜，无英文稿时使用预设短句。' +
                        (!status?.ai ? '当前无法连接编排模型。' : '')}
                  </p>
                )}
                {autoVoiceover && (
                  <p className="studio-help">
                    {showcase ? '浏览器使用 Kokoro 合成英文口播，首次自定义配音需下载模型。' : voice.startsWith('kokoro:')
                      ? '本地配音失败时，口播稿会发送至 Edge 云端。'
                      : '口播稿将发送至 Edge 云端。'}
                  </p>
                )}
              </fieldset>
              <div className="studio-oneclick-card">
                <div>
                  <b>
                    <Zap size={21} aria-hidden="true" />
                    {recut ? '一键老片出海' : '一键剪辑'}
                  </b>
                  <p>
                    {plan.segments.length
                      ? '重新编排会替换时间线。保留修改请按时间线导出。'
                      : recut
                        ? '保留原画面和原声，配音时降低原声。'
                        : '上传素材后，可先检查镜头再导出。'}
                  </p>
                </div>
                <Button
                  disabled={blocked || inspecting || (!!assets.length && !readyAssets.length)}
                  onClick={() => (readyAssets.length ? oneClickRender() : uploadInput.current?.click())}
                >
                  {isRenderingUI ? <Loader2 size={15} className="studio-spin" /> : null}
                  {isRenderingUI
                    ? '剪辑合成中…'
                    : inspecting
                      ? '素材检测中…'
                      : !assets.length
                        ? '选择本地视频'
                        : recut
                          ? '一键老片出海'
                          : '一键成片'}
                </Button>
                {!recut && !assets.length && (
                  <LuosifenDemo inEditor disabled={blocked || inspecting} onPendingChange={setDemoPending} />
                )}
              </div>

              <div className="studio-actions cut-files">
                <Button
                  variant="outline"
                  disabled={blocked || inspecting || !readyAssets.length}
                  onClick={() => oneClickRender(true)}
                >
                  {busy === '编排镜头' ? '正在编排…' : '只编排，先检查'}
                </Button>
                {plan.style === 'tiktok' && !linked && (
                  <Button
                    variant="ghost"
                    disabled={blocked}
                    onClick={() => {
                      setLinked(true);
                      setVoiceDraft(null);
                    }}
                  >
                    口播跟随字幕
                  </Button>
                )}
                <Button variant="ghost" disabled={blocked || !planValid} onClick={downloadRecipe}>
                  保存方案文件
                </Button>
                <label className="cut-load">
                  导入方案
                  <input
                    aria-label="导入剪辑方案"
                    type="file"
                    accept=".json"
                    disabled={blocked || inspecting || !readyAssets.length}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f)
                        void action('导入方案', async () => {
                          if (f.size > 150000) throw Error('剪辑方案文件过大。');
                          const text = await f.text();
                          let raw: unknown;
                          try {
                            raw = JSON.parse(text);
                          } catch {
                            throw Error('无法读取此 JSON 方案。');
                          }
                          const next = importRecipe(raw, assets);
                          restorePlan(next);
                          setMessage('已载入方案，点击「按时间线导出」复现。');
                        });
                    }}
                  />
                </label>
              </div>
              <div className="edit-controls" hidden={!assets.length && !plan.segments.length && !output}>
                <div className="studio-actions">
                  {output && (
                    <Button variant="outline" onClick={() => setSelected('')}>
                      查看成片
                    </Button>
                  )}
                  <span className="studio-help">
                    {plan.style === 'tiktok' ? '精剪时间线' : '时间线'} ·{' '}
                    {plan.segments.reduce((n, s) => n + seconds(s), 0).toFixed(1)}秒 · {plan.segments.length}
                    个镜头
                  </span>
                </div>

                <div ref={rail} className="studio-timeline" aria-label="剪辑时间线">
                  {plan.segments.map((s, i) => {
                    const frame = assets.find(a => a.id === s.assetId)?.frame;
                    return (
                      <button
                        key={i}
                        aria-label={'编辑镜头 ' + (i + 1)}
                        aria-pressed={activeShot === i}
                        aria-invalid={invalidShot === i}
                        onClick={() => {
                          setShot(i);
                          showClip(s.assetId, s.start);
                        }}
                      >
                        {frame && <img src={frame} alt="" />}
                        <b>{String(i + 1).padStart(2, '0')}</b>
                        <span>{seconds(s).toFixed(1)}s</span>
                      </button>
                    );
                  })}
                </div>
                {!plan.segments.length && (
                  <p className="studio-help">
                    {assets.length
                      ? '点击一键成片，或在素材详情中手动加入镜头。'
                      : '上传视频后，可自动编排或手动添加镜头。'}
                  </p>
                )}

                {!!plan.segments.length && !planValid && (
                  <p className="tts-error" role="alert">
                    {invalidShot >= 0
                      ? '镜头 ' + (invalidShot + 1) + ' 超出范围，请将时长设为 0.2–30 秒并检查素材终点。'
                      : tooLong
                        ? '口播超过 2400 字符，请精简文案或关闭口播。'
                        : '素材选段总长不能超过 180 秒。'}
                  </p>
                )}
                <fieldset disabled={blocked}>
                  {plan.segments.map((s, i) => (
                    <div className="studio-segment" key={i} hidden={i !== activeShot}>
                      <div className="asset-head-row">
                        <b>
                          镜头 {i + 1} / {plan.segments.length} · {seconds(s).toFixed(1)} 秒
                        </b>
                        <Button variant="outline" onClick={() => showClip(s.assetId, s.start)}>
                          定位原片
                        </Button>
                      </div>
                      {plan.style === 'tiktok' && (
                        <details className="cut-focus">
                          <summary>节奏与取景 · {s.speed ?? 1}×</summary>
                          <label>
                            用途
                            <select
                              value={s.role ?? 'detail'}
                              onChange={(e) => change(i, { role: e.target.value as typeof s.role })}
                            >
                              <option value="hook">开场</option>
                              <option value="detail">细节</option>
                              <option value="live">突出现场声</option>
                              <option value="reaction">反应与收尾</option>
                            </select>
                          </label>
                          {(['speed', 'zoom', 'x', 'y'] as const).map((key, k) => (
                            <label key={key}>
                              {['播放速度', '放大倍数', '水平中心', '垂直中心'][k]} ·{' '}
                              {s[key] ?? (k < 2 ? 1 : 0.5)}
                              <input
                                type="range"
                                min={k < 2 ? 1 : 0}
                                max={k < 2 ? 2 : 1}
                                step=".01"
                                value={s[key] ?? (k < 2 ? 1 : 0.5)}
                                onChange={(e) => change(i, { [key]: Number(e.target.value) })}
                              />
                            </label>
                          ))}
                        </details>
                      )}
                      <label>
                        <span>素材</span>
                        <select
                          aria-label={`镜头${i + 1}素材`}
                          value={s.assetId}
                          onChange={(e) => {
                            showClip(e.target.value);
                            change(i, {
                              assetId: e.target.value,
                              start: 0,
                              end: Math.min(5, assets.find((a) => a.id === e.target.value)?.duration || 5),
                            });
                          }}
                        >
                          {readyAssets.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="studio-pair">
                        <label>
                          <span>开始/秒</span>
                          <input
                            type="number"
                            min="0"
                            step="0.1"
                            value={s.start}
                            onChange={(e) => change(i, { start: Number(e.target.value) })}
                          />
                        </label>
                        <label>
                          <span>结束/秒</span>
                          <input
                            type="number"
                            min="0.1"
                            step="0.1"
                            value={s.end}
                            onChange={(e) => change(i, { end: Number(e.target.value) })}
                          />
                        </label>
                      </div>
                      <label>
                        <span>
                          本镜头英文字幕
                          {plan.style === 'tiktok' && linked && autoVoiceover ? ' · 同步口播' : ''}
                        </span>
                        <textarea
                          value={s.caption}
                          maxLength={250}
                          rows={2}
                          onChange={(e) => change(i, { caption: e.target.value })}
                        />
                      </label>
                      <div className="studio-actions">
                        <Button variant="outline" disabled={i === 0} onClick={() => move(i, -1)}>
                          上移
                        </Button>
                        <Button
                          variant="outline"
                          disabled={i === plan.segments.length - 1}
                          onClick={() => move(i, 1)}
                        >
                          下移
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() =>
                            setPlan((p) => ({ ...p, segments: p.segments.filter((_, n) => n !== i) }))
                          }
                        >
                          移除
                        </Button>
                      </div>
                    </div>
                  ))}
                </fieldset>

                <div className="studio-actions">
                  <Button
                    variant="outline"
                    disabled={blocked || !c || (!!plan.segments.length && !planValid)}
                    onClick={() =>
                      action('保存', async () => {
                        await request(path, {
                          method: 'PATCH',
                          body: JSON.stringify({ plan: plan.segments.length ? currentPlan : null }),
                        });
                        setMessage('时间线已保存');
                      })
                    }
                  >
                    保存时间线
                  </Button>
                  <Button
                    disabled={blocked || inspecting || !planValid || !status?.renderer}
                    onClick={() =>
                      action('提交制作', async () => {
                        const nextPlan = currentPlan;
                        await request(path + '/render', { method: 'POST', body: JSON.stringify(nextPlan) });
                        setSelected('');
                      })
                    }
                  >
                    按时间线导出
                  </Button>
                </div>

                <TtsVoicePanel
                  scriptText={voiceText}
                  onTextChange={(value) => {
                    setLinked(false);
                    setVoiceDraft(value);
                  }}
                  onLoading={setSynthesizing}
                  voice={voice}
                  rate={rate}
                  onVoiceChange={setVoice}
                  onRateChange={setRate}
                  onApplyToVideo={applyVoiceoverToVideo}
                  applying={rendering || !!busy || !ready}
                  mixing={busy === '混音成片'}
                  canApply={planValid && !inspecting && !!status?.renderer && !syncError}
                />
              </div>
            </div>
          </section>

          <aside className="studio-panel">
            <header>制作进度</header>
            <div className="studio-body">
              <div className="engine" role="status">
                <i className={status?.renderer ? 'online' : ''} />
                {status?.renderer ? (showcase?'浏览器渲染已就绪':'本地渲染已连接') : !ready || !status ? '正在连接…' : showcase?'请使用支持视频编码的 Chrome 或 Edge':'等待渲染服务，请检查启动终端'}
              </div>
              <p className="studio-help" role="status">
                {rendering
                  ? renderJob?.status === 'queued'
                    ? '已排队，等待渲染'
                    : '正在合成画面与音频'
                  : inspecting
                    ? `还有 ${inspectCount} 段待检测`
                    : latest?.status === 'completed'
                      ? (latest.bundled ? '已载入预生成样片' : '已生成视频')
                      : assets.length
                        ? `可用素材 ${readyAssets.length} / ${assets.length}`
                        : '等待添加素材'}
              </p>
              {latest && (
                <details>
                  <summary>制作记录</summary>
                  {latest.logs.map((line, i) => (
                    <p key={i} className="studio-help">
                      {line}
                    </p>
                  ))}
                </details>
              )}
              {output && (
                <Link className="studio-output-link" href={'/publish?creation_id=' + c?.id}>
                  {latest === output ? '预览与下载' : '查看上次成片'}
                </Link>
              )}
              {showcase && <p className="studio-help">本机保存素材与成片，请在本标签页预览并及时下载。清除网站数据会删除本地文件。</p>}
              <h3>拍摄方案</h3>

              {c?.luosifenDemo && (
                <p className="studio-help">
                  V45 螺蛳粉实拍示例使用随包配音。可修改字幕、替换镜头后按时间线导出，或点「一键成片」自动重剪。
                </p>
              )}
              {!c?.luosifenDemo && !c?.trend && !c?.result && (
                <p className="studio-help">
                  从 <Link href="/rewrite">跨文化二创</Link> 带入分镜，或直接用素材剪辑。
                </p>
              )}
              {c?.trend?.storyboard.map((s) => (
                <p key={s.id} className="studio-help">
                  <b>
                    {s.duration}s · {s.material}
                  </b>
                  <br />
                  {s.action}
                </p>
              ))}
              {!c?.trend &&
                c?.result?.filming.shots.map((s, i) => (
                  <p key={i} className="studio-help">
                    {s.timing} · {s.action}
                  </p>
                ))}
              <Button
                variant="outline"
                disabled={blocked || inspecting || (showcase && !status?.ai) || !assets.some((a) => a.duration && a.analysis)}
                title="根据手动保存的素材描述和当前分镜调用模型匹配"
                onClick={() =>
                  action('自动匹配', async () => {
                    const d = await request(path + '/match', { method: 'POST' });
                    setPlan(d.plan);
                  })
                }
              >
                {busy === '自动匹配' ? '匹配中…' : '按描述匹配分镜'}
              </Button>
              {busy && (
                <p role="status" className="studio-help" style={{ marginTop: 12 }}>
                  {busy}中…
                </p>
              )}
            </div>
          </aside>
        </div>
      </div>
      <BrandFooter />
    </>
  );
}

function AssetEditor({
  active,
  expanded,
  asset: a,
  inspectStatus,
  disabled,
  onPreview,
  marker,
  onAdd,
  onInspect,
  onDelete,
  onSave,
}: {
  asset: Asset;
  active: boolean;
  expanded: boolean;
  inspectStatus: 'done' | 'inspecting' | 'failed' | 'pending';
  disabled: boolean;
  onPreview: () => void;
  marker?: () => string | null;
  onAdd: () => void;
  onInspect: () => void;
  onDelete: () => void;
  onSave: (s: string) => void;
}) {
  const [text, setText] = useState(a.description || a.analysis || '');
  const dirty = useRef(false);
  useEffect(() => {
    if (!dirty.current && a.analysisSource === 'vision-frames' && !a.description) setText(a.analysis || '');
  }, [a.analysis, a.analysisSource, a.description]);
  const badgeMap = {
    done: { cls: 'asset-badge-done', label: '✓ 已完成' },
    inspecting: { cls: 'asset-badge-loading', label: '检测中…' },
    failed: { cls: 'asset-badge-fail', label: '检测失败' },
    pending: { cls: 'asset-badge-loading', label: '等待检测' },
  }[inspectStatus];
  return (
    <article className="studio-asset" hidden={!active} data-expanded={expanded}>
      {a.frame && <img src={a.frame} alt={a.name + '抽帧预览'} />}
      <div className="asset-head-row">
        <b style={{ wordBreak: 'break-all' }}>{a.name}</b>
        <span className={`asset-badge ${badgeMap.cls}`}>{badgeMap.label}</span>
      </div>
      <p className="studio-help">
        {(a.size / 1048576).toFixed(1)}MB
        {a.moments?.length ? ' · ' + a.moments.length + ' 个候选点' : ''}
        {a.duration ? ` · ${a.duration.toFixed(1)}s · ${a.width}×${a.height}` : ''}
      </p>
      {inspectStatus === 'failed' && (
        <p className="tts-error">请检查格式和时长（0.6 秒至 10 分钟），然后重新检测。</p>
      )}
      <label>
        <span>
          素材内容描述{a.analysisSource === 'vision-frames' ? '（抽帧识别）' : '（手动说明，可选）'}
        </span>
        <textarea
          maxLength={1500}
          rows={2}
          value={text}
          onChange={(e) => {
            dirty.current = true;
            setText(e.target.value);
          }}
          placeholder="例如：第 2 秒夹起米粉，镜头跟着筷子上移。口播：Look at that pull!"
        />
      </label>
      <div className="studio-actions">
        <Button variant="outline" onClick={onPreview}>
          预览
        </Button>
        {marker &&
          (['开场', '细节', '结尾'] as const).map((role) => (
            <Button
              key={role}
              variant="ghost"
              disabled={disabled}
              onClick={() => {
                const time = marker();
                if (time === null) return;
                const value =
                  role + ' ' + time + ' 秒 ' + text.replace(/^(开场|细节|结尾)\s*\d+(\.\d+)?\s*秒\s*/, '');
                if (value.length > 1500) return;
                dirty.current = true;
                setText(value);
                onSave(value);
              }}
            >
              标为{role}
            </Button>
          ))}
        <Button
          variant="outline"
          disabled={disabled || text === (a.description || '')}
          onClick={() => onSave(text)}
        >
          保存描述
        </Button>
        <Button variant="outline" disabled={disabled || inspectStatus !== 'done'} onClick={onAdd}>
          加入时间线
        </Button>
        {(inspectStatus !== 'done' || !a.moments?.length) && (
          <Button variant="ghost" disabled={disabled} onClick={onInspect}>
            重新检测
          </Button>
        )}
        <Button variant="ghost" disabled={disabled} onClick={onDelete} aria-label={`删除素材 ${a.name}`}>
          <Trash2 size={14} />
        </Button>
      </div>
    </article>
  );
}
