import { mkdir, readFile, writeFile, rename, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
export const jobKey = (...parts) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
export class LedgerWriteError extends Error {
  constructor(cause){super("Persistent job ledger write failed",{cause});this.name="LedgerWriteError";}
}
export class Ledger {
  constructor(dir) { this.dir=dir; this.path=join(dir,"ledger.json"); this.state={jobs:{},cursors:{}}; }
  async init() {
    await mkdir(this.dir,{recursive:true,mode:0o700});
    try { this.state=JSON.parse(await readFile(this.path,"utf8")); }
    catch(e) { if(e.code!=="ENOENT") throw e; }
    if(!this.state.jobs || typeof this.state.jobs!=="object" || Array.isArray(this.state.jobs) || !this.state.cursors || typeof this.state.cursors!=="object" || Array.isArray(this.state.cursors)) throw new Error("Invalid job ledger");
  }
  async save() {
    if(this.failed)throw new LedgerWriteError(new Error("Ledger already failed"));
    try{
    await writeFile(this.path+".tmp",JSON.stringify(this.state),{mode:0o600});
    const handle=await open(this.path+".tmp","r+");
    try { await handle.sync(); } finally { await handle.close(); }
    await rename(this.path+".tmp",this.path);
    const dir=await open(this.dir,"r");try{await dir.sync();}finally{await dir.close();}
    }catch(e){this.failed=true;throw new LedgerWriteError(e);}
  }
  async claim(id, metadata={}) {
    if (Object.hasOwn(this.state.jobs,id)) return false;
    this.state.jobs[id]={...metadata,status:"claimed",at:Date.now()};
    await this.save(); return true;
  }
  async mark(id,status,details={}) {
    this.state.jobs[id]={...this.state.jobs[id],...details,status,updated:Date.now()};
    await this.save();
    if(status==="skipped")console.info("Job skipped",id.slice(0,12),details.stage||"reason unavailable");
  }
  async cursor(id,value) { this.state.cursors[id]=value; await this.save(); }
  async maintenanceReceipt(id,record){
    this.state.maintenance??={};
    this.state.maintenance[id]=record;
    await this.save();
    return record;
  }
  async resetCursor(chat,requestId,revision,value){
    this.state.resets??={};
    const previous=this.state.resets[chat];
    if(previous?.id===requestId&&previous.revision===revision)return previous;
    const old=this.state.cursors[chat], oldAt=Date.parse(old?.createdAt||""), nextAt=Date.parse(value?.createdAt||"");
    if(!Number.isFinite(nextAt)||typeof value.id!=="string"||!value.id)throw Error("Invalid reset cursor");
    const advances=!Number.isFinite(oldAt)||nextAt>oldAt||(nextAt===oldAt&&value.id>old.id);
    if(advances)this.state.cursors[chat]=value;
    const receipt={id:requestId,revision,status:advances?"advanced":"already current",at:Date.now()};
    this.state.resets[chat]=receipt;
    await this.save();return receipt;
  }
  async recoverInterrupted() {
    let changed=false;
    for(const j of Object.values(this.state.jobs)){
      if(["claimed","planning","generating","rendered","uploading","uploaded","delivering"].includes(j.status)){
        j.stage=j.status;j.status="needs-review";j.updated=Date.now();changed=true;
      }
    }
    if(changed)await this.save();
  }
  recent(limit=12) {
    return Object.entries(this.state.jobs).sort((a,b)=>(b[1].updated||b[1].at||0)-(a[1].updated||a[1].at||0)).slice(0,limit).map(([id,j])=>({id:id.slice(0,12),kind:j.kind||"unknown",status:j.status,stage:j.stage||null,writerReason:typeof j.writerReason==="string"?j.writerReason.slice(0,120):null,recovery:typeof j.imageRecovery==="string"?j.imageRecovery.slice(0,80):null,cost:typeof j.cost==="number"?j.cost:null,textAt:j.textSubmittedAt||null,imageAt:j.imageSubmittedAt||null,at:j.updated||j.at||0,httpStatus:j.httpStatus||null,error:typeof j.error==="string"?j.error.slice(0,160):null,mirrorFailed:!!j.mirrorFailed,postDeliveryWarning:!!j.postDeliveryWarning,recoverablePhoto:!!j.spool,spoolCleanupWarning:!!j.spoolCleanupWarning}));
  }
  reviewJobs(limit=10,offset=0) {
    const jobs=Object.entries(this.state.jobs).filter(([,j])=>j.status==="needs-review"&&j.chat&&j.galleryId&&j.galleryUrl).sort((a,b)=>a[0].localeCompare(b[0]));
    if(!jobs.length)return [];
    const start=offset%jobs.length;
    return jobs.slice(start).concat(jobs.slice(0,start)).slice(0,Math.min(limit,jobs.length));
  }
  usage(now=Date.now()){
    const since=now-86400000;
    let claims=0,text=0,image=0;
    for(const j of Object.values(this.state.jobs)){
      if(j.kind==="clothing-reuse"||j.kind==="likeness-reuse")continue;
      if(Number(j.at)>since)claims++;
      // Older ledgers did not record submission timestamps; count their recent
      // claims conservatively until they age out of the rolling window.
      if(j.accountingVersion!==1){
        if(Number(j.at)>since){text++;image++;}
        continue;
      }
      if(Number(j.textSubmittedAt)>since)text++;
      // A second, insisting writer call is a separate provider attempt.
      for(const at of Array.isArray(j.textRetrySubmittedAt)?j.textRetrySubmittedAt:[j.textRetrySubmittedAt])if(Number(at)>since)text++;
      for(const at of Array.isArray(j.imageRetrySubmittedAt)?j.imageRetrySubmittedAt:[j.imageRetrySubmittedAt])if(Number(at)>since)image++;
      if(Number(j.imageSubmittedAt)>since)image++;
    }
    return {claims,text,image};
  }
  summary() {
    const counts={};for(const j of Object.values(this.state.jobs))counts[j.status]=(counts[j.status]||0)+1;
    return counts;
  }
}
// A volume lock prevents two processes on the same volume from running paid jobs.
// An unclean shutdown leaves the lock; operator must verify no worker remains.
export async function lock(dir) {
  await mkdir(dir,{recursive:true,mode:0o700});
  const path=join(dir,"worker.lock");
  const handle=await open(path,"wx",0o600);
  await handle.writeFile(String(process.pid)); await handle.close();
  return async()=>unlink(path);
}
