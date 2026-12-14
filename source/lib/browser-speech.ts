import { asset,casePath } from './mode';
import project from '../demo-media/luosifen/project.json';

type Speech={text:string;voice:string;rate:string};
let worker:Worker|undefined;
let last:{key:string;data:Blob;seconds:number;url:string;id:string}|undefined;
export async function narrate(input:Speech,signal:AbortSignal,bundled=false) {
  signal.throwIfAborted();
  const {text,voice,rate}=input;
  const original=project.plan.voiceover;
  const demo=bundled && original.text===text && original.voice===voice && original.rate===rate;
  const key=JSON.stringify([text,voice,rate,demo]);
  if(last?.key===key) return last;
  if(!text.trim() || text.length>2400 || !/^kokoro:(af_heart|af_bella|am_michael|bf_emma)$/.test(voice))
    throw Error('请选择 Kokoro 音色并填写有效的英文稿。');
  let data:Blob,seconds:number;
  if(demo) {
    const response=await fetch(casePath('timed.wav'),{signal});
    if(!response.ok) throw Error('无法读取示例口播。');
    data=await response.blob();seconds=18;
  } else {
    const sound=await new Promise<{bytes:ArrayBuffer;seconds:number}>((resolve,reject)=>{
      const engine=worker??=new Worker(asset('/speech.js'),{type:'module'});
      function clean(){
        engine.onmessage=null;engine.onerror=null;
        signal.removeEventListener('abort',fail);
      }
      function fail(){
        clean();engine.terminate();worker=undefined;
        reject(Error('英文语音合成未完成。请确认能加载 Hugging Face 模型，或关闭英文口播后导出。'));
      }
      engine.onerror=fail;
      engine.onmessage=e=>{ if(e.data.error) return fail();clean();resolve(e.data); };
      signal.addEventListener('abort',fail,{once:true});
      engine.postMessage({text,voice,rate});
    });
    data=new Blob([sound.bytes],{type:'audio/wav'});seconds=sound.seconds;
  }
  if(last) URL.revokeObjectURL(last.url);
  last={key,id:crypto.randomUUID(),data,seconds,url:URL.createObjectURL(data)};
  return last;
}
export async function audition(input:Speech,signal:AbortSignal) {
  const result=await narrate(input,signal);
  return Response.json({ok:true,id:result.id,audioUrl:result.url,durationSec:+result.seconds.toFixed(2),voice:input.voice,engine:'kokoro-82m'});
}
