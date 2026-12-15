import { apiUrl, asset, casePath } from './mode';
import { buildOneClickPlan, editPlanSchema, stripCjk, StudioError, type Creation, type Asset, type EditPlan } from './studio';
import { localCuts, recutLocal, assembleCuts, type Clip } from './local-cuts';
import { inspect, lengthOf, renderCut, type SourceVideo } from './browser-cut';
import { narrate } from './browser-speech';
import sizes from '../demo-media/luosifen/web-sizes.json';
import original from '../demo-media/luosifen/project.json';

const prefix='pb-portfolio:';
const urls=new Map<string,string>();
const key=(id:string)=>new URL(asset('/__pb_local__/'+id),location.origin).href;
const cache=()=>caches.open('postbridge-clips-v45');
function drop(id:string){
  const url=urls.get(id);
  if(url) URL.revokeObjectURL(url);
  urls.delete(id);
}
async function saveBlob(id:string,data:Blob){
  await (await cache()).put(key(id),new Response(data,{headers:{'Content-Type':data.type}}));
  drop(id);
}
async function media(id:string){
  let url=urls.get(id);
  if(!url){
    const file=await (await cache()).match(key(id));
    if(!file) throw Error('浏览器已清理本地视频，请重新载入素材。');
    url=URL.createObjectURL(await file.blob());
    urls.set(id,url);
  }
  return url;
}
function sample(a:Asset) {
  return a.frame?.startsWith(casePath('')) && /^\d\d\.mp4$/.test(a.name);
}
function sources(c:Creation):SourceVideo[] {
  return (c.assets||[]).map(a=>({id:a.id,title:a.name,src:sample(a)?casePath('clips/'+a.name):urls.get(a.id)!}));
}
// Seeking a remote MP4 can stall if the host ignores Range. Decode complete local blobs.
export async function sampleBlob(path:string,signal:AbortSignal):Promise<Blob>{
  const url=new URL(path,location.origin);
  for(let attempt=0; ;attempt++){
    try{
      const response=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(45000)]),
        cache:attempt?'reload':'default'});
      if(!response.ok || !/^video\/mp4\b/i.test(response.headers.get('Content-Type')||'')){
        if(!attempt && [502,503,504].includes(response.status))continue;
        throw Error('示例视频响应异常（HTTP '+response.status+'）。');
      }
      const blob=await response.blob();
      const size=sizes[url.pathname.split('/').pop() as keyof typeof sizes] || Number(response.headers.get('Content-Length'));
      if(!blob.size || (size && !response.headers.has('Content-Encoding') && size!==blob.size))
        throw new TypeError('示例视频未下载完整。');
      return blob;
    }catch(error){
      signal.throwIfAborted();
      if(!attempt && (error instanceof TypeError || (error instanceof Error && error.name==='TimeoutError')))continue;
      throw Error('无法完整加载 '+url.pathname.split('/').pop()+'，请检查网络后按时间线重新导出。');
    }
  }
}

async function withClips<T>(c:Creation,plan:EditPlan,signal:AbortSignal,run:(clips:SourceVideo[])=>Promise<T>){
  const clips=sources(c);
  const pending=clips.filter(clip=>clip.src?.startsWith(casePath('clips/')) &&
    plan.segments.some(s=>s.assetId===clip.id));
  const temporary:string[]=[];
  const stop=new AbortController();
  async function load(){
    while(pending.length){
      const clip=pending.shift()!;
      const blob=await sampleBlob(clip.src,AbortSignal.any([signal,stop.signal]));
      stop.signal.throwIfAborted();
      clip.src=URL.createObjectURL(blob);
      temporary.push(clip.src);
    }
  }
  try{
    await Promise.all([load(),load(),load()]);
    return await run(clips);
  }finally{
    stop.abort();
    temporary.forEach(url=>URL.revokeObjectURL(url));
  }
}

function store(c:Creation) {
  sessionStorage.setItem(prefix+c.id,JSON.stringify(c));
}
async function show(c:Creation){
  for(const a of c.assets||[]){
    if(!sample(a)) await media(a.id);
  }
  for(const job of c.jobs||[]){
    if(job.status==='completed' && job.kind==='render') {
      job.output=job.bundled && c.luosifenDemo ? casePath('luosifen.mp4')
        : await media(c.id)+(job.output==='#webm'?'#webm':'');
    }
  }
  return {...c,assets:c.assets?.map((a,i)=>({...a,src:sources(c)[i].src}))};
}

let aiCheck:Promise<boolean>|undefined;
let expires=0;
async function status(){
  if(!aiCheck || Date.now()>expires){
    expires=Date.now()+300000;
    aiCheck=fetch(apiUrl('/api/status'),{cache:'no-store',signal:AbortSignal.timeout(8000)})
      .then(async r=>r.ok && !!(await r.json()).creation).catch(()=>false);
  }
  return {renderer:typeof MediaRecorder!=='undefined' && !!HTMLCanvasElement.prototype.captureStream,
    ai:await aiCheck,vision:false,tiktok:false};
}
type Options={match?:boolean;style?:string;music:boolean;script?:string;ai?:boolean;previewOnly?:boolean;voiceover?:EditPlan['voiceover']|null;silent?:boolean};
async function selectPlan(c:Creation,options:Options,signal:AbortSignal) {
  const clips=(c.assets||[]).filter((a):a is Clip=>!!a.duration);
  if(!clips.length)throw Error('请先检测素材。');
  const {script='',music,ai}=options;
  let plan:EditPlan;
  if(!c.recut && options.style!=='tiktok') plan=buildOneClickPlan(c,clips);
  else if(ai) {
    const response=await fetch(apiUrl('/api/direct'),{
      method:'POST',signal,headers:{'Content-Type':'application/json'},
      body:JSON.stringify({topic:c.topic,recut:!!c.recut,script,music,match:options.match,
        storyboard:options.match?c.result?.filming.shots.map(({action,timing,audio})=>({action,timing,audio})):undefined,
        clips:clips.map(a=>({id:a.id,duration:a.duration,description:a.description?.slice(0,650),
          moments:options.match?[]:(a.moments||[]).slice().sort((l,r)=>r.score-l.score).slice(0,24).sort((l,r)=>l.t-r.t)}))})
    });
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'模型编排失败，请关闭 AI 后重试。');
    plan=editPlanSchema.parse(result.plan);
  } else {
    const cuts=c.recut?recutLocal(clips[0],c.topic,script):localCuts(clips,c.topic,script);
    plan=assembleCuts(clips,cuts,{music});
  }
  if(options.silent) plan.segments.forEach(s=>{s.caption='';});
  const text=stripCjk(options.voiceover?.text||plan.segments.map(s=>s.caption).filter(Boolean).join(' '));
  if(options.voiceover && text) plan.voiceover={...options.voiceover,text};
  return plan;
}

async function render(c:Creation,signal:AbortSignal){
  const plan=editPlanSchema.parse(c.plan);
  const canvas=document.createElement('canvas');
  canvas.width=1080;canvas.height=1920;
  const audio=new AudioContext();
  const logs:string[]=[];
  try {
    await audio.resume();
    const vo=plan.voiceover;
    let track:AudioBuffer|undefined;
    if(vo?.text){
      const useSample=!!c.luosifenDemo && !vo.audioId && plan.segments.length===original.plan.segments.length &&
        plan.segments.every((s,i)=>{
          const prev=original.plan.segments[i];
          return prev.start===s.start && prev.end===s.end && prev.speed===s.speed &&
            c.assets?.find(a=>a.id===s.assetId)?.name===prev.assetId;
        });
      const speech=await narrate({text:vo.text,voice:vo.voice||'kokoro:af_heart',rate:vo.rate||'+0%'},signal,useSample);
      track=await audio.decodeAudioData(await speech.data.arrayBuffer());
      logs.push(useSample && vo.text===original.plan.voiceover.text && vo.voice===original.plan.voiceover.voice && vo.rate===original.plan.voiceover.rate
        ? '已混入 V45 随包英文音轨。' : '已混入浏览器合成的 Kokoro 英文口播。');
    }
    const blob=await withClips(c,plan,signal,clips=>
      renderCut(clips,plan.segments,canvas,audio,track,!!plan.music,signal,()=>{}));
    signal.throwIfAborted();
    await saveBlob(c.id,blob);
    logs.push('已按当前时间线在本机合成 '+plan.segments.length+' 个镜头。');
    c.jobs=[{id:crypto.randomUUID(),kind:'render',status:'completed',logs,updatedAt:Date.now(),
      output:blob.type.includes('webm')?'#webm':'',duration:lengthOf(plan.segments),width:1080,height:1920}];
    store(c);
  }finally{void audio.close();}
}

export async function browserStudio(path:string,options:RequestInit,signal:AbortSignal):Promise<any>{
  signal.throwIfAborted();
  if(path==='/status')return status();
  const method=options.method||'GET';
  const body=typeof options.body==='string'?JSON.parse(options.body):{};
  if(path==='/demo/luosifen'){
    const assets=original.clips.map(a=>({...a,id:crypto.randomUUID(),type:'video/mp4',width:360,height:640,size:sizes[a.name as keyof typeof sizes],
      frame:casePath('frames/'+a.name.replace('.mp4','.jpg'))}));
    const segments=original.plan.segments.map(s=>({...s,assetId:assets.find(a=>a.name===s.assetId)!.id}));
    const project:Creation={id:crypto.randomUUID(),topic:'螺蛳粉',references:[],luosifenDemo:true,assets,
      plan:editPlanSchema.parse({...original.plan,segments})};
    store(project);
    try {
      await render(project,signal);
    } catch (error) {
      signal.throwIfAborted();
      // This file is the packaged export of the original 14 cuts only. Never use it for edited timelines.
      project.jobs=[{id:crypto.randomUUID(),kind:'render',status:'completed',bundled:true,
        duration:lengthOf(project.plan!.segments),width:1080,height:1920,updatedAt:Date.now(),
        logs:[error instanceof Error ? error.message : '本机合成未完成。','当前展示随包预生成样片。可编辑镜头后按时间线重新导出。']}];
      store(project);
    }
    return {id:project.id};
  }
  if(path==='/creations' && method==='POST'){
    const c={...body,id:crypto.randomUUID(),assets:[],jobs:[]};
    store(c);return c;
  }
  const [,resource,id,action,aid,task]=path.split('/');
  const raw=resource==='creations' && sessionStorage.getItem(prefix+id);
  if(!raw) throw new StudioError('未找到当前项目。',404);
  const c:Creation=JSON.parse(raw);
  c.assets??=[];
  if(!action && method==='GET')return show(c);
  if(!action && method==='PATCH'){
    Object.assign(c,body,{id});
    store(c);return c;
  }
  if(action==='assets'){
    if(!aid && options.body instanceof Blob) {
      const file=options.body;
      if(!file.size||file.size>200*1024*1024||c.assets.length>=(c.recut?1:20))throw Error('素材数量或文件大小超限。');
      const name=decodeURIComponent(new Headers(options.headers).get('x-file-name')||'video.mp4');
      const a={id:crypto.randomUUID(),name,size:file.size,type:file.type};
      await saveBlob(a.id,file);
      c.assets.push(a);
      store(c);return a;
    }
    const a=c.assets.find(a=>a.id===aid);
    if(!a)throw Error('素材不存在。');
    if(method==='DELETE'){
      drop(aid);await (await cache()).delete(key(aid));
      c.assets=c.assets.filter(a=>a.id!==aid);
      const segments=c.plan?.segments.filter(s=>s.assetId!==aid);
      c.plan=c.plan&&segments?.length?{...c.plan,segments,voiceover:undefined}:undefined;
    } else if(task==='inspect'){
      const src=sample(a)?casePath('clips/'+a.name):await media(aid);
      const clip=await inspect({src,id:aid,title:a.name},0,!!c.recut,signal);
      Object.assign(a,{...clip,size:a.size,type:a.type,...(sample(a)?{frame:a.frame}:{})});
    } else if(method==='PATCH'){
      a.description=body.description;
      a.analysis=body.description?.trim();
      a.analysisSource='manual';
    }
    store(c);return a;
  }
  if(action==='match'){
    c.plan=await selectPlan(c,{match:true,ai:true,style:'tiktok',music:false,voiceover:null},signal);
    store(c);
    return {plan:c.plan};
  }
  if(action==='one-click'||action==='render'){
    for(const a of c.assets) if(!sample(a))await media(a.id);
    c.plan=action==='render'?editPlanSchema.parse(body):await selectPlan(c,body,signal);
    store(c);
    if(!body.previewOnly) await render(c,signal);
    return {plan:c.plan,queued:!body.previewOnly,message:'镜头已编排，可调整后导出。'};
  }
  throw Error('该功能需要本地 V45 服务。');
}
