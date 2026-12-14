// The model is downloaded only for a custom script. Speech never leaves this worker.
import { KokoroTTS, env } from './vendor/kokoro.web.js';
env.wasmPaths = new URL('./', self.location.href).href;
let model;
async function generate({text,voice,rate}) {
  model ??= await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {dtype:'q8',device:'wasm'});
  const chunks=[];
  let sentence='';
  for(const word of text.split(/\s+/)){
    if (sentence.length+word.length>220 && sentence){chunks.push(sentence); sentence='';}
    sentence+=(sentence?' ':'')+word;
  }
  if(sentence) chunks.push(sentence);
  const waves=[];
  for (const line of chunks) {
    const audio=await model.generate(line,{voice:voice.split(':')[1],speed:1+parseFloat(rate)/100});
    waves.push(audio.audio);
  }
  const count=waves.reduce((n,pcm)=>n+pcm.length,0);
  if(!count) throw Error('No speech');
  const bytes=new ArrayBuffer(44+2*count), view=new DataView(bytes);
  function tag(pos,s){for(let j=0;j<s.length;j++)view.setUint8(pos+j,s.charCodeAt(j));}
  tag(0,'RIFF');view.setUint32(4,36+2*count,true);tag(8,'WAVEfmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,24000,true);view.setUint32(28,48000,true);
  view.setUint16(32,2,true);view.setUint16(34,16,true);
  tag(36,'data');view.setUint32(40,2*count,true);
  let offset=44;
  for(const pcm of waves)for(const s of pcm){
    view.setInt16(offset,Math.max(-1,Math.min(1,s))*32767,true);offset+=2;
  }
  self.postMessage({bytes,seconds:count/24000},[bytes]);
}
self.onmessage=e=>generate(e.data).catch(()=>self.postMessage({error:true}));
