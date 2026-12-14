import { caseShots } from './shot-plan';
import { type CreationMode } from './creation';
import posts from '../public/case/luosifen-posts.json';
import snapshot from '../public/case/snapshot.json';
import recipe from '../public/case/recipe.json';
import type { DiscoveryData, TikTokPost } from './discovery';
import { parsePlaybookResult, selectTopSamples } from './trend-playbook';
import { parseCreationResult, type Source, type PartialAction } from './creation';
export { snapshot, recipe };
const fetchedAt = snapshot.collectedAt;
export const examples: TikTokPost[] = posts.map((p) => ({
  ...p,
  id: 'TikTok:' + p.id,
  language: p.language as TikTokPost['language'],
  thumbnail: 'covers/' + p.id + '.jpg',
  summary: '',
  region: 'unknown',
  score: 0,
  metricsAt: Date.parse(p.fetchedAt),
  metricsSource: p.url,
  metadataStatus: 'available',
}));
export function getSnapshot(): DiscoveryData {
  return {
    posts: examples,
    expandedTerms: ['luosifen', 'snail rice noodles'],
    cached: true,
    fetchedAt: posts[posts.length - 1].fetchedAt,
    warnings: [snapshot.scope],
    pendingResults: [],
    diagnostics: {
      raw: posts.length,
      filtered: 0,
      duplicates: 0,
      pending: 0,
      valid: posts.length,
      requests: 0,
      cacheHits: 1,
      queries: ['luosifen'],
      metadataAvailable: posts.length,
    },
  };
}
const signals = {
  hook: /surprised|到底能不能|อร่อย|challenge|first time/i,
  visual: /noodles?|ghostpepper|duck foot/i,
  audio: /flavours?|辣|stinky|อร่อย|spicy|delicious/i,
  culture: /(?<![#\w])luo\s?si\s?fen\b|螺[螄蛳]粉/i,
};
export function matchedText(dimension: keyof typeof signals, title:string) {
  return title.match(signals[dimension])?.[0];
}
export function cachedAnalysis() {
  const samples = selectTopSamples(examples,10);
  const notes = [
    ['hook','用初尝、挑战或感受引出问题','统计 surprised、初次尝试、挑战、疑问或泰语“好吃”等线索。开场先给食物和一个具体问题，让真实体验回答。'],
    ['visual','把食物名词拍成特写','统计 noodles、ghostpepper 和 duck foot，含标签中的词。可借具体名词交代食材，实拍只展示你手里有的配料。'],
    ['audio','让味觉词带出声音节奏','统计风味、辣、气味或好吃等感官词，含标签。拍时在浇汤处压低音乐，给第一口保留现场声。这里未检测原声。'],
    ['culture','把菜名写进正文','统计正文里单独出现的 Luosifen、Luo Si Fen 或螺蛳粉，排除只在标签出现的拼音。用地名卡补充柳州的位置。'],
  ] as const;
  const techniques = notes.map(([dimension,headline,insight])=>{
    const evidenceIds=samples.filter(s=>matchedText(dimension,s.title)).map(s=>s.id);
    return {dimension,headline,insight,evidenceIds,hitCount:evidenceIds.length+'/'+samples.length+' 条文案',hitRate:100*evidenceIds.length/samples.length};
  });
  const parsed=parsePlaybookResult({...snapshot.analysis,techniques},samples,snapshot.topic);
  // Live limits example citations. The static board can show every counted post.
  return {...parsed,techniques:parsed.techniques.map((t,i)=>({...t,...techniques[i]})),generatedAt:fetchedAt};
}
export function cachedDraft(angle: string, references: Source[], mode: CreationMode = 'subtitles') {
  const formulas = snapshot.analysis.formulas;
  const idx = Math.max(
    0,
    formulas.findIndex((f) => angle.includes(f.title)),
  );
  const f = formulas[idx],
    hooks = formulas.map((a) => ({ target: a.hookEn, zh: a.hookZh }));
  const top=[...examples].sort((a,b)=>b.viewCount!-a.viewCount!).slice(0,10);
  const shots=caseShots(idx,mode,top);
  const pairs=[
    [['一碗粉，要放几样料？','How many toppings go in?'],['先看这碗粉，再拆开看。','Let’s break down this bowl.'],['你先夹粉，还是先夹配料？','Noodles or toppings first?']],
    [['先闻一闻，再尝一口。','Smell it, then try a bite.'],['先喝汤还是先吃粉？','Broth or noodles first?'],['哪种配料最让你好奇？','Which topping are you curious about?']],
    [['你知道柳州在哪里吗？','Where is Liuzhou?'],['从一碗米粉认识柳州。','Meet Liuzhou through its noodles.'],['这碗粉里，哪样配料最特别？','Which ingredient stands out?']],
  ][idx];
  const audience=[
    ['想了解产品的人往往先看份量和配料。面向美区观众，开场先给整碗作为参照，再把米粉、腐竹和花生逐一摆开，便于看清每种食材。','试拍整碗开场和配料开场两版，对比前三秒留存，观察观众是否还在询问碗里有哪些配料。'],
    ['第一次接触螺蛳粉的观众可能会好奇气味和入口感受是否一致。按观察、闻味、尝粉、喝汤的顺序拍摄，给试吃者自己描述的空间。','固定人物机位，另外补拍米粉和配料。剪辑时保留第一口后的停顿，别替试吃者写评价。'],
    ['对不熟悉柳州的观众，先看到一碗具体的米粉，才有理由继续看地图。将地域信息压缩为一个地名和一种特色配料，避免开头堆叠知识。','第一镜用成品提问，第二镜标出广西柳州，接着用酸笋特写回答这碗粉有什么特点。'],
  ][idx];
  const selected=references.filter(r=>examples.some(p=>p.id===r.id && p.title===r.title));
  const evidence=selected.flatMap(r=>{
    const quote=r.title.match(/luo\s?si\s?fen|螺[蛳狮]粉/i)?.[0];
    return quote ? [{sourceId:r.id,quote}] : [];
  });
  return parseCreationResult({
    creationMode:mode,
    filming:{theme:f.title,hook:hooks[idx],shots,pacing:f.whyItWorks},
    culturalGlossary:snapshot.glossary,
    hookAlternatives:pairs.map(([zh,target])=>({zh,target})),
    copy:{...snapshot.copy,title:{zh:f.title,target:f.en},caption:{zh:f.captionZh,target:f.ctaHint}},
    insights:snapshot.insights.map(([topic,analysis,recommendation])=>{
      if(topic==='audience') return {topic,analysis:audience[0],recommendation:audience[1],basis:'inference',evidence:[]};
      if(topic==='choices') return {topic,analysis:f.whyItWorks+' 这套方案按现场可取得的素材安排镜头。',recommendation:f.note,basis:'inference',evidence:[]};
      if(topic==='identity' && evidence.length) return {topic,analysis:'所选文案中出现了螺蛳粉的中文或拼音写法。下方只引用能够逐字核对的菜名，未据此推断视频内容或观众偏好。',recommendation,basis:'reference',evidence};
      return {topic,analysis,recommendation,basis:'inference',evidence:[]};
    }),
    limitations:[f.note,'分镜来自提供的七镜拍摄方案。榜单引用仅供文案参考，现场画面和音效为拍摄建议。'],
  },[...references,...top]);
}
export function variant(action: PartialAction,current:string,angle='') {
  const f=snapshot.analysis.formulas.find(x=>angle.includes(x.title)) || snapshot.analysis.formulas[0];
  const choices=action==='hook' ? [{zh:f.hookZh,target:f.hookEn}] :
    [{zh:f.captionZh,target:f.ctaHint},{zh:f.title,target:f.en}];
  return choices.find(c=>c.target!==current) || choices[0];
}
