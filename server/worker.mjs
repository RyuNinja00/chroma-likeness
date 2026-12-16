import { Marinara, parse } from "./api.mjs";
import { Ledger, lock, jobKey } from "./ledger.mjs";
import { validate, profile, plan, image } from "./providers.mjs";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
const eligible=c=>c?.id && ["conversation","roleplay","game"].includes(c.mode) && !(parse(c.metadata)||{}).internalAssistant;
export function scopeChats(chats,control) {
  return chats.filter(c=>eligible(c) && (control.scope==="all" || (control.chatIds||[]).includes(c.id)));
}
export function candidate(turns,control,chatId,cursor) {
  const m=turns.at(-1);
  if(!m || !m.id || m.role==="user" || !String(m.content||"").trim())return null;
  if(m.id===control.baselines?.[chatId] || m.id===cursor)return null;
  const at=Date.parse(m.createdAt||"");
  if(!Number.isFinite(at)||at<Number(control.enabledAt||Infinity))return null;
  const extra=parse(m.extra);
  if(extra.chromaLikeness || extra.attachments?.some(a=>a.type==="image") || ["drawing","done"].includes(extra.handyPicture?.state))return null;
  return m;
}
const replyRoles=new Set(["assistant","character","model","narrator"]);
const msgTime=m=>Date.parse(m?.createdAt||"");
const messageCursor=m=>({id:m.id,createdAt:m.createdAt});
export function nextReply(messages,control,chatId,cursor,now=Date.now()){
  const baseline=Number(control.enabledAt||Infinity);
  const cursorTime=typeof cursor==="object"&&cursor?msgTime(cursor):NaN;
  const legacyIndex=typeof cursor==="string"?messages.findIndex(m=>m.id===cursor):-1;
  let advance=null;
  for(let i=0;i<messages.length;i++){
    const m=messages[i], at=msgTime(m);
    if(!m.id||!Number.isFinite(at)||at<baseline||i<=legacyIndex||
       (Number.isFinite(cursorTime)&&(at<cursorTime||(at===cursorTime&&String(m.id)<=String(cursor.id)))))continue;
    if(m.id===control.baselines?.[chatId]){advance=messageCursor(m);continue;}
    if(!replyRoles.has(m.role)||!String(m.content||"").trim()){advance=messageCursor(m);continue;}
    const extra=parse(m.extra)||{};
    if(extra.hiddenFromAI===true||extra.hiddenFromAICharacterIds?.length||extra.chromaLikeness||extra.attachments?.some(a=>a.type==="image")||extra.handyPicture?.state==="done"){advance=messageCursor(m);continue;}
    if(now-at<15000 || (extra.handyPicture?.state==="drawing"&&now-Number(extra.handyPicture.at||at)<600000))return {advance,reply:null,pending:true};
    if(extra.handyPicture?.state==="drawing"){advance=messageCursor(m);continue;}
    return {advance,reply:m,pending:false};
  }
  return {advance,reply:null,pending:false};
}
export function dailyKey(date) {
  const h=date.getHours();
  const slot=h>=6&&h<11?"morning":h>=21||h<1?"night":"";
  if(!slot)return null;
  const d=new Date(date);if(h<1)d.setDate(d.getDate()-1);
  return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")+"/"+slot;
}
export function budgetLimit(value) {
  const n=Number(value ?? 24);
  if(!Number.isInteger(n)||n<1||n>1000)throw new Error("MAX_JOBS_PER_24H must be an integer from 1 to 1000");
  return n;
}
export class Worker {
  constructor(api,ledger,providers={validate,profile,plan,image},limit=budgetLimit(process.env.MAX_JOBS_PER_24H)) {
    this.api=api;this.ledger=ledger;this.providers=providers;this.index=0;this.resultAt=0;this.resultChat="";this.results=new Map();this.limit=limit;
  }
  async control(ext,revision) {
    const s=await this.api.storage(ext);
    return s.serverRuntime?.enabled===true && s.serverRuntime?.protocol==="native-v1" && s.serverRuntime.revision===revision ? s : null;
  }
  async heartbeat(ext,mode) {
    await this.api.patch(ext,{serverWorkerStatus:{at:Date.now(),mode,resultAt:this.resultAt,resultChat:this.resultChat,runtime:"node",results:Object.fromEntries(this.results),jobs:this.ledger.summary?.()||{}}});
  }
  async tick() {
    const ext=await this.api.extension(), s=await this.api.storage(ext), c=s.serverRuntime;
    if(!c?.enabled || c.protocol!=="native-v1" || !c.revision){await this.heartbeat(ext,"standby (native worker)");return;}
    let cfg;
    try{cfg=this.providers.validate(s.config||{});}catch(e){await this.heartbeat(ext,e.message);return;}
    const chats=scopeChats(await this.api.chats(),c);
    if(!chats.length){await this.heartbeat(ext,"no eligible chats");return;}
    const chat=chats[this.index++%chats.length];
    const cursor=this.ledger.state.cursors[chat.id];
    const since=Math.max(Number(c.enabledAt||Infinity),Number.isFinite(msgTime(cursor))?msgTime(cursor):0);
    const history=this.api.recentHistory?await this.api.recentHistory(chat.id,since):{messages:await this.api.turns(chat.id),complete:true};
    if(!history.complete){await this.heartbeat(ext,"history catch-up exceeds page limit; review chat "+String(chat.id).slice(-6));return;}
    const turns=history.messages;
    const selected=nextReply(turns,c,chat.id,cursor);
    if(selected.advance)await this.ledger.cursor(chat.id,selected.advance);
    const latest=selected.reply;
    const context=latest?turns.slice(0,turns.findIndex(m=>m.id===latest.id)+1):turns;
    const daily=s.config.daily==="on"&&chat.mode==="conversation"?dailyKey(new Date()):null;
    const dayKey=daily?"daily/"+chat.id+"/"+daily:null;
    const storyOff=chat.mode!=="conversation"&&s.config.story==="off";
    if(latest&&storyOff){await this.ledger.cursor(chat.id,messageCursor(latest));}
    const reply=latest&&!storyOff?latest:null;
    const dailyId=dayKey&&!s[dayKey]?jobKey("daily",chat.id,daily):null;
    const id=reply?jobKey("reply",chat.id,reply.id):dailyId&&!Object.hasOwn(this.ledger.state.jobs,dailyId)&&!selected.pending?dailyId:null;
    if(!id){await this.heartbeat(ext,"monitoring "+chats.length+" chats");return;}
    if(!await this.control(ext,c.revision))return;
    // Skip non-requested conversations and disabled story photos before consuming a job slot.
    const requested=context.slice(-2).some(t=>/\b(photo|picture|selfie|snapshot)\b/i.test(t.content||""));
    if(reply&&!requested&&((chat.mode==="conversation"&&(s.config.initiative||"off")==="off")||(chat.mode!=="conversation"&&s.config.story==="photos"))){
      await this.ledger.cursor(chat.id,messageCursor(reply));return;
    }
    if(reply&&Object.hasOwn(this.ledger.state.jobs,id)){await this.ledger.cursor(chat.id,messageCursor(reply));return;}
    const used=Object.values(this.ledger.state.jobs).filter(j=>j.at>Date.now()-86400000).length;
    if(used>=this.limit){await this.heartbeat(ext,"daily job limit reached ("+this.limit+")");return;}
    if(!await this.ledger.claim(id,{chat:chat.id,reply:reply?.id||null,kind:reply?"reply":"daily"})) {
      if(reply)await this.ledger.cursor(chat.id,messageCursor(reply));
      return;
    }
    try {
      if(reply)await this.ledger.cursor(chat.id,messageCursor(reply));
      const details=await this.api.chat(chat.id);
      const ids=parse(details.characterIds,[]);
      if(!Array.isArray(ids)||!ids.length){await this.ledger.mark(id,"skipped");return;}
      const people=[];
      for(const cid of ids.slice(0,8))people.push(this.providers.profile(await this.api.character(cid)));
      await this.heartbeat(ext,"planning ("+chats.length+" chats)");
      if(!await this.control(ext,c.revision)){await this.ledger.mark(id,"cancelled");return;}
      const p=await this.providers.plan(cfg,context,people,chat.mode,reply?null:daily,undefined,s["state/"+chat.id]||{});
      if(!p){await this.ledger.mark(id,"skipped");return;}
      if(!await this.control(ext,c.revision)){await this.ledger.mark(id,"cancelled");return;}
      await this.ledger.mark(id,"generating");
      await this.heartbeat(ext,"generating image");
      const pictured=p.characterIds||[p.characterId];
      const cast=pictured.map(id=>people.find(x=>x.id===id));
      if(cast.some(x=>!x))throw new Error("Unknown planned character");
      const result=await this.providers.image(cfg,p,cast.length===1?cast[0]:cast);
      if(!await this.control(ext,c.revision)){await this.ledger.mark(id,"cancelled-after-generation");return;}
      await this.ledger.mark(id,"uploading");
      const row=await this.api.upload(chat.id,result.blob,result.model,p.prompt);
      await this.ledger.mark(id,"uploaded",{galleryId:row.id,galleryUrl:row.url});
      if(!await this.control(ext,c.revision)){await this.ledger.mark(id,"gallery-only");return;}
      await this.ledger.mark(id,"delivering");
      await this.api.deliver(chat,reply,p.characterId,row,p.prompt,id,pictured);
      await this.ledger.mark(id,"done");
      this.resultAt=Date.now();this.resultChat=chat.id;
      this.results.delete(chat.id);this.results.set(chat.id,this.resultAt);
      while(this.results.size>64)this.results.delete(this.results.keys().next().value);
      const fresh=await this.control(ext,c.revision);
      if(fresh){
        const patch={};
        for(const person of pictured){
          const key="photos/"+person;
          const list=Array.isArray(fresh[key])?fresh[key]:[];
          patch[key]=[{path:row.url,id:row.id,caption:p.prompt,chat:chat.id,at:Date.now()},...list.filter(x=>x.path!==row.url)].slice(0,80);
        }
        if(p.outfits&&Object.keys(p.outfits).length){
          const stateKey="state/"+chat.id, before=fresh[stateKey]||{};
          const keys={...before.outfitKeys};
          for(const [person,outfit] of Object.entries(p.outfits))if(before.outfits?.[person]!==outfit)delete keys[person];
          patch[stateKey]={...before,outfits:{...before.outfits,...p.outfits},outfitKeys:keys};
        }
        if(!reply&&dayKey)patch[dayKey]={at:Date.now()};
        await this.api.patch(ext,patch);
      }
      if(s.config.charGallery!=="off"&&this.api.mirrorCharacter){
        for(const person of pictured){
          try{await this.api.mirrorCharacter(person,result.blob);}
          catch(e){await this.ledger.mark(id,"done",{mirrorFailed:true});}
        }
      }
      await this.heartbeat(ext,"monitoring "+chats.length+" chats");
    } catch(e) {
      // No automatic retries of ambiguous paid submissions or writes.
      const previous=this.ledger.state.jobs[id]?.status;
      if(previous!=="done")await this.ledger.mark(id,"needs-review",{stage:previous||"unknown",httpStatus:e.status||null});
      console.warn("Job needs review:",id.slice(0,12),previous||"unknown",e.status||e.name);
      await this.heartbeat(ext,"job needs review").catch(()=>{});
      // Back off on rate limiting / overload without replaying an ambiguous paid job.
      if(e.status===429||e.status===503)await sleep(60000);
    }
  }
}
async function main(){
  const dir=process.env.DATA_DIR||"/data", release=await lock(dir);
  let stopping=false;
  process.on("SIGTERM",()=>{stopping=true;});process.on("SIGINT",()=>{stopping=true;});
  try{
    const ledger=new Ledger(dir);await ledger.init();await ledger.recoverInterrupted();
    const worker=new Worker(new Marinara(),ledger);
    console.log("Native Chroma worker started (Node.js, no browser)");
    while(!stopping){
      try{await worker.tick();}catch(e){console.warn("Worker check failed:",e.status||e.name);}
      if(!stopping)await sleep(6000);
    }
  }finally{await release();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error("Worker startup failed:",e.code||e.name);process.exitCode=1;});
