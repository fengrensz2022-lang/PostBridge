import {execFileSync} from 'node:child_process';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:32*1024*1024});
const commits=git('rev-list','--all').trim().split('\n').filter(Boolean);
const seen=new Set(),alerts=[];
const signatures=[
 /(?:sk-|tvly-|ghp_|github_pat_|AIza)[a-zA-Z0-9_-]{17,}/,
 /(?:sessionid|msToken|ttwid|pb_session|pb_access|access_token)=[\w.%+-]{14,}/i,
 /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
 /(?:AI_API_KEY|DEEPSEEK_API_KEY|TAVILY_API_KEY|PB_SESSION_SECRET|PB_ACCESS_CODE|CLOUDFLARE_API_TOKEN)[ \t]*=[ \t]*['"]?[A-Za-z0-9_-]{12,}/,
 /[\w.-]+@(?:gmail|qq|163|outlook)\.com|C:\\Users\\[^ /]+|\/Users\/[^ /]+|appgprj_[a-f\d]{16,}/i,
 /https?:\/\/[^\s/]+:[^\s/@]{6,}@(?!example\.test\b)/
];
function inspect(path,id){
 if(/(^|\/)(\.env(\..+)?|\.dev\.vars.*|\.npmrc|.*\.pem|.*\.key|.*\.har|.*\.sqlite.*|.*\.zip|cookies.*|storageState.*)$/i.test(path)&&!path.endsWith('.example'))alerts.push(path);
 if(seen.has(id))return;
 seen.add(id);
 if(/\.(mp4|jpg|gif|png|wav)$/i.test(path))return;
 const data=git('cat-file','blob',id);
 if(signatures.some(s=>s.test(data)))alerts.push(path);
}
for(const rev of commits){
 if(signatures.some(s=>s.test(git('show','-s','--format=%B',rev))))alerts.push('commit message');
 for(const row of git('ls-tree','-r','-z',rev).split('\0').filter(Boolean)){
 const [meta,path]=row.split('\t');inspect(path,meta.split(' ')[2]);
 }
}
for(const row of git('ls-files','--stage','-z').split('\0').filter(Boolean)){
 const [meta,path]=row.split('\t');inspect(path,meta.split(' ')[1]);
}
if(alerts.length){console.error('Review flagged paths:',[...new Set(alerts)]);process.exit(1)}
console.log('Checked',commits.length,'commits and',seen.size,'unique files. No pattern hits.');
