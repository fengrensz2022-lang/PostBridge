import type { Clip } from './local-cuts';
import type { EditPlan } from './studio';

export type SourceVideo = { id: string; title: string; src: string; local?: File; error?: boolean };
export type Segment = EditPlan['segments'][number];

function until(video: HTMLVideoElement, event: string, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve,reject)=>{
    const timer = setTimeout(timedOut, event==='seeked'?15000:30000);
    function clean() {
      clearTimeout(timer);
      video.removeEventListener(event,ready);
      video.removeEventListener('error',fail);
      signal.removeEventListener('abort',fail);
    }
    function ready() { clean(); resolve(); }
    function timedOut() { clean(); reject(new Error(event==='seeked'?'定位镜头超时，请重新加载素材。':'视频加载超时，请检查网络后再试。')); }
    function fail() {
      clean();
      reject(signal.aborted ? signal.reason : new Error(video.error?.code===2 ?
        '视频下载中断，请检查网络后重试。':'视频无法解码，请确认浏览器支持 H.264 MP4。'));
    }
    video.addEventListener(event,ready);
    video.addEventListener('error',fail);
    signal.addEventListener('abort',fail);
  });
}

function release(video: HTMLVideoElement) {
  video.pause();
  video.removeAttribute('src');
  video.load();
}

async function openVideo(clip: SourceVideo, signal: AbortSignal) {
  const video=document.createElement('video');
  video.playsInline=true;
  video.preload='auto';
  video.muted=true;
  try {
    const ready=until(video,'loadeddata',signal);
    video.src=clip.src;
    await ready;
    if (!Number.isFinite(video.duration) || video.duration<0.6 || video.duration>600)
      throw new Error('每段视频时长须在 0.6 秒到 10 分钟之间。');
    return video;
  } catch(error) {
    release(video);
    throw error;
  }
}

async function seek(video: HTMLVideoElement, time:number, signal:AbortSignal){
  if (Math.abs(video.currentTime-time)<0.001 && video.readyState>=2) return;
  const ready=until(video,'seeked',signal);
  video.currentTime=time;
  await ready;
}

// Sparse luminance samples keep frame inspection bounded even for long uploads.
export async function inspect(clip:SourceVideo, index:number, recut:boolean, signal:AbortSignal):Promise<Clip>{
  const video=await openVideo(clip,signal);
  try {
    const sample=document.createElement('canvas');
    sample.width=48;
    sample.height=72;
    const ctx=sample.getContext('2d',{willReadFrequently:true})!;
    const moments:NonNullable<Clip['moments']>=[];
    let previous:Uint8ClampedArray|undefined;
    const count=Math.min(recut?48:6,Math.max(3,Math.ceil(video.duration*2)));
    for(let i=0;i<count;i++){
      const t=video.duration*(i+0.5)/count;
      await seek(video,t,signal);
      ctx.drawImage(video,0,0,48,72);
      const pixels=ctx.getImageData(0,0,48,72).data;
      let motion=0, detail=0, light=0;
      for(let k=5;k<pixels.length;k+=4){
        const v=pixels[k];
        light+=v;
        detail+=Math.abs(v-pixels[k-4]);
        if(previous) motion+=Math.abs(v-previous[k]);
      }
      const n=48*72;
      const exposure=Math.max(0,Math.min(1,light/n/48,(255-light/n)/48));
      const score=exposure*(Math.min(1,detail/n/24)+Math.min(1,motion/n/30));
      moments.push({t,score,x:0.5,y:0.5,face:0});
      previous=pixels;
    }
    return {id:clip.id,name:clip.title,frame:sample.toDataURL("image/jpeg",0.8),size:clip.local?.size || 1,
      type:clip.local?.type || 'video/mp4',duration:video.duration,width:video.videoWidth,
      height:video.videoHeight,moments};
  } finally {release(video);}
}

export function lengthOf(segments:Segment[]){
  return segments.reduce((sum,s)=>sum+(s.end-s.start)/(s.speed||1),0);
}

function paint(ctx:CanvasRenderingContext2D,video:HTMLVideoElement,segment:Segment) {
  const {width,height}=ctx.canvas;
  const ratio=Math.max(width/video.videoWidth,height/video.videoHeight)*(segment.zoom || 1);
  const w=video.videoWidth*ratio, h=video.videoHeight*ratio;
  ctx.drawImage(video,(width-w)*(segment.x??0.5),(height-h)*(segment.y??0.5),w,h);
  if(!segment.caption) return;
  ctx.font='bold 58px Arial, sans-serif';
  ctx.textAlign='center';
  ctx.lineWidth=10;
  ctx.lineJoin='round';
  ctx.strokeStyle='#111';
  ctx.fillStyle='#fff';
  const lines:string[]=[];
  for(const word of segment.caption.trim().split(/\s+/)){
    const last=lines.length-1;
    if(last<0 || ctx.measureText(lines[last]+' '+word).width>width*0.85) lines.push(word);
    else lines[last]+=' '+word;
  }
  lines.forEach((line,i)=>{
    const y=height*0.8-(lines.length-i-1)*70;
    ctx.strokeText(line,width/2,y,width*0.9);
    ctx.fillText(line,width/2,y,width*0.9);
  });
}

export async function renderCut(sources:SourceVideo[], segments:Segment[], canvas:HTMLCanvasElement,
  audio:AudioContext, voice:AudioBuffer|undefined, music:boolean, signal:AbortSignal, status:(text:string)=>void) {
  if(typeof MediaRecorder==='undefined' || !canvas.captureStream) throw Error('请在支持视频录制的 Chrome 或 Edge 中打开。');
  const mimeType=['video/mp4;codecs=avc1.42E028,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
  if(!mimeType) throw Error('当前浏览器缺少可用的视频编码器。');
  const videos=new Map<string,HTMLVideoElement>();
  const ctx=canvas.getContext('2d',{alpha:false})!;
  const stream=canvas.captureStream(30);
  const mix=audio.createMediaStreamDestination();
  stream.addTrack(mix.stream.getAudioTracks()[0]);
  const parts:Blob[]=[];
  let recorder:MediaRecorder|undefined;
  try {
    await audio.resume();
    for(const source of sources){
      if(!segments.some(s=>s.assetId===source.id)) continue;
      const video=await openVideo(source,signal);
      videos.set(source.id,video);
      const gain=audio.createGain();
      gain.gain.value=voice?0.13:0.86;
      audio.createMediaElementSource(video).connect(gain).connect(mix);
      video.muted=false;
    }
    for(const [i,s] of segments.entries()){
      const video=videos.get(s.assetId);
      if(!video || !Number.isFinite(s.end-s.start) || s.start<0 || s.end>video.duration+0.002 ||
        s.end-s.start<0.2 || s.end-s.start>30)
        throw Error('请检查第 '+(i+1)+' 镜，选段须在原片内，长度 0.2 至 30 秒。');
    }
    if(lengthOf(segments)>180) throw Error('成片请控制在 3 分钟内。');
    const duration=lengthOf(segments);
    const rate=voice ? Math.max(1,voice.duration/duration) : 1;
    if(rate>1.26) throw Error('口播长 '+voice!.duration.toFixed(1)+' 秒，超过时间线容量，请缩短文稿或延长镜头。');
    let position=0;
    recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:8000000});
    let failed=false;
    const finished=new Promise<void>(resolve=>{
      recorder!.ondataavailable=e=>{ if(e.data.size) parts.push(e.data); };
      recorder!.onerror=()=>{failed=true;};
      recorder!.onstop=()=>resolve();
    });
    for(const [i,s] of segments.entries()){
      signal.throwIfAborted();
      if(failed) throw Error('浏览器编码失败，请缩短素材后重试。');
      const video=videos.get(s.assetId)!;
      await seek(video,s.start,signal);
      video.playbackRate=s.speed || 1;
      status('正在合成 '+(i+1)+' / '+segments.length+' · 请保持页面在前台');
      paint(ctx,video,s);
      if(!i) recorder.start();
      else recorder.resume();
      await video.play();
      const length=(s.end-s.start)/(s.speed||1);
      const now=audio.currentTime;
      // Resume narration at the timeline position after each source seek.
      if(voice && position*rate<voice.duration){
        const line=audio.createBufferSource();
        line.buffer=voice;
        line.playbackRate.value=rate;
        line.connect(mix);
        line.start(now,position*rate,length*rate);
        line.stop(now+length);
      }
      if(music) {
        for(let beat=Math.ceil(position*2);beat<(position+length)*2;beat++){
          const tone=audio.createOscillator(), envelope=audio.createGain();
          const time=now+beat/2-position;
          tone.frequency.value=[110,220,165,247,98,196,147,220][beat%8];
          envelope.gain.setValueAtTime(0,time);
          envelope.gain.linearRampToValueAtTime(voice?0.043:0.075,time+.009);
          envelope.gain.exponentialRampToValueAtTime(.0001,time+.22);
          tone.connect(envelope).connect(mix);
          tone.start(time);tone.stop(time+.23);
        }
      }
      position+=length;
      const deadline=performance.now()+15000+(s.end-s.start)*1000;
      while(!video.ended && video.currentTime<s.end){
        signal.throwIfAborted();
        if(document.hidden || performance.now()>deadline || video.error || failed)
          throw Error('合成中断，请保持页面在前台，按时间线重新导出。');
        paint(ctx,video,s);
        await new Promise(requestAnimationFrame);
      }
      video.pause();
      if(i+1<segments.length) recorder.pause();
    }
    recorder.stop();
    await finished;
    if(failed || !parts.length) throw Error('未能写入视频，请重试。');
    return new Blob(parts,{type:recorder.mimeType.split(';')[0]});
  } finally {
    if(recorder && recorder.state!=='inactive') recorder.stop();
    stream.getTracks().forEach(t=>t.stop());
    videos.forEach(release);
  }
}
