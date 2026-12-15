import { liveRequest, type Settings } from './live';
import sizes from '../demo-media/luosifen/web-sizes.json';
type Binding = Settings & { ASSETS: { fetch(req: Request): Promise<Response> } };
// The assets binding can return a full 200 for a video seek. Stream just the requested bytes.
async function videoRange(req:Request,env:Binding,range:RegExpMatchArray) {
  const response=await env.ASSETS.fetch(req);
  const file=new URL(req.url).pathname.split('/').pop()!;
  // Streaming asset responses may omit Content-Length.
  const size=Number(response.headers.get('Content-Length')) || sizes[file as keyof typeof sizes];
  if(response.status!==200 || !response.body || !size || response.headers.has('Content-Encoding') ||
     !response.headers.get('Content-Type')?.startsWith('video/mp4'))return response;
  const start=range[1]?Number(range[1]):Math.max(0,size-Number(range[2]));
  const end=range[1] && range[2]?Math.min(size-1,Number(range[2])):size-1;
  if(start>end || start>=size){
    await response.body.cancel();
    return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
  }
  const headers=new Headers(response.headers);
  headers.set('Accept-Ranges','bytes');
  headers.set('Content-Range','bytes '+start+'-'+end+'/'+size);
  headers.set('Content-Length',String(end-start+1));
  const reader=response.body.getReader();
  let offset=0;
  const stream=new ReadableStream<Uint8Array>({
    async pull(controller){
      while(offset<=end){
        const {done,value}=await reader.read();
        if(done){controller.error(Error('Incomplete video'));return;}
        const from=offset;
        offset+=value.byteLength;
        if(offset<=start)continue;
        controller.enqueue(value.subarray(Math.max(0,start-from),end+1-from));
        if(offset>end){controller.close();await reader.cancel();}
        return;
      }
    },
    cancel(reason){return reader.cancel(reason);}
  });
  return new Response(stream,{status:206,headers});
}
export default {
  async fetch(req: Request, env: Binding) {
    if (new URL(req.url).pathname.startsWith('/api/')) return liveRequest(req, env);
    const range=req.headers.get('Range')?.match(/^bytes=(\d*)-(\d*)$/);
    if(req.method==='GET' && range && (range[1]||range[2]) && !req.headers.has('If-Range') &&
       /^\/case\/(?:clips\/\d{2}|luosifen)\.mp4$/.test(new URL(req.url).pathname))
      return videoRange(req,env,range);
    return env.ASSETS.fetch(req);
  },
  async scheduled(_event: unknown, env: Binding) {
    await env.DB.prepare('DELETE FROM pb_quota WHERE expires_at < ?')
      .bind(Math.floor(Date.now() / 1000))
      .run();
    await env.DB.prepare('DELETE FROM metrics WHERE collected_at < ?')
      .bind(Date.now() - 7 * 86400000)
      .run();
  },
};
