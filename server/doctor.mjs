import { Marinara } from "./api.mjs";
import { settings } from "./probe.mjs";
import { validate } from "./providers.mjs";
import { budgetLimit,providerLimits,quietHours,scopeChats } from "./worker.mjs";
import { access,readFile,statfs } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
// Read-only preflight. Never sends a provider request or prints chat records, URLs or secrets.
export async function doctor(api,env=process.env,fs={access,readFile,statfs}){
 const checks=[];
 const add=(name,ok,detail)=>checks.push({name,ok,detail});
 let ext,shared,chats;
 try{ext=await api.extension();add("approved extension",true,"Exactly one approved full-page extension");}
 catch(e){add("approved extension",false,e.status?"HTTP "+e.status:"Import and approve one Chroma Likeness extension; check authentication");}
 if(ext){
  try{
   shared=await api.storage(ext);
   add("shared storage",true,"Readable");
   const bytes=Buffer.byteLength(JSON.stringify(shared));
   add("storage headroom",bytes<850000,bytes+" bytes of upstream 1000000-byte limit");
  }catch(e){add("shared storage",false,e.status?"HTTP "+e.status:"Storage unreadable");}
 }
 if(shared){
  if(env.CHROMA_REDPILL_VISION_MODEL?.trim())add("RedPill vision",!!env.CHROMA_REDPILL_KEY?.trim(),env.CHROMA_REDPILL_KEY?.trim()?"configured, not authenticated":"RedPill vision requires CHROMA_REDPILL_KEY");
  try{const cfg=validate(shared.config||{},env);add("provider configuration",true,cfg.provider+" text / "+cfg.imageProvider+" images (credentials present, not authenticated)");}
  catch(e){add("provider configuration",false,e.message);}
  const c=shared.serverRuntime;
  add("native mode",true,c?.enabled?(c.protocol==="native-v1"?(c.paused?"paused":"enabled"):"legacy protocol; re-enable from extension"):"standby; enable after deployment");
 }
 try{
  chats=await api.chats();if(!Array.isArray(chats))throw Error("Expected array");
  add("chat listing",true,chats.length+" chats");
  if(shared){
   const c=shared.serverRuntime||{scope:"all"};
   const scoped=scopeChats(chats,c.enabled?c:{scope:"all"});
   add("eligible chats",true,scoped.length+" eligible in scope");
   if(scoped.length){
    const first=scoped[0];
    await api.turns(first.id,1);
    add("message history",true,"Sample history readable");
    if(api.generationStatus){await api.generationStatus(first.id);add("native generation status",true,"Coordination endpoint readable");}
   }
  }
 }catch(e){add("chat / message API",false,e.status?"HTTP "+e.status:"Unexpected API response");}
 try{const jobs=budgetLimit(env.MAX_JOBS_PER_24H),limits=providerLimits(env,jobs);add("job allowance",true,jobs+" claims / "+limits.text+" text / "+limits.image+" image attempts per rolling 24 hours");}
 catch(e){add("job allowance",false,e.message);}
 try{add("provider reservations",true,quietHours(env.CHROMA_QUIET_HOURS).length+" local-time windows");}catch(e){add("provider reservations",false,e.message);}
 const dir=env.DATA_DIR||"/data";
 try{
  await fs.access(dir,constants.R_OK|constants.W_OK);
  const disk=await fs.statfs(dir);
  const free=Number(disk.bavail)*Number(disk.bsize);
  add("data volume",free>=64*1024*1024,"Writable permissions; "+Math.floor(free/1024/1024)+" MiB available");
 }catch{add("data volume",false,"Check writable volume ownership and free space");}
 try{
  const value=JSON.parse(await fs.readFile(join(dir,"ledger.json"),"utf8"));
  const valid=x=>x&&typeof x==="object"&&!Array.isArray(x);
  add("ledger",!!(valid(value.jobs)&&valid(value.cursors)),"Existing ledger structure");
 }catch(e){add("ledger",e.code==="ENOENT",e.code==="ENOENT"?"Not created yet":"Ledger unreadable; do not delete it");}
 return {ok:checks.every(c=>c.ok),checks};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const result=await doctor(new Marinara(settings()));console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1;}
 catch{console.error("Preflight failed: check MARINARA_URL and authentication settings");process.exitCode=1;}
}
