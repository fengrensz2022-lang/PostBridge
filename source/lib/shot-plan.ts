import { modeGuides, insightTopics, type Brief, type CreationMode, type CreationResult, type PlanShot, type Source } from './creation';
import snapshot from '../public/case/snapshot.json';

export const fields = {
  label:'镜头', purpose:'叙事目的',
  scale: '景别', camera: '运镜', transition: '转场', rationale: '借鉴与取舍', subtitle: '英文字幕', voice: '口播 / 配音',
} as const;
export function tracks(mode: CreationMode, zh: string, en: string) {
  return {
    ...(['subtitles','chinese'].includes(mode) ? { subtitle: en } : {}),
    ...(['chinese','english'].includes(mode) ? { voice: mode === 'chinese' ? zh : en } : {}),
  };
}

// Each row follows the supplied shooting brief. Sources below refer to the text only.
export function caseShots(angle:number, mode:CreationMode, top:Source[]):PlanShot[] {
  const cues = [
    [6,'cooks a huge pot','从制作动作展开，把过程拆成可见的步骤。'],
    [10,'for the first time','借初尝者视角，给本人留出真实反应时间。'],
    [1,'Luo Si Fen','保留菜名拼音，再用地域和食材解释。'],
  ] as const;
  const [rank,quote,method]=cues[angle];
  const ref=top[rank-1];
  let start=0;
  return snapshot.boards[angle].map(row=>{
    const [label,end,action,scale,camera,purpose,audio,transition,zh,en]=row.map(String);
    const timing=start+'–'+end+'s';
    start=Number(end);
    return {label,timing,action,scale,camera,purpose,audio,transition,
      rationale:method+' 本镜用意是'+purpose+'。',sourceId:ref.id,sourceQuote:quote,...tracks(mode,zh,en)};
  });
}

export function localPlan(b: Brief, refs: Source[]): CreationResult {
  const topic = b.topic || b.content.slice(0,20), mode=b.creationMode || 'subtitles';
  const prompt = b.content.slice(0,80), place=b.country || '目标地区';
  const steps = [
    ['把'+topic+'放在画面中央，展示完整成品。','成品特写','缓慢推进','自然环境声','切到俯拍','先看看这道菜。','Take a closer look.'],
    ['围绕「'+prompt+'」展示能看清的食材。','正上方俯拍','固定机位','食材摆放声','按食材分切','先看食材。','The ingredients'],
    ['记录一个真实的处理或装盘动作。','侧面近景','轻跟手势','突出操作声','动作衔接','看这一步。','Watch this step.'],
    ['对比处理前后的形态和表面变化。','微距','横移后停稳','保留接触声','匹配构图','再看现在。','See the texture?'],
    ['取一小份展示，再实际品尝。','中近景','跟手上移','保留现场声','完整保留动作','先尝一口。','First bite.'],
    ['拍关键食材，用本人感受解释风味。','食材特写','交替切换','保留真实评价','回切人物','',''],
    ['回到完整成品，邀请观众分享想法。','成品中景','缓慢拉远','尾音自然衰减','定格收尾','你会怎么吃？','How would you try it?'],
  ];
  const choices = [
    ['入口','把最陌生的工序放在开头，给第一次看到这道菜的人一个看下去的问题。'],
    ['日常场景','先展示一人份和用餐情境，再解释做法。熟悉的动作有助于理解陌生菜名。'],
    ['质地变化','固定机位对照处理前后的表面与形状，让画面承担解释。'],
  ];
  const notes = [
    ['面向'+place+'的'+(b.audience||'初次接触这道菜的观众')+'，可从他们能直接判断的动作进入。','试剪整盘先行和局部先行两个开头，对比前三秒留存。'],
    ['同一道菜在不同饮食环境里可能被当作主食、配菜或零食。','用自己的用餐动作和份量交代场景，避免概括当地人偏好。'],
    ['「'+topic+'」的名称未必能解释口感。','先拍原料和处理方式，再补一处原名，保留能搜索的拼写。'],
    ['多个术语叠在首屏会让观众错过动作。','每镜只解释一个变化，器具和手作为尺度参照。'],
    ['围绕「'+prompt+'」决定观众应在哪一秒知道答案。','第三和第四镜保持构图一致，最后一镜收回开场问题。'],
    ['地方特色往往体现在具体手法里。','用原来的器具示范一次动作，缺少依据的产地故事先略去。'],
  ];
  const shots=steps.map(([action,scale,camera,audio,transition,zh,en],i)=>{
    const ref=refs[i%Math.max(refs.length,1)];
    const times=[0,2,5,8,12,16,21,25];
    return { label:['开场吸引','食材展示','制作过程','质感呈现','首次品尝','风味分析','总结收尾'][i],
      purpose:['吸引注意','建立认知','交代过程','突出质感','记录反应','说明风味','回应开场'][i],
      timing:times[i]+'–'+times[i+1]+'s',action,scale,camera,transition,audio,
      rationale:(ref?'对照所选文案，':'原创建议，')+choices[i<2?0:i<6?2:1][1],
      ...(ref?.title ? {sourceId:ref.id,sourceQuote:ref.title.slice(0,40)}:{}),...tracks(mode,zh,en) };
  });
  return { creationMode:mode,filming:{theme:topic+' · '+(b.selectedAngle||'从变化到第一口'),shots,
    hook:{zh:steps[0][0],target:steps[0][6]}, pacing:modeGuides[mode]+' 先抛问题，5–12 秒展示处理和质感，最后以试吃和实际评价收尾。'},
    copy:{title:{target:topic,zh:topic+'的第一口'},caption:{target:'Which part would you try first?',zh:'你会先尝哪一口？'},
      narration:{target:mode==='english'?steps.map(s=>s[6]).join(' '):'',zh:mode==='chinese'?steps.map(s=>s[5]).join(''):''},hashtags:['#FoodTok','#ChineseFood']},
    insights:insightTopics.map((topic,i)=>({topic,analysis:notes[i][0],recommendation:notes[i][1],basis:'inference',evidence:[]})),
    limitations:['本地规则草案，按输入和参考原文编排。未调用模型，需按实拍调整。'] };
}

export function cueSheet(result:CreationResult) {
  return [result.filming.theme, modeGuides[result.creationMode!], ...result.filming.shots.map((s,i)=>
    [String(i+1)+' · '+s.timing,s.label,s.action,s.scale,s.camera,s.purpose,s.audio,s.transition,s.rationale,s.sourceQuote,
      s.subtitle && '英文字幕 '+s.subtitle,s.voice && '人声 '+s.voice].filter(Boolean).join(' ｜ ')
  )].join('\n\n');
}
export function subtitles(shots: PlanShot[]) {
  const stamp = (ms:number) => new Date(ms).toISOString().slice(11,23).replace('.',',');
  const cues:string[]=[];
  let last=0;
  for(const s of shots) {
    const t=s.timing.match(/^\s*(\d+(?:\.\d+)?)\s*[s秒]?\s*[–—~至-]\s*(\d+(?:\.\d+)?)\s*[s秒]?\s*$/);
    if(!t) return '';
    const start=Math.round(+t[1]*1000), end=Math.round(+t[2]*1000);
    if(start!==last || end<=start || end>3600000) return '';
    last=end;
    if(s.subtitle?.trim()) cues.push([String(cues.length+1),stamp(start)+' --> '+stamp(end),s.subtitle.trim()].join('\n'));
  }
  return cues.join('\n\n');
}

// Keep the original cues intact when changing the output tracks in the editor.
export function studioTracks(base: CreationResult, mode: CreationMode, backup?: PlanShot[]): CreationResult {
  const shots = base.filming.shots.map(({voice,subtitle,...visual},i)=>{
    const en=subtitle ?? (base.creationMode==='english'?voice:undefined) ?? backup?.[i]?.subtitle ?? '';
    const zh=(base.creationMode==='chinese'?voice:undefined) ?? backup?.[i]?.voice ?? '';
    const audio = mode==='asmr' && base.creationMode!=='asmr'
      ? visual.audio.replace('音乐让位','不加配乐') + '。保留动作尾音和环境底声。'
      : visual.audio;
    return {...visual,audio,...tracks(mode,zh,en)};
  });
  const lines = shots.map(s=>s.voice).filter(Boolean);
  return {...base, creationMode:mode, filming:{...base.filming,shots},
    copy:{...base.copy,narration:{zh:mode==='chinese'?lines.join(''):'',target:mode==='english'?lines.join(' '):''}}};
}
