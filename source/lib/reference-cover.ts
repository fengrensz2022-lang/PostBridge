import { apiUrl, casePath, workerOrigin } from './mode';
import type { TikTokPost } from './discovery';

export function mediaSrc(url?: string): string {
  if (!url) return '';
  if (/^data:image\/(jpeg|webp|png|gif);base64,/i.test(url)) return url;
  const local=url.match(/^(?:(?:\/PostBridge)?\/case\/)?(covers\/[\w-]+\.jpg)$/);
  if(local) return casePath(local[1]);
  if(url.startsWith(workerOrigin+'/api/media?')) return url;
  if(url.startsWith('/api/media?')) return apiUrl(url);
  return apiUrl('/api/media?url='+encodeURIComponent(url));
}

// Preserve only small copies of actual, decoded covers. CDN signatures expire.
const loaded=new Map<string,string>();
const key='pb:reference-covers:v1';
export function rememberCover(id:string,img:HTMLImageElement){
  if(!img.naturalWidth || !img.naturalHeight)return;
  try {
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,224/Math.max(img.naturalWidth,img.naturalHeight));
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx=canvas.getContext('2d');
    if(!ctx)return;
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    loaded.set(id,canvas.toDataURL('image/jpeg',0.84));
    if(loaded.size>300)loaded.delete(loaded.keys().next().value!);
  }catch{/* The original URL is still usable if canvas access is restricted. */}
}
export function selectedCover(id:string):string|undefined{
  if(loaded.has(id))return loaded.get(id);
  try{
    const data=JSON.parse(sessionStorage.getItem(key)||'{}')[id];
    if(typeof data==='string' && data.startsWith('data:image/jpeg;base64,'))return data;
  }catch{}
}
export function saveReferenceCovers(posts:TikTokPost[]){
  try{
    const copies=Object.fromEntries(posts.slice(0,3).map(p=>[p.id,selectedCover(p.id)]));
    sessionStorage.setItem(key,JSON.stringify(copies));
  }catch{}
}
