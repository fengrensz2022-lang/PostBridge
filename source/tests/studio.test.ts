import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMetrics,dailyGrowth} from '../server/metrics';
import {validatePlan} from '../server/studio-agent';
const url='https://www.tiktok.com/@cook/video/7645687233692978450';
test('metrics only use matching video identity',()=>{assert.equal(parseMetrics('<script id="SIGI_STATE">'+JSON.stringify({ItemModule:{'7645687233692978450':{id:'999',stats:{playCount:999999}}}})+'</script>',url),null);assert.equal(parseMetrics('<script id="SIGI_STATE">'+JSON.stringify({ItemModule:{'7645687233692978450':{id:'7645687233692978450',stats:{playCount:123}}}})+'</script>',url)?.views,123);});
test('missing history is unknown, never zero',()=>assert.equal(dailyGrowth([{collectedAt:100000000,views:100,source:'test'}],100000000),null));
test('growth uses real 24h samples',()=>assert.equal(dailyGrowth([{collectedAt:100000000,views:180,source:'test'},{collectedAt:13600000,views:100,source:'test'}],100000000)?.value,80));
test('stale snapshots cannot claim recent growth',()=>assert.equal(dailyGrowth([{collectedAt:100000000,views:180,source:'test'},{collectedAt:13600000,views:100,source:'test'}],110000000),null));
const asset={id:'c7848c6f-c072-45e2-9b2b-614f2e15bbc6',name:'test',type:'video/mp4',size:1,duration:8};
const plan={width:1080,height:1920,fps:30,segments:[{assetId:asset.id,shotId:'1',start:0,end:3,caption:'test'}]};
test('render plan requires actual known asset',()=>assert.throws(()=>validatePlan(plan,[])));
test('render plan validates trim against probed duration',()=>{assert.equal(validatePlan(plan,[asset]).segments.length,1);assert.throws(()=>validatePlan({...plan,segments:[{...plan.segments[0],end:9}]},[asset]));});

test('AI request uses Worker-compatible redirect mode and server credentials',async()=>{
 const {modelJSON}=await import('../server/studio-agent');const {z}=await import('zod');let called=false;
 const fetcher=async (url:unknown,init?:RequestInit)=>{called=true;assert.equal(url,'https://api.deepseek.com/chat/completions');assert.equal(init?.redirect,'manual');assert.equal((init?.headers as Record<string,string>).Authorization,'Bearer test-only-key');return Response.json({choices:[{finish_reason:'stop',message:{content:'{"ok":true}'}}]});};
 const out=await modelJSON({AI_API_KEY:'test-only-key',AI_BASE_URL:'https://api.deepseek.com',AI_MODEL:'deepseek-flash'},'test',{},z.object({ok:z.boolean()}),fetcher as typeof fetch);assert.deepEqual(out,{ok:true});assert.ok(called);
});
test('creation retries an identical write once after transient D1 internal error',async()=>{const {saveCreation}=await import('../server/studio-store');let tries=0;const db={prepare:()=>({bind:()=>({run:async()=>{if(++tries===1)throw Error('D1_ERROR: internal error');}})})};await saveCreation(db as any,{id:asset.id,topic:'test',references:[]},'owner');assert.equal(tries,2);});
