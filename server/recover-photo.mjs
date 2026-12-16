// Local recovery. No network or provider requests; no automatic replay.
import {Ledger} from "./ledger.mjs";
import {PhotoSpool} from "./recovery.mjs";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
const dir=process.env.DATA_DIR||"/data";
try{
 const l=new Ledger(dir);
 l.state=JSON.parse(await readFile(join(dir,"ledger.json"),"utf8"));
 const rows=Object.entries(l.state.jobs).filter(([,j])=>j.spool);
 const [action,id]=process.argv.slice(2);
 if(!action||action==="list"){
  console.log(JSON.stringify(rows.map(([id,j])=>({id,status:j.status,mime:j.spool.mime,bytes:j.spool.bytes,at:j.at})),null,2));
 }else if(action==="export"&&/^[a-f0-9]{64}$/.test(id||"")){
  const j=rows.find(([key])=>key===id)?.[1];
  if(!j)throw Error("No saved photo for that job");
  const blob=await new PhotoSpool(dir).read(id,j.spool);
  if(process.stdout.isTTY)throw Error("Redirect binary output to a file");
  process.stdout.write(Buffer.from(await blob.arrayBuffer()));
 }else if(action==="discard"&&/^[a-f0-9]{64}$/.test(id||"")&&process.argv.includes("--kernel-locked")&&process.argv.includes("--confirm")){
  const j=rows.find(([key])=>key===id)?.[1];
  if(!j)throw Error("No saved photo for that job");
  await new PhotoSpool(dir).remove(id);
  await l.mark(id,j.status,{spool:null,spoolDiscardedAt:Date.now()});
  console.log("Local recovery copy discarded; job history preserved.");
 }else throw Error("Use list, export FULL_JOB_ID, or documented locked discard command");
}catch(e){console.error("Recovery failed:",e.code||e.message);process.exitCode=1;}
