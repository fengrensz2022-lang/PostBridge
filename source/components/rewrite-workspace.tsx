'use client';
import { demo,showcase,live,asset,casePath } from '../lib/mode';
import {cachedDraft,variant,snapshot} from '../lib/portfolio';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Film,
  Info,
  Loader2,
  Pencil,
  RefreshCw,
  Clapperboard,
  Languages,
  Bookmark,
  AlertCircle,
  Sparkles,
  Zap,
} from 'lucide-react';
import { Button, Input, TikTokMark } from './ui';
import type { TikTokPost } from '../lib/discovery';
import {
  draftStorageKey,
  referenceStorageKey,
  topicFromSearch,
  briefForTopic,
  emptyBrief,
  targetCountries,
  parsePartialValue,
  mergePartial,
  type PartialAction,
  targetLanguages,
  writingStyles,
  insightTopics,
  insightLabels,
  selectedSources,
  sourcePayload,
  creationFingerprint,
  parseCreationResult,
  filmingText,
  copyText,
  type Brief,
  type CreationResult,
  type Source,
  type Bilingual,
} from '../lib/creation';
import { ensureCreation } from '../lib/studio';
import { API_SETTINGS_EVENT, apiSettingsHeaders } from 'pb-settings';
import { Header } from './header';

type ResultState = {
  result: CreationResult;
  references: Source[];
  fingerprint: string;
  generatedAt: string;
  edited: boolean;
};
const briefLimits = { audience: 300, useCase: 300, content: 3000, notes: 1000, originalScript: 4000 };
function SectionTitle({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div className="rw-section-title">
      <div>
        <h2>{label}</h2>
      </div>
      {children}
    </div>
  );
}
function SourceCover({ post }: { post: TikTokPost }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [post.thumbnail]);
  return (
    <div className="rw-source-cover">
      {!demo && post.thumbnail && !failed ? (
        <img
          src={'/api/media?url=' + encodeURIComponent(post.thumbnail)}
          alt="参考帖封面"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="rw-cover-placeholder">
          <i />
          <b />
          <span>暂无封面</span>
        </div>
      )}
      <TikTokMark />
    </div>
  );
}
function Editable({
  label,
  value,
  onChange,
  editing,
  compact = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  editing: boolean;
  compact?: boolean;
}) {
  return editing ? (
    <textarea
      className="rw-edit-field"
      aria-label={label}
      value={value}
      maxLength={1800}
      rows={compact ? 2 : 3}
      onChange={(e) => onChange(e.target.value)}
    />
  ) : (
    <p className="rw-content-text">{value}</p>
  );
}
function Pair({
  label,
  value,
  onChange,
  editing,
}: {
  label: string;
  value: Bilingual;
  onChange: (p: Bilingual) => void;
  editing: boolean;
}) {
  return (
    <div className="rw-bilingual">
      <Editable
        label={`${label} · 目标语言`}
        value={value.target}
        editing={editing}
        onChange={(target) => onChange({ ...value, target })}
      />
      <div className="rw-translation">
        <span>中文对照</span>
        <Editable
          label={`${label} · 中文对照`}
          value={value.zh}
          editing={editing}
          onChange={(zh) => onChange({ ...value, zh })}
          compact
        />
      </div>
    </div>
  );
}

export default function RewriteWorkspace() {
  const [brief, setBrief] = useState<Brief>(emptyBrief),
    [references, setReferences] = useState<TikTokPost[]>([]),
    [output, setOutput] = useState<ResultState | null>(null);

  const [ready, setReady] = useState(false),
    [configured, setConfigured] = useState<boolean | null>(null),
    [statusError, setStatusError] = useState(false),
    [checking, setChecking] = useState(false);
  const [loading, setLoading] = useState(false),
    [launchingStudio, setLaunchingStudio] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [saved, setSaved] = useState(false),
    [storageError, setStorageError] = useState(''),
    [returnTo, setReturnTo] = useState('/search');
  const [partial, setPartial] = useState<PartialAction | null>(null),
    [captionTone, setCaptionTone] = useState('美式口语、有网感');
  const [editPlan, setEditPlan] = useState(false),
    [editCopy, setEditCopy] = useState(false),
    [editInsights, setEditInsights] = useState(false),
    [insightsOpen, setInsightsOpen] = useState(false);
  const creationId = useRef<string | undefined>(undefined);
  const draftKey = useRef(draftStorageKey(''));
  const abort = useRef<AbortController | null>(null),
    resultRef = useRef<HTMLElement>(null),
    noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const checkingRequest = useRef<AbortController | null>(null);
  async function checkStatus() {
    if(demo){setConfigured(true);setChecking(false);return;}
    checkingRequest.current?.abort();
    const request = new AbortController();
    checkingRequest.current = request;
    setChecking(true);
    try {
      const r = await fetch('/api/status', {
        headers: apiSettingsHeaders(),
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
      });
      if(live && r.status===401)window.dispatchEvent(new Event('pb-expired'));
      if (!r.ok) throw Error();
      const d = await r.json();
      if (typeof d.creation !== 'boolean') throw Error();
      if (request.signal.aborted) return;
      setConfigured(d.creation);
      setStatusError(false);
    } catch {
      if (!request.signal.aborted) setStatusError(true);
    } finally {
      if (!request.signal.aborted) setChecking(false);
    }
  }

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    const from = qs.get('from');
    if (from?.startsWith('/search?') && from.length < 5000) setReturnTo(from);
    const directTopic = (qs.get('topic') || '').trim().slice(0, 120);
    const modeParam = qs.get('mode');
    const requestedId = qs.get('creation_id') || '';
    creationId.current = /^[a-f0-9-]{36}$/i.test(requestedId) ? requestedId : undefined;
    let incoming = qs.get('script') || '';
    const incomingKey = qs.get('draft');
    if (incomingKey)
      try {
        incoming = sessionStorage.getItem('pb:script:' + incomingKey) || incoming;
      } catch {}
    const scriptParam = incoming.trim().slice(0, 4000);
    const topic = demo?'螺蛳粉':directTopic || topicFromSearch(from),
      refsKey = referenceStorageKey(topic);
    draftKey.current = (demo?'case:'+(qs.get('angle')||'default')+':':'')+draftStorageKey(topic);
    const initial = briefForTopic(topic);
    const angleParam = qs.get('angle'),
      useCaseParam = qs.get('useCase'),
      noteParam = qs.get('note');
    if (angleParam) initial.selectedAngle = angleParam.slice(0, 150);
    if (useCaseParam) initial.useCase = useCaseParam.slice(0, 300);
    if (noteParam) initial.notes = noteParam.slice(0, 1000);
    if (scriptParam) {
      initial.originalScript = scriptParam;
      initial.content = scriptParam.slice(0, 3000);
      if (!initial.useCase) initial.useCase = 'TikTok 美食短视频';
    }
    if(demo){initial.useCase ||= 'TikTok 美区 · 18 秒试吃短片';initial.content='用红油、腐竹和眼镜起雾的试吃反应介绍柳州螺蛳粉。';}
 setBrief(initial);

    function readReferences() {
      try {
        setReferences(topic ? selectedSources(JSON.parse(localStorage.getItem(refsKey) || '[]')) : []);
      } catch {
        setStorageError('浏览器存储不可用，无法载入参考内容。请开启站点存储后返回搜索页选择。');
      }
    }
    readReferences();
    try {
      const data = JSON.parse(localStorage.getItem(draftKey.current) || 'null');
      if (data && typeof data === 'object') {
        if (data.brief && typeof data.brief === 'object') {
          const next = { ...initial };
          for (const k of ['audience', 'useCase', 'content', 'notes', 'originalScript'] as const) {
            if (
              typeof data.brief[k] === 'string' &&
              !(scriptParam && ['content', 'originalScript', 'useCase'].includes(k)) &&
              !(k === 'useCase' && useCaseParam) &&
              !(k === 'notes' && noteParam)
            ) {
              next[k] = data.brief[k].slice(0, briefLimits[k]);
            }
          }
          if (targetCountries.includes(data.brief.country)) next.country = data.brief.country;
          if (Object.hasOwn(targetLanguages, data.brief.language)) next.language = data.brief.language;
          if (writingStyles.includes(data.brief.style)) next.style = data.brief.style;
          if (!angleParam && typeof data.brief.selectedAngle === 'string' && !modeParam)
            next.selectedAngle = data.brief.selectedAngle;
          if (
            data.mode === 'adapt' &&
            next.originalScript &&
            (!next.content || next.content === initial.content)
          )
            next.content = next.originalScript.slice(0, 3000);
          setBrief(next);
        }
        if (
          data.output &&
          Array.isArray(data.output.references) &&
          typeof data.output.fingerprint === 'string'
        ) {
          const result = parseCreationResult(
            data.output.result,
            data.output.references,
            data.output.edited === true,
          );
          setOutput({ ...data.output, result });
        }
      }
    } catch {
      setStorageError('先前草稿无法完整恢复。你可以重新填写需求并生成。');
    }
    if (incomingKey || qs.has('script')) {
      // Defer cleanup until after React's strict-mode effect replay.
      queueMicrotask(() => {
        if (incomingKey)
          try {
            sessionStorage.removeItem('pb:script:' + incomingKey);
          } catch {}
        qs.delete('draft');
        qs.delete('script');
        history.replaceState(null, '', asset('/rewrite?'+qs.toString()));
      });
    }
    setReady(true);
    void checkStatus();
    function sync(e: StorageEvent) {
      if (e.key === refsKey) readReferences();
    }
    const onApiChange = () => {
      void checkStatus();
    };
    window.addEventListener('storage', sync);
    window.addEventListener(API_SETTINGS_EVENT, onApiChange);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(API_SETTINGS_EVENT, onApiChange);
      checkingRequest.current?.abort();
      abort.current?.abort();
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(draftKey.current, JSON.stringify({ brief, output, mode: 'fresh' }));
      setSaved(true);
    } catch {
      setSaved(false);
      setStorageError('草稿未能保存到当前浏览器。离开前请复制需要的内容。');
    }
  }, [brief, output, ready]);

  function showNotice(msg: string) {
    setNotice(msg);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(''), 3500);
  }
  function change<K extends keyof Brief>(key: K, value: Brief[K]) {
    setBrief((b) => ({ ...b, [key]: value }));
  }
  function edit(update: (r: CreationResult) => void) {
    setOutput((previous) => {
      if (!previous) return previous;
      const result = structuredClone(previous.result);
      update(result);
      return { ...previous, result, edited: true };
    });
  }
  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      showNotice(`已复制${label}`);
    } catch {
      showNotice('剪贴板不可用，请选中文字手动复制。');
    }
  }

  function applyHookAlternative(alt: Bilingual) {
    edit((r) => {
      r.filming.hook = { ...alt };
    });
    showNotice('已更新开场文案');
  }

  async function goStudioWithCreation() {
    if (!result || loading || launchingStudio || stale) return;
    setError('');
    setLaunchingStudio(true);
    try {
      const savedCreation = await ensureCreation(
        brief.topic || result.filming.theme.slice(0, 40),
        { brief: effectiveBrief, references, result },
        creationId.current,
      );
      window.location.href=asset((showcase?'/studio/':'/studio')+'?creation_id='+savedCreation.id);
    } catch (e) {
      setError((e as Error).message);
      setLaunchingStudio(false);
    }
  }

  async function generate(e?: React.FormEvent, action?: PartialAction) {
    e?.preventDefault();
    if (loading || launchingStudio || abort.current) return;
    const effectiveBrief: Brief = {
      ...brief,
      originalScript: '',
    };
    if (!effectiveBrief.country || !effectiveBrief.useCase.trim() || !effectiveBrief.content.trim()) {
      setError('请先选择国家或地区，填写使用场景和内容简介。');
      return;
    }
    if (action && (!output || output.fingerprint !== creationFingerprint(effectiveBrief, references))) {
      setError('需求已变化，请先生成与当前需求对应的完整建议。');
      return;
    }
    setError('');
    setLoading(true);
    setPartial(action ?? null);
    const controller = new AbortController();
    abort.current = controller;
    const timeout = setTimeout(() => controller.abort(), 100000);
    const refs = sourcePayload(references),
      fingerprint = creationFingerprint(effectiveBrief, references);
    try {
      if(demo){
 if(action && output){
 const current=action==='hook'?output.result.filming.hook:action==='caption'?output.result.copy.caption:output.result.copy.narration;
 setOutput({...output,result:mergePartial(output.result,action,variant(action,current.target)),edited:true});showNotice('已切换到预写备选句');return;
 }
 const result=cachedDraft(brief.selectedAngle||'',refs);
 setOutput({result,references:refs,fingerprint,generatedAt:snapshot.collectedAt,edited:false});
 setEditPlan(false);setEditCopy(false);setEditInsights(false);resultRef.current?.scrollIntoView({block:'start'});return;
 }
 const r = await fetch('/api/creation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...apiSettingsHeaders() },
        body: JSON.stringify({
          ...effectiveBrief,
          references: refs,
          ...(action && output
            ? {
                action,
                context: {
                  theme: output.result.filming.theme,
                  current:
                    action === 'hook'
                      ? output.result.filming.hook
                      : action === 'humanize'
                        ? output.result.copy.narration
                        : output.result.copy[action],
                  instruction:
                    action === 'caption'
                      ? captionTone
                      : action === 'narration'
                        ? '缩短口播，保留核心意思'
                        : action === 'humanize'
                          ? '按美区 TikTok 真人口语去 AI 翻译腔润色，保留事实与菜名'
                          : '重新生成开头钩子',
                },
              }
            : {}),
        }),
        signal: controller.signal,
      });
      if(live && r.status===401)window.dispatchEvent(new Event('pb-expired'));
      const data = await r.json().catch(() => null);
      if (!data) throw Error('生成服务响应异常，请检查连接后重试。');
      if (!r.ok) throw new Error(data.error || '生成未完成，请重试。');
      if (data.mode !== 'ai') throw new Error('服务未返回 AI 创作结果，未展示替代内容。');
      if (action) {
        if (data.action !== action) throw new Error('局部生成返回的字段不匹配，原稿已保留。');
        const value = parsePartialValue(data.value);
        setOutput((previous) =>
          previous
            ? {
                ...previous,
                result: mergePartial(previous.result, action, value),
                generatedAt: data.generatedAt,
              }
            : previous,
        );
        showNotice('已更新所选内容，其他内容与手动编辑已保留。');
        return;
      }
      const parsed = parseCreationResult(data.result, refs);
      setOutput({
        result: parsed,
        references: refs,
        fingerprint,
        generatedAt: data.generatedAt,
        edited: false,
      });
      setEditPlan(false);
      setEditCopy(false);
      setEditInsights(false);
      setConfigured(true);
      resultRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } catch (e) {
      setError(
        controller.signal.aborted
          ? '请求已超时，旧草稿仍保留。请稍后重试。'
          : e instanceof Error
            ? e instanceof TypeError
              ? '无法连接生成服务，请检查本地服务和网络。'
              : e.message
            : '网络异常，请重试。',
      );
    } finally {
      clearTimeout(timeout);
      setLoading(false);
      setPartial(null);
      abort.current = null;
    }
  }

  const effectiveBrief: Brief = {
    ...brief,
    originalScript: '',
  };
  const stale = !!output && ready && output.fingerprint !== creationFingerprint(effectiveBrief, references);
  const result = stale ? undefined : output?.result;
  const canGenerate = ready && configured !== false && !loading && !launchingStudio;

  return (
    <div className="rewrite-page">
      <Header
        step="rewrite"
        searchHref={returnTo}
        studioHref={
          creationId.current ? '/studio?creation_id=' + encodeURIComponent(creationId.current) : '/studio'
        }
      />
      <main className="rw-layout">
        <aside className="rw-settings" aria-label="创作需求设置">
          <div className="rw-intro">
            <h1>跨文化二创</h1>
            <i aria-hidden="true" />
          </div>
          <form onSubmit={(e) => generate(e)} className="rw-form">
            {brief.topic && (
              <p className="rw-form-note">
                当前主题：<strong>{brief.topic}</strong> · 参考 {references.length}/3
                {brief.selectedAngle ? ` · 切入角：${brief.selectedAngle}` : ''}
              </p>
            )}
            {demo && <p className="rw-form-note">美区英文示例 · 根据所选切入角度读取预写方案。可修改结果与切换备选句。</p>}
            <fieldset disabled={demo || loading || launchingStudio || !ready}>
              <label className="rw-field">
                <span>
                  <i />
                  目标语言
                </span>
                <div className="rw-select">
                  <select
                    value={brief.language}
                    onChange={(e) => change('language', e.target.value as Brief['language'])}
                  >
                    {Object.entries(targetLanguages).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={16} />
                </div>
              </label>
              <label className="rw-field">
                <span>
                  <i />
                  目标国家或地区 <em>*</em>
                </span>
                <div className="rw-select">
                  <select
                    required
                    value={brief.country || '美国'}
                    onChange={(e) => change('country', e.target.value)}
                  >
                    {targetCountries.map((country) => (
                      <option key={country} value={country}>
                        {country}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={16} />
                </div>
                <small>按目标地区调整食材解释和计量单位。</small>
              </label>
              <label className="rw-field">
                <span>
                  目标受众 <small>选填</small>
                </span>
                <Input
                  value={brief.audience}
                  onChange={(e) => change('audience', e.target.value)}
                  maxLength={300}
                  placeholder="如：美国年轻美食爱好者、TikTok 猎奇吃货"
                />
              </label>
              <div className="rw-form-divider">内容需求 </div>
              <label className="rw-field">
                <span>
                  使用场景 <em>*</em>
                </span>
                <Input
                  required
                  value={brief.useCase}
                  onChange={(e) => change('useCase', e.target.value)}
                  maxLength={300}
                  placeholder="如：美食探店、美食文化科普"
                />
              </label>
              <label className="rw-field">
                <span>
                  菜品与核心卖点 <em>*</em>
                </span>
                <textarea
                  required
                  value={brief.content}
                  onChange={(e) => change('content', e.target.value)}
                  rows={4}
                  maxLength={3000}
                  placeholder="写下这道菜最大的视觉/味觉亮点，例如酸笋发酵鲜味、红油拉丝、锅气翻炒。"
                />
                <small className="rw-char-count">{brief.content.length} / 3000</small>
              </label>
              <label className="rw-field">
                <span>
                  补充说明 <small>选填</small>
                </span>
                <textarea
                  value={brief.notes}
                  onChange={(e) => change('notes', e.target.value)}
                  rows={2}
                  maxLength={1000}
                  placeholder="视频时长、已有镜头、特殊要求…"
                />
              </label>
              <div className="rw-field">
                <span>
                  <i />
                  写作风格
                </span>
                <div className="rw-styles" role="group" aria-label="写作风格">
                  {writingStyles.map((style) => (
                    <button
                      key={style}
                      type="button"
                      aria-pressed={brief.style === style}
                      className={brief.style === style ? 'active' : ''}
                      onClick={() => change('style', style)}
                    >
                      {style}
                      {brief.style === style && <Check size={14} />}
                    </button>
                  ))}
                </div>
              </div>
            </fieldset>
              <Button type="submit" className="rw-generate" disabled={!canGenerate}>
                {loading ? <Loader2 className="spin" size={19} /> : <Clapperboard size={19} />}{' '}
                {demo?(output?'还原示例方案':'查看拍摄方案'):loading ? '正在生成方案…' : output ? '重新生成方案' : '生成拍摄方案'}
              </Button>
            <p className="rw-form-note">
              {output && '重新生成将替换整份方案。要保留其他修改，请使用局部生成。'}
            </p>
          </form>
          {configured === false && (
            <div className="rw-config" role="status">
              <b>
                <AlertCircle size={16} />
                AI 尚未配置
              </b>
              <p>{showcase?'体验站尚未配置文本模型，请联系演示者。':'请在右上角配置模型。'}</p>
              <Button variant="ghost" onClick={checkStatus} disabled={checking}>
                {checking ? '检查中…' : '重新检查配置'}
              </Button>
            </div>
          )}
          {statusError && (
            <div className="rw-config" role="status">
              暂未读取到 AI 配置状态。
              <Button variant="ghost" onClick={checkStatus} disabled={checking}>
                重新检查
              </Button>
            </div>
          )}
        </aside>

        <div className="rw-results">
          <div className="rw-workspace-status">
            <span>
              <span className="rw-live-marker" />
              {loading
                ? '正在生成，请稍候'
                : configured === false
                  ? 'AI 未配置 · 可先保存需求'
                  : result
                    ? '拍摄方案已生成'
                    : '等待填写需求'}
            </span>
            <small>
              {ready ? (saved ? '草稿已存于本机' : storageError ? '草稿未保存' : '保存中…') : '载入草稿…'}
            </small>
          </div>
          {storageError && (
            <p className="rw-message" role="status">
              {storageError}
            </p>
          )}
          {error && (
            <p className="rw-message rw-error" role="alert">
              <AlertCircle size={18} />
              {error}
            </p>
          )}
          {stale && (
            <p className="rw-message" role="status">
              需求或参考内容已变化。旧草稿已保存，请重新生成与当前需求对应的新方案。
            </p>
          )}
          {output?.edited && !stale && <p className="rw-edit-note">已手动编辑 · 草稿持续保存</p>}

          {result && !stale && (
            <section className="rw-export-bar" aria-label="进入一键剪辑">
              <div>
                <b>
                  <Sparkles size={16} />
                  拍摄方案已就绪
                </b>
                <p>
                  {showcase?'可导出当前文稿。成片展示固定螺蛳粉案例，不随文稿变化。':brief.language === 'en'
                    ? '剪辑时可直接调整英文口播。'
                    : '成片仅支持英文字幕和口播，进入剪辑后可手动填写英文稿。'}
                </p>
              </div>
              <div className="rw-export-actions">
                {showcase && <Button variant="outline" onClick={()=>{
 const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));link.download='postbridge-script.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
 }}>下载文稿</Button>}
 <Button disabled={launchingStudio || loading || stale} onClick={goStudioWithCreation}>
                  <Zap size={14} />
                  {launchingStudio ? '正在进入…' : showcase?'查看剪辑时间线':'进入剪辑与配音'}
                </Button>
              </div>
            </section>
          )}

          <section ref={resultRef} className="rw-plan" aria-busy={loading} aria-label="建议拍摄内容">
            <SectionTitle label="开场与分镜">
              {result && (
                <div className="rw-tools">
                  <Button
                    variant="ghost"
                    disabled={!result || loading}
                    aria-pressed={editPlan}
                    onClick={() => setEditPlan((v) => !v)}
                  >
                    <Pencil size={14} />
                    {editPlan ? '完成' : '编辑'}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!result}
                    onClick={() => result && copy(filmingText(result), '拍摄建议')}
                  >
                    <Copy size={14} />
                    复制
                  </Button>
                </div>
              )}
            </SectionTitle>
            {result ? (
              <div className="rw-panel rw-plan-body">
                <div className="rw-theme">
                  <small>视频创意与主题</small>
                  <Editable
                    label="视频创意与主题"
                    value={result.filming.theme}
                    editing={editPlan}
                    onChange={(value) =>
                      edit((r) => {
                        r.filming.theme = value;
                      })
                    }
                  />
                </div>
                <div className="rw-block">
                  <h3>开场 3 秒 </h3>
                  <Button
                    variant="ghost"
                    disabled={!canGenerate || stale}
                    onClick={() => generate(undefined, 'hook')}
                  >
                    <RefreshCw size={14} />
                    {demo?'切换开场':'重新生成钩子'}
                  </Button>
                  <Pair
                    label="开头钩子"
                    value={result.filming.hook}
                    editing={editPlan}
                    onChange={(value) =>
                      edit((r) => {
                        r.filming.hook = value;
                      })
                    }
                  />
                </div>
                {result.hookAlternatives && result.hookAlternatives.length > 0 && (
                  <div className="rw-block">
                    <h3>备选开场</h3>
                    <div className="rw-hook-alts">
                      {result.hookAlternatives.map((alt, i) => (
                        <article key={i} className="rw-hook-alt">
                          <p>
                            <b>{alt.target}</b>
                          </p>
                          <small>{alt.zh}</small>
                          <Button variant="outline" onClick={() => applyHookAlternative(alt)}>
                            选用此 Hook
                          </Button>
                        </article>
                      ))}
                    </div>
                  </div>
                )}
                {result.culturalGlossary && result.culturalGlossary.length > 0 && (
                  <div className="rw-block">
                    <h3>食材与文化用语 </h3>
                    <div className="rw-glossary-grid">
                      {result.culturalGlossary.map((g, i) => (
                        <article key={i} className="rw-glossary-card">
                          <span className="rw-badge-preview">{g.badgeText}</span>
                          <b>{g.term}</b>
                          <p>{g.explanation}</p>
                        </article>
                      ))}
                    </div>
                  </div>
                )}
                <div className="rw-block">
                  <h3>建议镜头 </h3>
                  <ol className="rw-shots">
                    {result.filming.shots.map((shot, index) => (
                      <li key={index}>
                        <div className="rw-shot-time">
                          <Film size={15} />
                          <Editable
                            label={`镜头 ${index + 1} 时间`}
                            value={shot.timing}
                            editing={editPlan}
                            compact
                            onChange={(value) =>
                              edit((r) => {
                                r.filming.shots[index].timing = value;
                              })
                            }
                          />
                        </div>
                        <div>
                          <Editable
                            label={`镜头 ${index + 1} 画面`}
                            value={shot.action}
                            editing={editPlan}
                            onChange={(value) =>
                              edit((r) => {
                                r.filming.shots[index].action = value;
                              })
                            }
                          />
                          <div className="rw-shot-audio">
                            <span>声音</span>
                            <Editable
                              label={`镜头 ${index + 1} 声音`}
                              value={shot.audio}
                              editing={editPlan}
                              compact
                              onChange={(value) =>
                                edit((r) => {
                                  r.filming.shots[index].audio = value;
                                })
                              }
                            />
                          </div>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
                <div className="rw-block">
                  <h3>叙事顺序与节奏 </h3>
                  <div className="rw-pacing">
                    <Editable
                      label="叙事顺序与节奏"
                      value={result.filming.pacing}
                      editing={editPlan}
                      onChange={(value) =>
                        edit((r) => {
                          r.filming.pacing = value;
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="rw-panel rw-empty-plan">
                <Clapperboard size={34} />
                <h3>{loading ? '正在整理拍摄方案…' : '从一道菜开始策划'}</h3>
                <p>
                  {loading
                    ? '保留此页面，生成后可逐段修改。'
                    : '填写使用场景和菜品亮点，生成开场、分镜和双语发布文案。'}
                </p>
                {configured === false && <p>{showcase?'请联系演示者配置模型。':'请先在右上角配置模型。'}</p>}
              </div>
            )}
          </section>

          {result && (
            <section className="rw-copy" aria-label="TikTok 内容改写" aria-busy={loading}>
              <SectionTitle label="TikTok 发布文案">
                <div className="rw-tools">
                  <Button
                    variant="ghost"
                    disabled={!result || loading}
                    aria-pressed={editCopy}
                    onClick={() => setEditCopy((v) => !v)}
                  >
                    <Pencil size={14} />
                    {editCopy ? '完成' : '编辑'}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!result}
                    onClick={() => result && copy(copyText(result), '发布文案')}
                  >
                    <Copy size={14} />
                    复制
                  </Button>
                </div>
              </SectionTitle>
              <div className="rw-panel rw-copy-body">
                {(['title', 'narration', 'caption'] as const).map((key, index) => (
                  <div key={key} className="rw-copy-item">
                    <h3>{['视频发布标题', '简短口播文案', 'TikTok Caption'][index]}</h3>
                    {key === 'narration' && (
                      <div className="rw-tools">
                        <Button
                          variant="ghost"
                          disabled={!canGenerate || stale}
                          onClick={() => generate(undefined, 'humanize')}
                        >
                          <Sparkles size={14} />
                          美式母语润色
                        </Button>
                        <Button
                          variant="ghost"
                          disabled={!canGenerate || stale}
                          onClick={() => generate(undefined, 'narration')}
                        >
                          <RefreshCw size={14} />
                          缩短口播
                        </Button>
                      </div>
                    )}
                    {key === 'caption' && (
                      <div className="rw-tools">
                        <Input
                          aria-label="Caption 语气"
                          value={demo?'预写备选句':captionTone} disabled={demo||loading}
                          maxLength={300}
                          onChange={(e) => setCaptionTone(e.target.value)}
                          placeholder="输入语气，如美式口语"
                        />
                        <Button
                          variant="ghost"
                          disabled={!canGenerate || stale || !captionTone.trim()}
                          onClick={() => generate(undefined, 'caption')}
                        >
                          <RefreshCw size={14} />
                          调整语气
                        </Button>
                      </div>
                    )}
                    <Pair
                      label={['发布标题', '口播文案', 'Caption'][index]}
                      value={result.copy[key]}
                      editing={editCopy}
                      onChange={(value) =>
                        edit((r) => {
                          r.copy[key] = value;
                        })
                      }
                    />
                  </div>
                ))}
                <div className="rw-hashtags">
                  <h3>Hashtag</h3>
                  {editCopy ? (
                    <textarea
                      aria-label="Hashtag，以空格分隔"
                      className="rw-edit-field"
                      value={result.copy.hashtags.join(' ')}
                      maxLength={800}
                      onChange={(e) =>
                        edit((r) => {
                          r.copy.hashtags = e.target.value
                            .split(/\s+/)
                            .slice(0, 8)
                            .map((h) => h.slice(0, 100));
                        })
                      }
                    />
                  ) : (
                    <p>{result.copy.hashtags.join(' ')}</p>
                  )}
                </div>
              </div>
              {output && (
                <div className="rw-result-footer">
                  <span>
                    {demo?'静态案例':'AI 生成'} · {output.generatedAt ? new Date(output.generatedAt).toLocaleString('zh-CN') : ''}
                  </span>
                  <Button variant="outline" disabled={!canGenerate} onClick={() => generate()}>
                    <RefreshCw size={14} />
                    重新生成
                  </Button>
                </div>
              )}
            </section>
          )}
        </div>

        <aside className="rw-context" aria-label="仿拍参考与文化要点">
          <section className="rw-panel rw-sources">
            <div className="rw-side-title">
              <h2>
                <i />
                参考视频{' '}
              </h2>
              <b>{references.length}/3</b>
            </div>
            {references.length ? (
              <div className="rw-source-list">
                {references.map((post, index) => (
                  <article key={post.id} className="rw-source">
                    <SourceCover post={post} />
                    <div>
                      <p className="rw-source-author">
                        {post.authorName || post.username || '作者信息未提供'}
                        <span>TikTok</span>
                      </p>
                      <h3>{post.title || '标题未提供'}</h3>
                      <p className="rw-source-summary">
                        {post.summary || '暂无可用摘要。仅能参考现有标题。'}
                      </p>
                      <a href={post.url} target="_blank" rel="noopener noreferrer">
                        参考 {index + 1} · 查看原帖
                        <ExternalLink size={12} />
                      </a>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="rw-no-sources">
                <Bookmark size={25} />
                <p>还没有参考视频</p>
                <small>可选 1–3 条视频，也可以直接创作。</small>
                <Link href={returnTo} className="ui-button ui-button-outline">
                  去搜索页挑参考
                </Link>
              </div>
            )}
            {references.length > 0 && (
              <Link href={returnTo} className="rw-manage-sources">
                返回搜索页管理参考
              </Link>
            )}
          </section>
          <section className="rw-panel rw-insights" aria-label="文化偏好与改写说明" aria-busy={loading}>
            <div className="rw-side-title">
              <h2>
                <i />
                文化改写要点
              </h2>
              <Button variant="ghost" aria-expanded={insightsOpen} onClick={() => setInsightsOpen((v) => !v)}>
                {insightsOpen ? '收起' : '展开详情'}
              </Button>
            </div>
            <div className="rw-insight-intro">
              <div>
                <Languages size={24} />
              </div>
              <p>
                {brief.country} · {targetLanguages[brief.language]}
                <small>
                  {result
                    ? `已生成 ${result.insights.length} 项面向${brief.country}的改写原则。`
                    : `生成后将按${brief.country}受众语境解释表达选择。`}
                </small>
              </p>
            </div>
            {insightsOpen &&
              (result ? (
                <>
                  <div className="rw-insight-tools">
                    <Button
                      variant="ghost"
                      disabled={loading}
                      aria-pressed={editInsights}
                      onClick={() => setEditInsights((v) => !v)}
                    >
                      <Pencil size={14} />
                      {editInsights ? '完成编辑' : '编辑说明'}
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() =>
                        copy(
                          result.insights
                            .map(
                              (i) =>
                                `${insightLabels[i.topic]}（${i.basis === 'reference' ? '参考摘要启发' : 'AI 创作假设'}）\n${i.analysis}\n建议：${i.recommendation}\n${i.evidence.map((e) => `原文：“${e.quote}” ${output?.references.find((r) => r.id === e.sourceId)?.url || ''}`).join('\n')}`,
                            )
                            .join('\n\n') +
                            '\n\n信息边界\n' +
                            result.limitations.join('\n'),
                          '文化分析',
                        )
                      }
                    >
                      <Copy size={14} />
                      复制
                    </Button>
                  </div>
                  <div className="rw-insight-list">
                    {result.insights.map((insight, index) => (
                      <article key={insight.topic}>
                        <h3>
                          <Check size={16} />
                          {insightLabels[insight.topic]}
                        </h3>
                        <span className={`rw-basis ${insight.basis}`}>
                          {insight.basis === 'reference' ? '参考摘要启发' : 'AI 创作假设'}
                        </span>
                        <Editable
                          label={`${insightLabels[insight.topic]}分析`}
                          value={insight.analysis}
                          editing={editInsights}
                          onChange={(value) =>
                            edit((r) => {
                              r.insights[index].analysis = value;
                            })
                          }
                        />
                        <div className="rw-recommendation">
                          <b>创作建议</b>
                          <Editable
                            label={`${insightLabels[insight.topic]}建议`}
                            value={insight.recommendation}
                            editing={editInsights}
                            onChange={(value) =>
                              edit((r) => {
                                r.insights[index].recommendation = value;
                              })
                            }
                          />
                        </div>
                        {insight.evidence.map((e, i) => (
                          <blockquote key={i}>
                            <p>“{e.quote}”</p>
                            <a
                              href={output?.references.find((r) => r.id === e.sourceId)?.url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              标题 / 摘要原文
                              <ExternalLink size={12} />
                            </a>
                          </blockquote>
                        ))}
                      </article>
                    ))}
                  </div>
                  <div className="rw-limitations">
                    <b>
                      <Info size={15} />
                      分析依据
                    </b>
                    <ul>
                      {result.limitations.map((text, i) => (
                        <li key={i}>{text}</li>
                      ))}
                    </ul>
                  </div>
                </>
              ) : (
                <div className="rw-insight-empty">
                  <p>生成后，将逐项解释拍摄与表达的选择：</p>
                  {insightTopics.map((topic) => (
                    <div key={topic}>
                      <span />
                      <b>{insightLabels[topic]}</b>
                    </div>
                  ))}
                  <div className="rw-provenance-key">
                    <span>参考摘要启发</span>
                    <span>AI 创作假设</span>
                  </div>
                  <small>分析将结合所选国家或地区与实际参考信息生成。</small>
                </div>
              ))}
          </section>
        </aside>
      </main>
      <div className="rw-toast" role="status" aria-live="polite">
        {notice && (
          <span>
            <Check size={16} />
            {notice}
          </span>
        )}
      </div>
      {loading && (
        <div className="rw-generating" role="status">
          <Loader2 size={17} className="spin" />
          {partial
            ? `正在${partial === 'humanize' ? '做美式母语去 AI 味润色' : partial === 'hook' ? '更新开头钩子' : partial === 'narration' ? '缩短口播' : '更新 Caption'}…`
            : '正在生成分镜与双语文案…'}
        </div>
      )}
    </div>
  );
}
