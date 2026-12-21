// Private Docker volume, one worker and one Marinara process. No provider secrets.
// The worker alone publishes requests. Only the process winning rename may submit.
import {readFile,writeFile,rename,unlink,lstat,readdir,link} from "node:fs/promises";
import {join} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import {checkedImage} from "./providers.mjs";

export const MEDIA_DIR="/chroma-media", DEADLINE=15*60_000;
const jobPattern=/^[a-f0-9]{64}$/;
const pathFor=(dir,id,suffix)=>{
  if(!jobPattern.test(id))throw Error("Invalid media job ID");
  return join(dir,id+"."+suffix);
};
async function remove(path){
  try{await unlink(path);}catch(e){if(e.code!=="ENOENT")throw e;}
}
async function publish(path,data,exclusive=false){
  const tmp=path+".tmp";
  await writeFile(tmp,data,{mode:0o600,flush:true});
  if(exclusive){try{await link(tmp,path);}finally{await remove(tmp);}}
  else await rename(tmp,path);
}
async function read(path,max){
  const info=await lstat(path);
  if(!info.isFile()||info.size>max)throw Error("Invalid media exchange file");
  return readFile(path);
}
async function exists(path){
  try{await lstat(path);return true;}catch(e){if(e.code==="ENOENT")return false;throw e;}
}
export async function ready(dir,provider){
  try{
    const data=JSON.parse(await read(join(dir,"ready"),1024));
    const age=Date.now()-data.at;
    return data.version===1&&age>=0&&age<15000&&Array.isArray(data.providers)&&data.providers.includes(provider);
  }catch{return false;}
}
export async function announce(dir,providers){
  await publish(join(dir,"ready"),JSON.stringify({version:1,at:Date.now(),providers}));
}
export async function takeResult(dir,id){
  const path=pathFor(dir,id,"result");
  if(!await exists(path))return null;
  const meta=JSON.parse(await read(path,2048));
  if(meta.status!=="done"){
    const error=Error("Marinara media job "+meta.status);
    if(Number.isInteger(meta.httpStatus))error.status=meta.httpStatus;
    error.cancelled=meta.status==="cancelled";
    throw error;
  }
  const blob=await checkedImage(new Blob([await read(pathFor(dir,id,"image"),30*1024*1024)],{type:meta.mime}));
  return {blob,model:meta.model};
}
export async function acknowledge(dir,id){
  for(const suffix of ["result","image","cancel"])await remove(pathFor(dir,id,suffix));
}
export async function exchange(dir,id,request,allowed,interval=1500){
  const expires=Date.now()+DEADLINE;
  if(!await ready(dir,request.provider)||!await allowed())throw Error("Shared media unavailable");
  // The durable ledger has already been charged. Never republish on timeout.
  for(const suffix of ["claimed","result","cancel"])if(await exists(pathFor(dir,id,suffix)))throw Error("Already submitted");
  await publish(pathFor(dir,id,"pending"),JSON.stringify({expires,request}),true);
  try{
    while(Date.now()<expires){
      if(!await allowed())throw Object.assign(Error("Media cancelled"),{cancelled:true});
      const result=await takeResult(dir,id);
      if(result)return result;
      await sleep(interval);
    }
    throw Error("Shared media timeout");
  }catch(e){
    await publish(pathFor(dir,id,"cancel"),"1").catch(()=>{});
    throw e;
  }
}
export async function serveOne(dir,render,shutdown,interval=500){
  const files=await readdir(dir);
  const pending=files.find(f=>/^[a-f0-9]{64}\.pending$/.test(f));
  if(!pending)return false;
  const id=pending.slice(0,64),path=s=>pathFor(dir,id,s);
  // Exclusive durable tombstone survives a host crash. A lost result goes to review.
  try{await writeFile(path("claimed"),"",{flag:"wx",mode:0o600,flush:true});}
  catch(e){if(e.code!=="EEXIST")throw e;await remove(path("pending"));return false;}
  const controller=new AbortController();
  let timer;
  try{
    const {expires,request}=JSON.parse(await read(path("pending"),20*1024*1024));
    await remove(path("pending"));
    const left=expires-Date.now();
    if(!Number.isSafeInteger(left)||left<=0||left>DEADLINE||await exists(path("cancel")))controller.abort();
    const signal=AbortSignal.any([controller.signal,shutdown,AbortSignal.timeout(Math.max(1,Math.min(DEADLINE,left||1)))]);
    timer=setInterval(()=>exists(path("cancel")).then(value=>{if(value)controller.abort();},()=>controller.abort()),interval);
    signal.throwIfAborted();
    const {blob,model}=await render(request,signal);
    signal.throwIfAborted();
    const image=await checkedImage(blob);
    await publish(path("image"),Buffer.from(await image.arrayBuffer()));
    await publish(path("result"),JSON.stringify({status:"done",mime:image.type,model}));
  }catch(e){
    await publish(path("result"),JSON.stringify({status:controller.signal.aborted?"cancelled":"failed",httpStatus:e.status}));
  }finally{
    clearInterval(timer);
    await remove(path("pending"));
  }
  return true;
}
// Retain uncollected output for one day. Never remove unknown files.
export async function expireMedia(dir,now=Date.now()){
  for(const name of await readdir(dir)){
    if(!/^[a-f0-9]{64}\.(pending|claimed|result|image|cancel)(\.tmp)?$/.test(name))continue;
    const path=join(dir,name);
    try{if(now-(await lstat(path)).mtimeMs>86400000)await remove(path);}
    catch(e){if(e.code!=="ENOENT")throw e;}
  }
}
