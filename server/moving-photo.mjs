// Explicit foreground action only. A clip never enters automatic photo
// detection, state learning, retries or the still-image adapter.
import {parse} from "./api.mjs";
import {jobKey,LedgerWriteError} from "./ledger.mjs";
import {galleryReference} from "./outfit-references.mjs";
import {videoPath} from "./live-models.mjs";
import {clipModel,renderClip,inspectClip} from "./spicy-api.mjs";
import {motionDirection} from "./providers.mjs";
import {mentionsMinor} from "./adult-rules.mjs";
import {reservedTime} from "./companion.mjs";

export function validClip(req,chat){
  return req.confirm===true&&videoPath(req.model)&&typeof req.galleryId==="string"&&
    !!req.galleryId&&req.galleryId.length<=512&&typeof req.path==="string"&&req.path.length<=512&&
    req.path.startsWith("/api/gallery/file/"+encodeURIComponent(chat)+"/")&&
    /^[a-z0-9_. -]+\.(png|jpe?g|webp)$/i.test(req.path.split("/").at(-1))&&req.path.split("/").length===6;
}
async function sourceFor(api,chat,req){
  const rows=(await api.gallery(chat.id)).filter(r=>r?.id===req.galleryId);
  if(rows.length!==1||rows[0].url!==req.path||rows[0].provider!=="chroma-likeness")return null;
  galleryReference(rows,chat.id,req.galleryId,api.config.origin);
  const matches=a=>a?.type==="image"&&a.url===req.path&&a.galleryId===req.galleryId;
  const reply=await api.findMessage(chat.id,m=>parse(m.extra)?.attachments?.some(matches));
  const e=parse(reply?.extra)||{};
  if(!reply||!["assistant","character","model","narrator"].includes(reply.role)||!e.chromaLikeness||
    e.hiddenFromAI||e.hiddenFromAICharacterIds?.length||e.likenessLocked||e.handyPicture?.state==="drawing")return null;
  const a=e.attachments.find(matches),cast=a.likenessCast||e.likenessCast;
  const scene=a.prompt||rows[0].prompt;
  if(typeof scene!=="string"||!scene.trim()||mentionsMinor(scene)||!Array.isArray(cast)||!cast.length||
    cast.length>2||cast.some(id=>typeof id!=="string"||!id||id.length>512))return null;
  const members=parse((await api.chat(chat.id)).characterIds,[]);
  if(!Array.isArray(members)||cast.some(id=>!members.includes(id.split("~friend~")[0])))return null;
  return {scene,cast,reply};
}

export async function runClip(worker,ext,s,c,cfg,{chat,req},finish){
  const {api,ledger}=worker;
  const id=jobKey("moving-photo",chat.id,req.id);
  const selected=config=>config?.videoOn!==false&&(config?.charGallery!=="off"||req.saveVideo===true)&&(config?.models?.video??clipModel)===req.model;
  const key=(process.env.CHROMA_SPICYAPI_KEY||s.config.spicyKey||"").trim();
  if(!selected(s.config)||!key)return finish("Check video model and SpicyAPI key");
  if(ledger.state.jobs[id])return finish(ledger.state.jobs[id].status);
  if(reservedTime(worker.quiet)||await worker.nativeBusy(chat.id))return;
  const used=worker.usage();
  if(used.claims>=worker.limit||used.text>=worker.providerLimits.text||used.image>=worker.providerLimits.image)
    return finish("provider allowance reached");
  const allowed=async()=>{
    const now=await worker.control(ext,c.revision);
    return !!now&&!now.serverRuntime.paused&&selected(now.config)&&
      (now.serverRuntime.scope==="all"||now.serverRuntime.chatIds?.includes(chat.id)||req.once===true)&&
      JSON.stringify(now["serverManual/"+chat.id])===JSON.stringify(req)&&now["serverManualCancel/"+chat.id]?.id!==req.id;
  };
  try{
    const before=await sourceFor(api,chat,req);
    if(!before)return finish("Choose a visible Chroma photo from this chat");
    const uri=await worker.frameReference(req.path);
    if(!uri)return finish("Photo unavailable");
    const same=async()=>JSON.stringify(await sourceFor(api,chat,req))===JSON.stringify(before);
    if(worker.spool)await worker.spool.capacity();
    if(!await allowed()||reservedTime(worker.quiet))return finish("cancelled");
    if(!await ledger.claim(id,{kind:"animate",chat:chat.id,accountingVersion:1}))return finish("already attempted");
    let clipSchema;
    try{clipSchema=await inspectClip(req.model,key,worker.clipFetcher);}
    catch(error){
      const status="video model unavailable or incompatible";
      await ledger.mark(id,"skipped",{stage:status,httpStatus:error.status||null});
      return finish(status);
    }
    if(!await allowed()||reservedTime(worker.quiet)||!await same()){
      await ledger.mark(id,"cancelled");return finish("cancelled");
    }
    await worker.heartbeat(ext,"planning motion");
    await ledger.mark(id,"planning",{textSubmittedAt:Date.now()});
    const motion=await motionDirection(cfg,before.scene,chat.mode==="conversation",worker.clipFetcher);
    const ready=async()=>!reservedTime(worker.quiet)&&await allowed()&&!await worker.nativeBusy(chat.id);
    if(!await ready()||!await same()||uri!==await worker.frameReference(req.path)){
      await ledger.mark(id,"cancelled");return finish("cancelled");
    }
    await worker.heartbeat(ext,"animating photo");
    await ledger.mark(id,"generating",{imageSubmittedAt:Date.now()});
    const result=await renderClip({model:req.model,clipSchema,prompt:motion,references:[uri]},key,worker.clipFetcher,{id,allowed:ready});
    const spool=worker.spool?await worker.spool.save(id,result.blob):null;
    await ledger.mark(id,"rendered",{spool,cost:result.cost});
    if(!await allowed()||!await same()){
      await ledger.mark(id,"cancelled-after-generation");return finish("cancelled-after-generation");
    }
    await ledger.mark(id,"uploading");
    const owner=before.cast[0].split("~friend~")[0];
    const row=await api.uploadVideo(owner,result.blob,result.model,motion);
    await ledger.mark(id,"uploaded",{galleryId:row.id,galleryUrl:row.url});
    if(!await allowed()||!await same()||await worker.nativeBusy(chat.id)){
      await ledger.mark(id,"gallery-only");return finish("gallery-only");
    }
    await ledger.mark(id,"delivering");
    await api.deliver(chat,before.reply,owner,row,motion,id,before.cast,"",{action:"append"},true);
    await ledger.mark(id,"done");
    await worker.cleanupSpool(id);
    worker.resultChat=chat.id;worker.resultAt=Date.now();worker.results.set(chat.id,worker.resultAt);
    while(worker.results.size>64)worker.results.delete(worker.results.keys().next().value);
  }catch(error){
    if(error instanceof LedgerWriteError)throw error;
    const job=ledger.state.jobs[id];
    if(!job)return finish("Check the source photo and worker storage");
    const status=error.cancelled?"cancelled":"needs-review";
    await ledger.mark(id,status,{stage:job.status,httpStatus:error.status||null});
    return finish(status);
  }
  await finish("done");
  await worker.heartbeat(ext,"moving photo delivered");
}
