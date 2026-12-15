import test from 'node:test';
import assert from 'node:assert/strict';
import {createAPI} from '../server/api';
import {creationConfigured} from '../server/creation';
import {creationFingerprint,emptyBrief,parseCreationRequest,parseCreationResult,selectedSources,sourcePayload,filmingText,copyText,insightTopics,type CreationResult} from '../lib/creation';
import type {TikTokPost} from '../lib/discovery';

// Isolated test fixtures only. No simulated posts or model outputs enter the UI or production API.
const post:TikTokPost={id:'TikTok:1234567890',url:'https://www.tiktok.com/@fixture/video/1234567890',title:'Fixture noodle tasting',summary:'A test-only excerpt about noodle preparation.',score:1,language:'en',region:'unknown',metadataStatus:'unavailable',fetchedAt:'2026-11-27T00:00:00Z'};
const requestBody={...emptyBrief,audience:'英国初次接触中国米粉的大学生',useCase:'饮食文化介绍',content:'我想介绍一碗自制米粉。',notes:'30 秒',references:sourcePayload([post])};
const env={AI_API_KEY:'test-only-secret',AI_BASE_URL:'https://model.example.test/v1/',AI_MODEL:'fixture-model'};
const request=(body:unknown=requestBody)=>new Request('https://postbridge.example/api/creation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
function fixture():CreationResult{return {
  filming:{theme:'测试用拍摄主题',hook:{target:'Test hook',zh:'测试开场'},shots:Array.from({length:3},(_,i)=>({timing:`${i*10}–${i*10+10}s`,action:'测试镜头建议',audio:'测试声音建议'})),pacing:'测试叙事顺序'},
  copy:{title:{target:'Fixture title',zh:'测试标题'},narration:{target:'Fixture narration',zh:'测试口播'},caption:{target:'Fixture caption',zh:'测试文案'},hashtags:['#fixture','#test']},
  insights:insightTopics.map((topic,i)=>({topic,analysis:'这是隔离测试使用的分析，不是实际生成结果。',recommendation:'测试建议',basis:i===0?'reference':'inference',evidence:i===0?[{sourceId:post.id,quote:'Fixture noodle tasting'}]:[]})),sourceMethods:[{sourceId:post.id,quote:'Fixture noodle tasting',technique:'试吃表达',application:'用试吃开头介绍米粉',target:'hook'}],limitations:['仅依据用户需求和标题摘要，未分析完整视频或评论。']
};}
const response=(value:unknown)=>Response.json({choices:[{message:{content:JSON.stringify(value)},finish_reason:'stop'}]});

test('创作接口无模型配置返回 503，不请求搜索、不使用模板、不泄露环境变量',async()=>{
  let calls=0;const api=createAPI({fetcher:(async()=>{calls++;throw Error('should not call');}) as typeof fetch});
  const r=await api(request(),{TAVILY_API_KEY:'search-secret'});assert.equal(r.status,503);const d=await r.json();assert.match(d.error,/AI_API_KEY/);assert.equal(d.result,undefined);assert.equal(d.mode,undefined);assert.equal(calls,0);
  const status=await(await api(new Request('https://postbridge.example/api/status'),env)).json();assert.equal(status.creation,true);assert.ok(!JSON.stringify(status).includes(env.AI_API_KEY));
});
test('生成结构化拍摄、双语文案与六项文化分析，只发送真实选中摘要，无 Tavily 调用',async()=>{
  let calls=0;const api=createAPI({fetcher:(async(url,init)=>{
    calls++;assert.equal(init?.redirect,'manual');assert.equal(url,'https://model.example.test/v1/chat/completions');assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer test-only-secret');
    const b=JSON.parse(init?.body as string);assert.equal(b.response_format.type,'json_object');assert.equal(b.model,env.AI_MODEL);assert.match(b.messages[0].content,/不得声称看过视频/);assert.match(b.messages[0].content,/不能用语言代替文化背景/);
    const input=JSON.parse(b.messages[1].content);assert.equal(input.audience,requestBody.audience);assert.deepEqual(input.references,sourcePayload([post]));assert.equal(input.references[0].thumbnail,undefined);
    return response(fixture());
  }) as typeof fetch});
  const r=await api(request(),env);assert.equal(r.status,200);const d=await r.json();assert.equal(calls,1);assert.equal(d.mode,'ai');assert.equal(d.result.insights.length,6);assert.equal(d.result.filming.shots.length,3);assert.ok(Number.isFinite(Date.parse(d.generatedAt)));
});
test('不把标题摘要之外的虚构引文、未知来源或推断伪装成证据',()=>{
  for(const mutate of [(r:CreationResult)=>{r.insights[0].evidence[0].quote='not in the source';},(r:CreationResult)=>{r.insights[0].evidence[0].sourceId='unknown';},(r:CreationResult)=>{r.insights[0].evidence=[];},(r:CreationResult)=>{r.insights[0].basis='inference';}]){
    const r=fixture();mutate(r);assert.throws(()=>parseCreationResult(r,sourcePayload([post])),/依据无法核对/);
  }
});
test('未选参考可以创作，但不能返回引用依据',()=>{
  const input=parseCreationRequest({...requestBody,references:[]});assert.equal(input.references.length,0);
  assert.throws(()=>parseCreationResult(fixture(),[]));const r=fixture();r.insights[0].basis='inference';r.insights[0].evidence=[];r.sourceMethods=[];assert.equal(parseCreationResult(r,[]).insights.length,6);
});
test('输入校验覆盖语言、受众、数量、冒牌域名、主页、重复视频与大文本',()=>{
  for(const body of [{...requestBody,language:'xx'},{...requestBody,country:undefined,audience:''},{...requestBody,content:'文'.repeat(3001)},{...requestBody,references:[post,post,post,post]},{...requestBody,references:[post,{...post,url:'https://m.tiktok.com/@other/video/1234567890?utm_source=test'}]},{...requestBody,references:[{...post,url:'https://tiktok.com.evil.test/@fixture/video/1234567890'}]},{...requestBody,references:[{...post,url:'https://www.tiktok.com/@fixture'}]}])assert.throws(()=>parseCreationRequest(body));
  for(const language of ['en','es','fr','ja'])assert.equal(parseCreationRequest({...requestBody,language}).language,language);
});
test('无效 AI JSON、截断、缺少模块或六项分析均返回 502，不返回半成品',async()=>{
  for(const value of [{}, {...fixture(),insights:fixture().insights.slice(0,5)}, {...fixture(),copy:null}]){
    const api=createAPI({fetcher:(async()=>response(value)) as typeof fetch});const r=await api(request(),env);assert.equal(r.status,502);assert.equal((await r.json()).result,undefined);
  }
  const api=createAPI({fetcher:(async()=>Response.json({choices:[{message:{content:'```json {} ```'},finish_reason:'length'}]})) as typeof fetch});assert.equal((await api(request(),env)).status,502);
});
test('上游失败与网络超时明确报错、不自动重试耗费额度',async()=>{
  for(const [code,expected] of [[401,502],[429,429],[500,502]]){let calls=0;const api=createAPI({fetcher:(async()=>{calls++;return new Response('',{status:code});}) as typeof fetch});assert.equal((await api(request(),env)).status,expected);assert.equal(calls,1);}
  const api=createAPI({fetcher:(async()=>{throw new Error('test-secret should not appear');}) as typeof fetch});const r=await api(request(),env);assert.equal(r.status,504);assert.ok(!(await r.text()).includes('test-secret'));
});
test('HTTPS 服务端配置、同源保护和生成频率限制',async()=>{
  for(const AI_BASE_URL of ['http://example.test','https://user:secret@example.test/v1','https://example.test/v1?secret=bad'])assert.equal(creationConfigured({...env,AI_BASE_URL}),false);
  const api=createAPI({fetcher:(async()=>response(fixture())) as typeof fetch});const cross=request();cross.headers.set('origin','https://other.example');assert.equal((await api(cross,env)).status,403);
  for(let i=0;i<5;i++)assert.equal((await api(request(),env)).status,200);assert.equal((await api(request(),env)).status,429);
});
test('复用收藏数据，最多三条、去重、保留缺失封面作者的真实链接',()=>{
  const posts=selectedSources([null,post,{...post,id:'duplicate'},...Array.from({length:4},(_,i)=>({...post,id:`TikTok:${i+22}`,url:`https://tiktok.com/@fixture/video/${i+22}`}))]);
  assert.equal(posts.length,3);assert.equal(posts[0].thumbnail,undefined);assert.equal(posts[0].authorName,undefined);assert.equal(posts[0].url,post.url);
  const a=creationFingerprint(requestBody,[post]);assert.notEqual(a,creationFingerprint({...requestBody,audience:'法国初次体验者'},[post]));assert.notEqual(a,creationFingerprint(requestBody,[]));assert.equal(sourcePayload(posts).length,3);
});
test('复制文本包含拍摄结构、目标语言与中文对照',()=>{
  const r=fixture();assert.match(filmingText(r),/建议拍摄镜头/);assert.match(filmingText(r),/Test hook/);assert.match(filmingText(r),/测试开场/);assert.match(copyText(r),/Fixture caption/);assert.match(copyText(r),/中文：测试文案/);assert.match(copyText(r),/#fixture/);
});

test('国家选择独立于语言，旧草稿兼容并移除字幕及细节字段',()=>{
  assert.equal(parseCreationRequest({...requestBody,country:'法国',audience:'',language:'en'}).country,'法国');
  assert.throws(()=>parseCreationRequest({...requestBody,country:'invalid'}));
  const old={...fixture(),filming:{...fixture().filming,subtitles:[],details:[]}};
  const parsed=parseCreationResult(old,sourcePayload([post]));
  assert.equal('subtitles' in parsed.filming,false);assert.equal('details' in parsed.filming,false);
  assert.doesNotMatch(filmingText(parsed),/屏幕字幕|展示的细节/);
});

test('三种局部生成仅请求双语字段，携带当前编辑和国家，不重新生成整篇',async()=>{
  for(const action of ['hook','narration','caption']){
    const api=createAPI({fetcher:(async(_url,init)=>{
      const b=JSON.parse(init?.body as string),input=JSON.parse(b.messages[1].content);
      assert.equal(input.action,action);assert.equal(input.country,'法国');
      assert.equal(input.context.current.target,'My edited text');assert.equal(b.max_tokens,1600);
      assert.match(b.messages[0].content,/仅返回/);assert.match(b.messages[0].content,/防御性写作/);
      return response({target:'New',zh:'新'});
    }) as typeof fetch});
    const r=await api(request({...requestBody,country:'法国',action,context:{theme:'已有主题',current:{target:'My edited text',zh:'我编辑的文本'},instruction:'自然亲切'}}),env);
    assert.equal(r.status,200);const d=await r.json();assert.equal(d.action,action);assert.equal(d.value.target,'New');assert.equal(d.result,undefined);
  }
});

test('局部合并精确保留其他手动编辑；无效字段和不完整响应被拒绝',async()=>{
  const {mergePartial}=await import('../lib/creation');
  for(const action of ['hook','narration','caption'] as const){
    const original=fixture();original.filming.shots[0].action='用户已编辑镜头';original.insights[0].analysis='用户文化说明';
    const next=mergePartial(original,action,{target:'New',zh:'新'});
    assert.equal(original.filming.hook.target,'Test hook');
    assert.deepEqual(next.filming.shots,original.filming.shots);assert.deepEqual(next.insights,original.insights);assert.deepEqual(next.copy.title,original.copy.title);
    if(action!=='hook')assert.deepEqual(next.filming,original.filming);
    if(action!=='caption')assert.deepEqual(next.copy.caption,original.copy.caption);
    if(action!=='narration')assert.deepEqual(next.copy.narration,original.copy.narration);
  }
  const api=createAPI({fetcher:(async()=>response({target:'Only one language'})) as typeof fetch});
  const body={...requestBody,action:'hook',context:{theme:'主题',current:{target:'Current',zh:'当前'},instruction:''}};
  assert.equal((await api(request(body),env)).status,502);
  assert.equal((await api(request({...body,action:'everything'}),env)).status,400);
});

test('口播没有实际缩短时保留原稿并明确报错',async()=>{
  const current={target:'Original narration',zh:'原来的口播'};
  const api=createAPI({fetcher:(async()=>response(current)) as typeof fetch});
  const r=await api(request({...requestBody,action:'narration',context:{theme:'主题',current,instruction:''}}),env);
  assert.equal(r.status,502);assert.match((await r.json()).error,/未有效缩短/);
});


test('搜索主题隔离草稿与收藏，螺蛳粉不恢复火锅或无主题旧草稿',async()=>{
  const {draftStorageKey,referenceStorageKey,topicFromSearch,briefForTopic,CREATION_STORAGE,REFERENCE_STORAGE}=await import('../lib/creation');
  assert.equal(topicFromSearch('/search?q=%E8%9E%BA%E8%9B%B3%E7%B2%89&mode=text'),'螺蛳粉');
  assert.notEqual(draftStorageKey('螺蛳粉'),draftStorageKey('火锅'));
  assert.notEqual(referenceStorageKey('螺蛳粉'),referenceStorageKey('火锅'));
  assert.notEqual(draftStorageKey('螺蛳粉'),CREATION_STORAGE);
  assert.notEqual(referenceStorageKey('螺蛳粉'),REFERENCE_STORAGE);
  assert.equal(draftStorageKey(' Luosifen '),draftStorageKey('luosifen'));
  const brief=briefForTopic('螺蛳粉');assert.equal(brief.topic,'螺蛳粉');assert.match(brief.content,/螺蛳粉/);assert.equal(brief.audience,'');
});

test('主题和来源均进入模型，阻止火锅主题，缺少已删除的借鉴模块可正常生成',async()=>{
  for(const kind of ['valid','wrong-topic','missing-method']){
    const api=createAPI({fetcher:(async(_url,init)=>{
      const input=JSON.parse(JSON.parse(init?.body as string).messages[1].content);
      assert.equal(input.topic,'螺蛳粉');assert.equal(input.references[0].id,post.id);
      const result=fixture();result.filming.theme=kind==='wrong-topic'?'火锅入门':'螺蛳粉试吃';result.copy.title.zh='螺蛳粉';
      if(kind==='missing-method')result.sourceMethods=[];
      return response(result);
    }) as typeof fetch});
    assert.equal((await api(request({...requestBody,topic:'螺蛳粉'}),env)).status,kind==='wrong-topic'?502:200);
  }
});

test('旧借鉴字段忽略并丢弃；搜索创作支持 0 条参考直接生成且支持美式母语润色',async()=>{
  for(const change of [(r:CreationResult)=>{r.sourceMethods![0].quote='fabricated quote';},(r:CreationResult)=>{r.sourceMethods![0].sourceId='missing';},(r:CreationResult)=>{r.sourceMethods![0].target='unknown' as 'hook';}]){
    const r=fixture();change(r);assert.equal(parseCreationResult(r,sourcePayload([post])).sourceMethods,undefined);
  }
  const noRefFixture=fixture();
  noRefFixture.filming.theme='螺蛳粉海外原创分镜';
  noRefFixture.copy.title.zh='螺蛳粉正宗做法';
  noRefFixture.insights=noRefFixture.insights.map(i=>({...i,basis:'inference',evidence:[]}));
  const api=createAPI({fetcher:(async(_url,init)=>{
    const body=JSON.parse(init?.body as string);
    const userMsg=JSON.parse(body.messages[1].content);
    if(userMsg.action==='humanize')return response({target:"Wait—there are zero snails in this bowl, and it's weirdly addictive.",zh:'等一下，这碗里根本没螺肉，但香到上头。'});
    return response(noRefFixture);
  }) as typeof fetch});
  assert.equal((await api(request({...requestBody,topic:'螺蛳粉',references:[]}),env)).status,200);
  const hRes=await api(request({...requestBody,topic:'螺蛳粉',references:[],action:'humanize',context:{theme:'螺蛳粉',instruction:'美式母语润色',current:{target:'Embark on an authentic culinary journey with Luosifen.',zh:'开启正宗螺蛳粉美食之旅。'}}}),env);
  assert.equal(hRes.status,200);
  const hData=await hRes.json() as {action:string;value:{target:string}};
  assert.equal(hData.action,'humanize');
  assert.ok(hData.value.target.includes("it's"));
});

test('DeepSeek 关闭默认思考以保留结构化正文预算，兼容接口不发送专属参数',async()=>{
  for(const base of ['https://api.deepseek.com','https://model.example.test/v1']){
    const api=createAPI({fetcher:(async(_url,init)=>{
      const body=JSON.parse(init?.body as string);
      assert.deepEqual(body.thinking,base.includes('api.deepseek.com')?{type:'disabled'}:undefined);
      return response(fixture());
    }) as typeof fetch});
    assert.equal((await api(request(),{...env,AI_BASE_URL:base})).status,200);
  }
});


test('同一真实帖子可产生多个借鉴方法和引文，不能把三条帖子上限用于分析项',()=>{
  const r=fixture();r.sourceMethods=Array.from({length:4},(_,i)=>({...r.sourceMethods![0],application:`测试应用${i}`}));
  r.insights[0].evidence=Array.from({length:4},()=>({...r.insights[0].evidence[0]}));
  const parsed=parseCreationResult(r,sourcePayload([post]));
  assert.equal(parsed.sourceMethods,undefined);assert.equal(parsed.insights[0].evidence.length,4);
  r.insights[0].evidence[0].quote='invented quotation';assert.throws(()=>parseCreationResult(r,sourcePayload([post])),/依据无法核对/);
});

test('完整生成的无效 JSON 自动修复一次，结果仍须通过原文校验',async()=>{
  let calls=0;const api=createAPI({fetcher:(async(_url,init)=>{
    calls++;const body=JSON.parse(init?.body as string);
    if(calls===1)return Response.json({choices:[{message:{content:'{"filming": broken}'},finish_reason:'stop'}]});
    assert.equal(body.messages.length,4);assert.match(body.messages[3].content,/invalid_json/);
    return response(fixture());
  }) as typeof fetch});
  const r=await api(request(),env);assert.equal(r.status,200);assert.equal(calls,2);
});

test('无效引文自动修复最多一次，持续虚构时仍拒绝输出',async()=>{
  let calls=0;const bad=fixture();bad.insights[0].evidence[0].quote='fabricated';
  const api=createAPI({fetcher:(async()=>{calls++;return response(bad);}) as typeof fetch});
  assert.equal((await api(request(),env)).status,502);assert.equal(calls,2);
});

test('temporary AI gateway error shares one retry with structured repair',async()=>{
  let calls=0;
  const api=createAPI({fetcher:async()=>++calls===1 ? new Response('',{status:503}):response(fixture())});
  assert.equal((await api(request(),env)).status,200);
  assert.equal(calls,2);
});
