import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAPI } from '../server/api';
import { extractSelfHostedItems, isAllowedSelfHostedUrl, searchViaSelfHostedTikTok } from '../server/selfhosted-tiktok';

const base='https://provider.example.test';
const item=(i:number)=>({id:String(7100000000000000000n+BigInt(i)),author:{uniqueId:'author'},desc:'test '+i,stats:{playCount:i}});
const id=(i:number)=>item(i).id;
const items=(offset:number,n:number)=>Array.from({length:n},(_,i)=>item(i+offset));
test('reject repository URLs and honor explicit next cursor over echoed request offsets',()=>{
  for(const url of ['https://github.com/org/repo','https://raw.githubusercontent.com/org/repo','https://example-user@example.org/','http://public.example.org'])assert.equal(isAllowedSelfHostedUrl(url),null);
  assert.equal(extractSelfHostedItems({data:{offset:0,next_cursor:'40',has_more:'true'}}).nextCursor,'40');
  assert.equal(extractSelfHostedItems({data:{offset:10,has_more:1}}).nextCursor,null);
  assert.equal(extractSelfHostedItems({data:{cursor:'90',has_more:'false'}}).hasMore,false);
});
test('a fully repeated page and invalid raw IDs must not cap a search at 35',async()=>{
  const seen:string[]=[];
  const result=await searchViaSelfHostedTikTok(base,'rice',[],100,async input=>{
    const u=new URL(String(input));
    if(!u.pathname.includes('general'))return Response.json({itemList:[],hasMore:false});
    const offset=u.searchParams.get('offset')!;
    seen.push(offset);
    if(offset!=='0')assert.equal(u.searchParams.get('searchId'),'first');
    const i=Number(offset)/30;
    const rows=[items(0,25),items(25,10),items(25,10),items(35,20),items(55,20),items(75,15),items(90,10)][i];
    return Response.json({status_code:203,data:[{item:{id:id(101+i)}},...rows.map(item=>({item}))],
      cursor:String((i+1)*30),has_more:1,log_pb:{impr_id:i?'later':'first'}});
  });
  assert.ok(result.ok);
  assert.equal(result.posts.length,100);
  assert.equal(new Set(result.posts.map(p=>p.url)).size,100);
  assert.equal(result.posts[0].viewCount,0);
  assert.equal(result.posts.at(-1)?.viewCount,99);
  assert.deepEqual(seen,['0','30','60','90','120','150','180']);
});
test('a cursor cycle ends that chain and another term can fill the gap',async()=>{
  let calls=0;
  const r=await searchViaSelfHostedTikTok(base,'one',['two'],20,async url=>{
    assert.ok(++calls<9);
    const u=new URL(String(url));
    if(!u.pathname.endsWith('general'))return Response.json({});
    if(u.searchParams.get('keyword')==='two')return Response.json({data:items(10,10),has_more:false});
    return Response.json({data:items(0,10),cursor:u.searchParams.get('offset')==='0'?10:0,has_more:true,log_pb:{impr_id:'id'}});
  });
  assert.ok(r.ok);assert.equal(r.posts.length,20);
});
test('supplement stays on the same service, removes old IDs and never calls Tavily',async()=>{
  let batch=0, other=0;
  const api=createAPI({fetcher:async url=>{
    if(!String(url).startsWith(base+'/tiktok/')){other++;throw Error('wrong source');}
    if(!String(url).includes('general'))return Response.json({});
    return Response.json({data:batch?items(25,75):items(0,35),has_more:false});
  }});
  const search=async(supplement=false)=>await (await api(new Request('https://local/api/search',{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({platform:'TikTok',keyword:'rice',terms:[],limit:100,supplement})
  }),{TIKTOK_API_URL:base,TAVILY_API_KEY:'test'})).json();
  assert.equal((await search()).posts.length,35);
  batch++;
  const next=await search(true);
  assert.equal(next.diagnostics.strategy,'selfhosted');
  assert.equal(next.posts.length,65);
  assert.equal(next.posts[0].id,'TikTok:'+id(35));
  assert.equal((await search()).cached,false);
  assert.equal(other,0);
});
