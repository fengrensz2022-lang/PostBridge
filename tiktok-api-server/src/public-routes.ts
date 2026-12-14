import type { Request, Response, NextFunction } from 'express';

// Only serve the read-only V45 discovery routes. Health checks never query TikTok.
let minute=0, calls=0, active=0;
export function publicRoutes(req:Request,res:Response,next:NextFunction){
  if(req.method!=='GET' && req.method!=='HEAD') return res.sendStatus(405);
  if(req.path==='/healthz') return res.json({ok:true});
  if(req.method!=='GET' || req.originalUrl.length>1800) return res.sendStatus(400);
  const general=req.path==='/tiktok/search/general';
  const tag=req.path.match(/^\/tiktok\/challenge\/([^/]+)\/videos$/);
  if(!general && !tag)return res.sendStatus(404);
  if(tag){
    try {
      if(!/^[a-zA-Z0-9_\u4e00-\u9fff]{1,32}$/.test(decodeURIComponent(tag[1])))return res.sendStatus(400);
    } catch {return res.sendStatus(400);}
  }
  const keyword=req.query.keyword;
  if(general && (typeof keyword!=='string'||keyword.length>120))return res.sendStatus(400);
  if(Number(req.query.count)>30)return res.sendStatus(400);
  const now=Math.floor(Date.now()/60000);
  if(minute!==now){minute=now;calls=0;}
  if(active>=3 || calls>=40)return res.set('Retry-After','60').sendStatus(429);
  active++;calls++;
  res.once('close',()=>{active--;});
  res.setHeader('Cache-Control','no-store');
  return next();
}
