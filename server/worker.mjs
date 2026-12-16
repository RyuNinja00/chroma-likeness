import { Marinara, parse } from "./api.mjs";
import { Ledger, lock, jobKey } from "./ledger.mjs";
import { validate, profile, plan, image } from "./providers.mjs";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
const eligible=c=>c?.id && ["conversation","roleplay","game"].includes(c.mode);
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
    this.api=api;this.ledger=ledger;this.providers=providers;this.index=0;this.resultAt=0;this.resultChat="";this.limit=limit;
  }
  async control(ext,revision) {
    const s=await this.api.storage(ext);
    return s.serverRuntime?.enabled===true && s.serverRuntime?.protocol==="native-v1" && s.serverRuntime.revision===revision ? s : null;
  }
  async heartbeat(ext,mode) {
    await this.api.patch(ext,{serverWorkerStatus:{at:Date.now(),mode,resultAt:this.resultAt,resultChat:this.resultChat,runtime:"node"}});
  }
  async tick() {
    const ext=await this.api.extension(), s=await this.api.storage(ext), c=s.serverRuntime;
    if(!c?.enabled || c.protocol!=="native-v1" || !c.revision){await this.heartbeat(ext,"standby (native worker)");return;}
    let cfg;
    try{cfg=this.providers.validate(s.config||{});}catch(e){await this.heartbeat(ext,e.message);return;}
    const chats=scopeChats(await this.api.chats(),c);
    if(!chats.length){await this.heartbeat(ext,"no eligible chats");return;}
    const chat=chats[this.index++%chats.length];
    const turns=await this.api.turns(chat.id);
    const latest=candidate(turns,c,chat.id,this.ledger.state.cursors[chat.id]);
    const daily=s.config.daily==="on"&&chat.mode==="conversation"?dailyKey(new Date()):null;
    const dayKey=daily?"daily/"+chat.id+"/"+daily:null;
    const reply=latest && !(chat.mode!=="conversation"&&s.config.story==="off") ? latest : null;
    const id=reply?jobKey("reply",chat.id,reply.id):dayKey&&!s[dayKey]?jobKey("daily",chat.id,daily):null;
    if(!id){await this.heartbeat(ext,"monitoring "+chats.length+" chats");return;}
    if(!await this.control(ext,c.revision))return;
    const used=Object.values(this.ledger.state.jobs).filter(j=>j.at>Date.now()-86400000).length;
    if(used>=this.limit){await this.heartbeat(ext,"daily job limit reached ("+this.limit+")");return;}
    if(!await this.ledger.claim(id,{chat:chat.id,reply:reply?.id||null,kind:reply?"reply":"daily"})) {
      if(reply)await this.ledger.cursor(chat.id,reply.id);
      return;
    }
    try {
      if(reply)await this.ledger.cursor(chat.id,reply.id);
      const details=await this.api.chat(chat.id);
      const ids=parse(details.characterIds,[]);
      if(!Array.isArray(ids)||!ids.length){await this.ledger.mark(id,"skipped");return;}
      const people=[];
      for(const cid of ids.slice(0,8))people.push(this.providers.profile(await this.api.character(cid)));
      // Conversation initiative off means explicit everyday picture requests only.
      if(reply&&chat.mode==="conversation"&&(s.config.initiative||"off")==="off"&&!turns.slice(-2).some(t=>/\b(photo|picture|selfie|snapshot)\b/i.test(t.content||""))){await this.ledger.mark(id,"skipped");return;}
      if(reply&&chat.mode!=="conversation"&&s.config.story==="photos"&&!turns.slice(-2).some(t=>/\b(photo|picture|selfie|snapshot)\b/i.test(t.content||""))){await this.ledger.mark(id,"skipped");return;}
      await this.heartbeat(ext,"planning ("+chats.length+" chats)");
      if(!await this.control(ext,c.revision)){await this.ledger.mark(id,"cancelled");return;}
      const p=await this.providers.plan(cfg,turns,people,chat.mode,reply?null:daily);
      if(!p){await this.ledger.mark(id,"skipped");return;}
      if(!await this.control(ext,c.revision)){await this.ledger.mark(id,"cancelled");return;}
      await this.ledger.mark(id,"generating");
      await this.heartbeat(ext,"generating image");
      const result=await this.providers.image(cfg,p,people.find(x=>x.id===p.characterId));
      if(!await this.control(ext,c.revision)){await this.ledger.mark(id,"cancelled-after-generation");return;}
      await this.ledger.mark(id,"uploading");
      const row=await this.api.upload(chat.id,result.blob,result.model,p.prompt);
      await this.ledger.mark(id,"uploaded",{galleryId:row.id});
      if(!await this.control(ext,c.revision)){await this.ledger.mark(id,"gallery-only");return;}
      await this.api.deliver(chat,reply,p.characterId,row,p.prompt,id);
      await this.ledger.mark(id,"done");
      const fresh=await this.control(ext,c.revision);
      if(fresh){
        const key="photos/"+p.characterId;
        const list=Array.isArray(fresh[key])?fresh[key]:[];
        const patch={[key]:[{path:row.url,id:row.id,caption:p.prompt,chat:chat.id,at:Date.now()},...list.filter(x=>x.path!==row.url)].slice(0,80)};
        if(!reply&&dayKey)patch[dayKey]={at:Date.now()};
        await this.api.patch(ext,patch);
      }
      this.resultAt=Date.now();this.resultChat=chat.id;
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
    const ledger=new Ledger(dir);await ledger.init();
    const worker=new Worker(new Marinara(),ledger);
    console.log("Native Chroma worker started (Node.js, no browser)");
    while(!stopping){
      try{await worker.tick();}catch(e){console.warn("Worker check failed:",e.status||e.name);}
      if(!stopping)await sleep(6000);
    }
  }finally{await release();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error("Worker startup failed:",e.code||e.name);process.exitCode=1;});
