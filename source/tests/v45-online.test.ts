import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {searchViaSelfHostedTikTok} from '../server/selfhosted-tiktok';
import {mediaSrc} from '../lib/reference-cover';
import {casePath,apiUrl} from '../lib/mode';
import worker from '../server/cloudflare';
import sizes from '../demo-media/luosifen/web-sizes.json';
import {browserStudio} from '../lib/browser-studio';

test('cold start retries once with the same cursor and respects Retry-After',async()=>{
  const calls:string[]=[];
  const result=await searchViaSelfHostedTikTok('https://unit.onrender.com','rice',[],1,async url=>{
    calls.push(String(url));
    if(calls.length===1)return new Response('',{status:503});
    return Response.json({data:[{item:{id:'7100000000000000000',author:{uniqueId:'food'},desc:'rice',
      video:{cover:{url_list:['https://test.tiktokcdn.com/a.jpg']}}}}]});
  });
  assert.ok(result.ok);
  assert.equal(result.posts[0].thumbnail,'https://test.tiktokcdn.com/a.jpg');
  assert.equal(calls.length,2);assert.equal(calls[0],calls[1]);
  let count=0;
  const busy=await searchViaSelfHostedTikTok('https://unit.onrender.com','rice',[],1,async()=>{
    count++;return new Response('',{status:429,headers:{'Retry-After':'60'}});
  });
  assert.ok(!busy.ok);assert.equal(busy.status,429);assert.equal(count,1);
});
test('cover routes keep signed query strings, local files and single proxy paths',()=>{
  const url='https://p16.tiktokcdn.com/a.jpg?x=1&sig=x%2By';
  const proxy='/api/media?url='+encodeURIComponent(url);
  assert.equal(mediaSrc(url),apiUrl(proxy));
  assert.equal(mediaSrc(proxy),apiUrl(proxy));
  assert.equal(mediaSrc('covers/123.jpg'),casePath('covers/123.jpg'));
});
test('real MP4 byte ranges and web sample sizes',async()=>{
  for(const [name,size] of Object.entries(sizes))assert.equal(statSync(name==='luosifen.mp4'?
    'cloudflare/luosifen-web.mp4':'public/case/clips/'+name).size,size);
  const bytes=readFileSync('public/case/clips/01.mp4');
  const env={ASSETS:{fetch:async()=>new Response(bytes,{headers:{'content-type':'video/mp4'}})}} as unknown as Parameters<typeof worker.fetch>[1];
  for(const [range,start,end] of [['bytes=145-500',145,501],['bytes=-48',bytes.length-48,bytes.length]] as const){
    const r=await worker.fetch(new Request('https://site.test/case/clips/01.mp4',{headers:{range}}),env);
    assert.equal(r.status,206);assert.deepEqual(Buffer.from(await r.arrayBuffer()),bytes.subarray(start,end));
  }
});
test('trial opens ten assets and an editable 18s timeline without starting a real-time recording',async()=>{
  const store=new Map<string,string>();
  const previous=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
  const doc=Object.getOwnPropertyDescriptor(globalThis,'document');
  let attempts=0;
  Object.defineProperty(globalThis,'document',{configurable:true,get(){attempts++;throw Error('unexpected recording');}});
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{setItem:(k:string,v:string)=>store.set(k,v),getItem:(k:string)=>store.get(k)}});
  try{
    const signal=new AbortController().signal;
    const {id}=await browserStudio('/demo/luosifen',{method:'POST'},signal);
    const c=await browserStudio('/creations/'+id,{},signal);
    assert.equal(attempts,0);
    const proxy=readFileSync('public/case/luosifen-preview.mp4');
    assert.ok(proxy.length < sizes['luosifen.mp4']);
    assert.ok(proxy.indexOf('moov')>0 && proxy.indexOf('moov')<proxy.indexOf('mdat'));
    assert.equal(c.assets.length,10);assert.equal(c.plan.segments.length,14);
    assert.equal(c.jobs[0].bundled,true);assert.equal(c.jobs[0].output,casePath('luosifen.mp4'));
    assert.ok(Math.abs(c.jobs[0].duration-18)<0.001);
    for(const segment of c.plan.segments){
      const a=c.assets.find((a:{id:string})=>a.id===segment.assetId);
      assert.ok(a.duration>=segment.end);assert.equal(a.src,casePath('clips/'+a.name));
    }
  }finally{
    if(previous)Object.defineProperty(globalThis,'sessionStorage',previous);
    else Reflect.deleteProperty(globalThis,'sessionStorage');
    if(doc)Object.defineProperty(globalThis,'document',doc);
    else Reflect.deleteProperty(globalThis,'document');
  }
});
