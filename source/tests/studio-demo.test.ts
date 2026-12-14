import {test} from 'node:test';
import assert from 'node:assert/strict';
import {importStudioDemo} from '../server/studio-demo';
test('demo copies only curated media, preserves originals and isolates visitor assets',async()=>{
 const writes:any[]=[];const puts:string[]=[];
 const asset={id:'original',name:'licensed.mp4',size:10,type:'video/mp4',duration:12};
 const job={logs:['Real render completed'],plan:{width:1080,height:1920,fps:30,segments:[{assetId:'original',shotId:'one',start:0,end:3,caption:'test'}]},duration:3};
 const db:any={prepare(sql:string){return {bind(...args:any[]){return {sql,args,async first(){if(sql.includes('FROM creations'))return null;if(sql.includes('FROM studio_assets'))return {data:JSON.stringify(asset)};return {data:JSON.stringify(job),updated_at:123};},async run(){writes.push({sql,args});}};} };},async batch(statements:any[]){writes.push(...statements);}};
 const bucket:any={async get(){return {body:new Uint8Array([1])};},async put(key:string){puts.push(key);}};
 const a=await importStudioDemo(db,bucket,'a'.repeat(64)),b=await importStudioDemo(db,bucket,'b'.repeat(64));
 assert.notEqual(a.id,b.id);assert.notEqual(a.plan!.segments[0].assetId,b.plan!.segments[0].assetId);
 assert.equal(a.sample,true);assert.equal(a.references.length,0);assert.equal(puts.length,6);
 assert.ok(puts.every(k=>!k.includes('35632887-a0ae-4c92-b3b0-6237c2f7b738')));
 assert.ok(writes.filter(w=>w.sql.includes('studio_jobs')).every(w=>w.args[5]===123));
});
