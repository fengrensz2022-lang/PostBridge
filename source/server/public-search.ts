import { discoveryTerms, type DiscoveryData, type TikTokPost } from '../lib/discovery';
import { normalizeSelfHostedItems } from './selfhosted-tiktok';
import { normalizeTikwmSearchVideos } from './tikwm-search';
import { readLimitedHTML } from './tiktok-media';
import { isFoodRelevant } from './tiktok';
import archive from '../public/case/search-archive.json';
import originals from '../public/case/luosifen-posts.json';
import seeds from './public-links.json';

// V45 recall evidence supplies candidate URLs only. No archived text or metrics are returned.
const aliases: Record<string, string[]> = {
  '螺蛳粉': ['luosifen','snail noodles','螺丝粉','螺螄粉'],
  '火锅': ['hotpot','hot pot','huoguo'], '川菜': ['sichuan food','szechuan'],
  '中式早餐': ['chinese breakfast'], '中国街头美食': ['chinese street food'],
  '麻辣烫': ['malatang','mala tang'], '冰糖葫芦': ['tanghulu','candied hawthorn'],
  '北京烤鸭': ['peking duck','beijing duck'], '兰州牛肉面': ['lanzhou beef noodles','lanzhou noodles','lanzhou lamian','兰州拉面'],
};
const compact = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s#_-]/g, '');
const direct = /^https:\/\/www\.tiktok\.com\/@[\w.]{1,40}\/video\/(\d{15,22})$/;
export async function publicSearch(keyword: string, supplied: unknown, fetcher: typeof fetch, checkedIds: string[] = []): Promise<DiscoveryData | null> {
  const topic = Object.keys(aliases).find(k => [k,...aliases[k]].some(a => compact(a) === compact(keyword))) || keyword;
  const terms = discoveryTerms(topic).terms;
  const custom = Array.isArray(supplied) ? supplied.filter((v): v is string => typeof v === 'string' && v.length <= 80) : [];
  const keys = [topic, ...(Object.hasOwn(aliases, topic) ? aliases[topic] : []), terms[0] || keyword].map(compact).filter(Boolean);
  const matches = (text: string) => keys.some(k => compact(text).includes(k)) ||
    (Object.hasOwn(seeds, topic) && isFoodRelevant(topic,terms,text,''));
  const candidates = new Map<string,string>();
  const add = (link: string) => {
    const id = direct.exec(link)?.[1];
    if (id) candidates.set(id,link);
  };
  const query = custom[0]?.trim() || (Object.hasOwn(aliases,topic) ? aliases[topic][0] : terms[0]) || topic;
  const html = async (url: string) => {
    const res = await fetcher(url, { signal: AbortSignal.timeout(6800), redirect:'manual' });
    return res.ok ? readLimitedHTML(res) : '';
  };
  const page = await html('https://www.bing.com/videos/search?q=' + encodeURIComponent(query + ' site:tiktok.com')).catch(() => '');
  for (const block of page.split('ourl="').slice(1,65)) {
    const link = block.split('"',1)[0];
    const label = block.slice(0,2800).match(/\balt="([^"]+)"/)?.[1];
    if (label && matches(label)) add(link);
  }
  const indexed = new Set(candidates.keys());
  if (Object.hasOwn(seeds,topic)) for (const url of seeds[topic as keyof typeof seeds]) add(url);
  if (topic==='螺蛳粉') {
    // Only reuse addresses. Each result must pass a fresh post and topic check.
    for (const p of archive.posts) add(p.url);
    for (const p of originals) add(p.url);
  }
  const seen = new Set(checkedIds);
  const pending = [...candidates].filter(([id])=>!seen.has(id));
  const queue = pending.slice(0,20);
  const posts: TikTokPost[] = [];
  let fromArchive = 0;
  let checked=0;
  const missing:string[]=[];
  for (let start=0; start<queue.length && posts.length<12; start+=4) {
    await Promise.all(queue.slice(start,start+4).map(async ([id,link]) => {
      seen.add(id);
      checked++;
      try {
        const raw = (await html(link)).match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
        if (!raw) { missing.push(id); return; }
        const item = JSON.parse(raw).__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
        if (item?.id !== id || typeof item.desc !== 'string' || !matches(item.desc)) return;
        const post = normalizeSelfHostedItems([item])[0];
        if (!post || !direct.test(post.url)) return;
        if (!indexed.has(id)) fromArchive++;
        posts.push({...post, metricsSource:'TikTok 原帖', avatar:undefined, score:1});
      } catch { /* A missing or private post must not invalidate the rest of the page. */ }
    }));
  }
  const directCount=posts.length;
  let lookups=0;
  const deadline=Date.now()+24000;
  for (const id of missing.slice(0,10)) {
    if (posts.length>=10 || Date.now()>=deadline) break;
    if (lookups) await new Promise(resolve=>setTimeout(resolve,1100));
    try {
      lookups++;
      const response=await fetcher('https://www.tikwm.com/api/?url='+id,{
        headers:{Accept:'application/json'},signal:AbortSignal.timeout(6000),redirect:'manual'
      });
      if (!response.ok) break;
      const payload=JSON.parse(await readLimitedHTML(response));
      const item=payload?.data;
      if(payload?.code!==0 || item?.id!==id || typeof item.title!=='string' || !matches(item.title)) continue;
      const post=normalizeTikwmSearchVideos([item])[0];
      if(!post || direct.exec(post.url)?.[1]!==id) continue;
      if(!indexed.has(id)) fromArchive++;
      posts.push({...post,avatar:undefined,score:1});
    } catch { break; }
  }
  if (!posts.length && !checkedIds.length) return null;
  return {
    posts, expandedTerms: custom.length ? custom : terms, cached:false, fetchedAt:new Date().toISOString(),
    warnings:['主检索源不可用。本批核验 '+checked+' 个候选，公开索引命中 '+(posts.length-fromArchive)+' 条，历史链接重新核验命中 '+fromArchive+' 条。详情来自 TikTok '+directCount+' 条、TikWM '+(posts.length-directCount)+' 条。'],
    pendingResults:[], diagnostics:{checkedIds:[...seen],hasMore:pending.length>checked,raw:checked, filtered:checked-posts.length, duplicates:0, pending:0, valid:posts.length,
      requests:checked+1+lookups,cacheHits:0,queries:[query],metadataAvailable:posts.filter(p=>p.viewCount!==undefined).length,strategy:'public-posts'},
  };
}
