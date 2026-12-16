// Read-only volume audit. No network, image decoding, provider calls or file deletion.
import {readFile,readdir,lstat,statfs} from "node:fs/promises";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
const record=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const imageName=/^([a-f0-9]{64})\.image(\.tmp)?$/;
const MAX=30*1024*1024;
const QUOTA=512*1024*1024;
export async function volumeAudit(dir){
 const findings=[];
 const add=(severity,code,count=1)=>{if(count>0)findings.push({severity,code,count});};
 let ledger=null,ledgerBytes=0;
 try{
  const path=join(dir,"ledger.json"),info=await lstat(path);
  if(!info.isFile()||info.isSymbolicLink())throw Error("Invalid ledger file");
  ledgerBytes=info.size;
  if(info.size>64*1024*1024)throw Error("Ledger exceeds audit read limit");
  const raw=JSON.parse(await readFile(path,"utf8"));
  if(!record(raw)||!record(raw.jobs)||!record(raw.cursors)||Object.values(raw.jobs).some(j=>!record(j))||(raw.maintenance!==undefined&&(!record(raw.maintenance)||Object.values(raw.maintenance).some(j=>!record(j)))))throw Error("Invalid ledger structure");
  ledger=raw;
 }catch(e){add(e.code==="ENOENT"?"info":"error",e.code==="ENOENT"?"ledger-not-created":"ledger-unreadable");}
 let freeBytes=null;
 try{const fs=await statfs(dir);freeBytes=Number(fs.bavail)*Number(fs.bsize);if(!Number.isFinite(freeBytes))freeBytes=null;else if(freeBytes<64*1024*1024)add("warning","low-volume-space");}catch{add("warning","volume-space-unavailable");}
 const spool={files:0,bytes:0,temporary:0,temporaryBytes:0,orphaned:0,missing:0,sizeMismatch:0,unexpected:0};
 const seen=new Map();
 try{
  const path=join(dir,"spool"),info=await lstat(path);
  if(!info.isDirectory()||info.isSymbolicLink())throw Error("Invalid spool directory");
  const entries=await readdir(path,{withFileTypes:true});
  for(const entry of entries){
   const m=imageName.exec(entry.name);
   if(!m||!entry.isFile()){spool.unexpected++;continue;}
   const stat=await lstat(join(path,entry.name));
   if(!stat.isFile()||stat.isSymbolicLink()){spool.unexpected++;continue;}
   if(m[2]){spool.temporary++;spool.temporaryBytes+=stat.size;}
   else{spool.files++;spool.bytes+=stat.size;seen.set(m[1],stat.size);}
  }
 }catch(e){if(e.code!=="ENOENT")add("error","spool-listing-unavailable");}
 if(ledger){
  for(const [id,size] of seen){
   const meta=ledger.jobs[id]?.spool;
   if(!meta)spool.orphaned++;
   else if(!Number.isInteger(meta.bytes)||meta.bytes<1||meta.bytes>MAX||meta.bytes!==size)spool.sizeMismatch++;
  }
  for(const [id,j] of Object.entries(ledger.jobs))if(j.spool&&!seen.has(id))spool.missing++;
 }
 add("warning","orphaned-recovery-files",spool.orphaned);
 add("warning","temporary-recovery-files",spool.temporary);
 add("error","missing-recovery-files",spool.missing);
 add("error","recovery-size-mismatch",spool.sizeMismatch);
 add("warning","unexpected-spool-entries",spool.unexpected);
 if(spool.bytes+spool.temporaryBytes>QUOTA-MAX)add("warning","recovery-quota-near-limit");
 const maintenance={};
 if(ledger)for(const j of Object.values(ledger.maintenance||{})){
  const status=["claimed","done","needs-review","rejected"].includes(j.status)?j.status:"other";
  maintenance[status]=(maintenance[status]||0)+1;
 }
 return {ok:!findings.some(x=>x.severity==="error"),ledger:{readable:!!ledger,bytes:ledgerBytes,jobCount:ledger?Object.keys(ledger.jobs).length:null,trackedChats:ledger?Object.keys(ledger.cursors).length:null,maintenance},volume:{freeBytes},spool,findings,limitations:"Metadata and file sizes only; no checksum validation. Stop the worker for a stable snapshot."};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const report=await volumeAudit(process.env.DATA_DIR||"/data");console.log(JSON.stringify(report,null,2));if(!report.ok)process.exitCode=1;}
 catch{console.error("Volume audit failed");process.exitCode=1;}
}
