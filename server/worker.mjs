import {validClip,runClip} from "./moving-photo.mjs";
import {writerTool,validTool,runWriterTool} from "./writer-tools.mjs";
import {rememberOutfits,outfitChanged} from "./character-memory.mjs";
import {budgetLimit,providerLimits,quietHours,reservedTime,scheduledDelay,resolveCompanion,companionReport} from "./companion.mjs";
import {request as photoIntent,continuation,syncScene,linkedScene} from "./continuity.mjs";
import {tracker,sceneState,sceneFields,wardrobeCommand,applyCommand,collectOutfits,discover,prepareLooks,rememberLooks} from "./context.mjs";
import {editSpec,editorRoute} from "./editor-routing.mjs";
import { Marinara, parse, variantSource, hasHandyTag } from "./api.mjs";
import { Ledger, LedgerWriteError, jobKey } from "./ledger.mjs";
import { referenceCapacity, boundedBody, visionSettings, referenceId, editorId, validate, profile, profiles, initialPortrait, plan, image, imageRequest, WriterTruncation } from "./providers.mjs";
import { setTimeout as sleep } from "node:timers/promises";
import { readFileSync } from "node:fs";
import {everyReply} from "./photo-checks.mjs";
import {photoPolicy,storyTurn} from "./photo-policy.mjs";
export {automaticEligible,photoRequested} from "./photo-policy.mjs";
export const WORKER_VERSION=(()=>{try{return String(JSON.parse(readFileSync(new URL("./package.json",import.meta.url),"utf8")).version||"unknown").slice(0,32);}catch{return "unknown";}})();
import { MEDIA_DIR, ready, exchange, takeResult, acknowledge } from "./media-exchange.mjs";
import { recoverGalleryPhoto } from "./gallery-recovery.mjs";
import { PhotoSpool } from "./recovery.mjs";
import { reportPlanningIssue } from "./inspect-prompt.mjs";
import { pathToFileURL } from "node:url";
const eligible=c=>c?.id && ["conversation","roleplay","game"].includes(c.mode) && !(parse(c.metadata)||{}).internalAssistant;
export function scopeChats(chats,control) {
  return chats.filter(c=>eligible(c) && (control.scope==="all" || (control.chatIds||[]).includes(c.id)));
}
// Use stable IDs, not the API's changing last-activity order.
export function nextChat(chats,lastId){
  const ordered=chats.slice().sort((a,b)=>String(a.id)<String(b.id)?-1:String(a.id)>String(b.id)?1:0);
  return ordered.find(c=>String(c.id)>String(lastId||""))||ordered[0]||null;
}
// With many monitored chats, visit chats that changed since their last visit first
// (in stable ID order), so a new reply isn't stuck behind a full rotation. Every
// fourth pick still follows the plain rotation, so quiet chats (daily photos,
// settling replies) are never starved.
export const activityOf=c=>{const t=Date.parse(c?.updatedAt||c?.lastMessageAt||c?.updated_at||"");return Number.isFinite(t)?t:null;};
export function pickChat(chats,lastId,seen,turn){
  if(turn%4!==3){
    const changed=chats.filter(c=>{const t=activityOf(c);return t!==null&&seen.get(c.id)!==t;});
    if(changed.length)return nextChat(changed,lastId);
  }
  return nextChat(chats,lastId);
}
export function candidate(turns,control,chatId,cursor) {
  const m=turns.at(-1);
  if(!m || !m.id || m.role==="user" || !String(m.content||"").trim())return null;
  if(m.id===control.baselines?.[chatId] || m.id===cursor)return null;
  const at=Date.parse(m.createdAt||"");
  if(!Number.isFinite(at)||at<Number(control.enabledAt||Infinity))return null;
  const extra=parse(m.extra)||{};
  if(extra.chromaLikeness || extra.attachments?.some(a=>a.type==="image") || ["drawing","done"].includes(extra.handyPicture?.state))return null;
  return m;
}
const replyRoles=new Set(["assistant","character","model","narrator"]);
// Match the browser's 25-second grace period for an explicit Handy picture.
const handyPictureRequest=/<(?:handy\b[^>]*\bimg|pics)\s*=\s*["'][^"']+["']/i;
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
    const waitingForHandy=now-at<25000&&extra.handyPicture?.state!=="failed"&&handyPictureRequest.test(m.content);
    if(waitingForHandy||now-at<15000 || (extra.handyPicture?.state==="drawing"&&now-Number(extra.handyPicture.at||at)<600000))return {advance,reply:null,pending:true};
    if(extra.handyPicture?.state==="drawing"||(!storyTurn(m)&&extra.handyPicture?.state!=="failed")){advance=messageCursor(m);continue;}
    return {advance,reply:m,pending:false};
  }
  return {advance,reply:null,pending:false};
}
// Photo sets work in every chat type. Either a shot list (2–4 lines) or a count
// (2–4) with an optional premise or dare; one writer call plans every frame.
export function setTotal(req){
  return Array.isArray(req?.scenes)&&req.scenes.length?req.scenes.length:Number(req?.count);
}
export function validSet(req){
  const total=setTotal(req);
  if(!Number.isInteger(total)||total<2||total>4)return false;
  if(req.scenes!==undefined&&(!Array.isArray(req.scenes)||req.scenes.some(x=>typeof x!=="string"||!x.trim()||x.length>600)))return false;
  if(req.premise!==undefined&&(typeof req.premise!=="string"||req.premise.length>1800))return false;
  if(req.dare!==undefined&&(typeof req.dare!=="string"||req.dare.length>300))return false;
  return true;
}
// A manual request is immutable and scoped to a selected chat.
export function manualRequest(shared, chats, revision, now=Date.now(),lastId=null) {
  const requests=[];
  for(const chat of chats) {
    const req=shared["serverManual/"+chat.id], result=shared["serverManualResult/"+chat.id];
    if(!req || typeof req.id!=="string" || !req.id || req.id.length>128 ||
       req.revision!==revision || result?.id===req.id)continue;
    if(req.receipt===true&&typeof req.status==="string"){requests.push({chat,req,receipt:true});continue;}
    const kind=req.kind||"context";
    if(req.textOnly===true&&!writerTool(kind))continue;
    if(writerTool(kind)){
      if(!validTool(req))continue;
    }else if(kind==="animate"){
      if(!validClip(req,chat.id))continue;
    }else if(kind==="context"||kind==="variation"){
      if(typeof req.replyId!=="string"||!req.replyId||req.replyId.length>512)continue;
    }else if(kind==="retry"){
      if(req.confirm!==true||!Array.isArray(req.characterIds)||req.characterIds.length!==1||
         typeof req.characterIds[0]!=="string"||!req.characterIds[0]||req.characterIds[0].length>512||
         !(req.anchorRevision===null||typeof req.anchorRevision==="string"&&req.anchorRevision.length<=128))continue;
    }else if(kind==="scene"||kind==="set"){
      if((kind==="scene"?(typeof req.scene!=="string"||!req.scene.trim()||req.scene.length>1800):!validSet(req))||
         !Array.isArray(req.characterIds)||req.characterIds.length<1||req.characterIds.length>2||
         new Set(req.characterIds).size!==req.characterIds.length||
         (req.outfitKey!==undefined&&(kind!=="scene"||typeof req.outfitKey!=="string"||!/^o[a-z0-9]{1,40}$/i.test(req.outfitKey)))||
         (req.follow!==undefined&&(kind!=="scene"||typeof req.follow?.path!=="string"||!req.follow.path.startsWith("/api/gallery/file/"+chat.id+"/")||req.follow.path.length>400||/\.\.|[?#\\]/.test(req.follow.path)||typeof req.follow.caption!=="string"||req.follow.caption.length>600))||
         req.characterIds.some(id=>typeof id!=="string"||!id||id.length>512))continue;
    }else continue;
    if(!Number.isFinite(req.at)||req.at>now+60000)continue;
    requests.push({chat,req,expired:now-req.at>1800000,cancelled:shared["serverManualCancel/"+chat.id]?.id===req.id});
  }
  requests.sort((a,b)=>a.req.at-b.req.at||a.req.id.localeCompare(b.req.id));
  const index=requests.findIndex(x=>x.req.id===lastId);
  return requests[(index+1)%requests.length]||null;
}
export function manualTarget(turns,id,now=Date.now(),edit=null) {
  const m=turns.find(x=>x.id===id), extra=parse(m?.extra)||{};
  if(!m||!replyRoles.has(m.role)||(!edit?.target&&!String(m.content||"").trim())||!Number.isFinite(msgTime(m)))return {reason:"reply missing or empty"};
  if(extra.hiddenFromAI===true||extra.hiddenFromAICharacterIds?.length)return {reason:"reply is hidden"};
  if(edit&&extra.likenessLocked)return {reason:"unlock the photo first"};
  if(!edit&&(extra.chromaLikeness||extra.attachments?.some(a=>a.type==="image")||extra.handyPicture?.state==="done"))return {reason:"reply already pictured"};
  if(now-msgTime(m)<15000||extra.handyPicture?.state==="drawing")return {pending:true};
  return {reply:m};
}
export function dailyKey(date) {
  const h=date.getHours();
  const slot=h>=6&&h<11?"morning":h>=21||h<1?"night":"";
  if(!slot)return null;
  const d=new Date(date);if(h<1)d.setDate(d.getDate()-1);
  return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")+"/"+slot;
}
export {budgetLimit,providerLimits,quietHours,reservedTime};
export const pollDelay=failures=>scheduledDelay(failures);
// What went wrong, in at most 160 plain characters, with anything that looks like a key removed.
export function failureText(e){
  const text=[e?.message,e?.detail].filter(x=>typeof x==="string"&&x.trim()).join(": ");
  return text.replace(/[\u0000-\u001f\u007f]+/g," ").replace(/\b(bearer|key|token|secret|password)\b[\s=:]+\S+/gi,"$1 …").replace(/\s+/g," ").trim().slice(0,160);
}
export class Worker {
  constructor(api,ledger,providers={validate,profile,plan,image},limit=budgetLimit(process.env.MAX_JOBS_PER_24H)) {
    this.mediaDir=MEDIA_DIR;
    this.vision=visionSettings(process.env);
    this.api=api;this.ledger=ledger;this.providers=providers;this.lastChatId="";this.resultAt=0;this.resultChat="";this.results=new Map();this.limit=limit;this.manualLast=false;this.mode="standby";this.reviewAt=0;this.reviewOffset=0;this.startedAt=Date.now();this.spool=null;this.lastManualId=null;this.blocked=new Map();this.providerLimits=providerLimits(process.env,limit);this.quiet=quietHours(process.env.CHROMA_QUIET_HOURS);
  }
  async control(ext,revision) {
    const s=await this.api.storage(ext);
    return s.serverRuntime?.enabled===true && s.serverRuntime?.protocol==="native-v1" && s.serverRuntime.revision===revision ? s : null;
  }
  async recoverMedia(){
    if(!this.spool)return;
    for(const [id,j] of Object.entries(this.ledger.state.jobs)){
      if(!j.sharedMedia||j.status!=="needs-review"||j.spool||j.stage!=="generating"||
         Date.now()-j.imageSubmittedAt>86400000)continue;
      // Recover bytes only. Never replay a submission or guess at delivery.
      try{
        const result=await takeResult(this.mediaDir,id);
        if(!result)continue;
        const spool=await this.spool.save(id,result.blob);
        await this.ledger.mark(id,"needs-review",{spool,stage:"recovered shared image"});
        await acknowledge(this.mediaDir,id);
      }catch(e){if(e instanceof LedgerWriteError)throw e;}
    }
  }
  async reconcile() {
    if(!this.api.deliveryConfirmed||!this.ledger.reviewJobs)return 0;
    let count=0;
    const batch=this.ledger.reviewJobs(10,this.reviewOffset);
    this.reviewOffset+=batch.length;
    for(const [id,j] of batch){
      try {
        if(await this.api.deliveryConfirmed(j.chat,id,j.galleryUrl)){
          await this.ledger.mark(id,"done",{reconciled:true});
          if(this.spool&&j.spool){
            try{await this.spool.remove(id);await this.ledger.mark(id,"done",{spool:null});}
            catch(e){if(e instanceof LedgerWriteError)throw e;await this.ledger.mark(id,"done",{spoolCleanupWarning:true});}
          }
          this.resultAt=Date.now();this.resultChat=j.chat;this.results.delete(j.chat);this.results.set(j.chat,this.resultAt);
          while(this.results.size>64)this.results.delete(this.results.keys().next().value);
          count++;
        }
      }catch(e){if(e instanceof LedgerWriteError)throw e;console.warn("Delivery verification unavailable:",e.status||e.name);}
    }
    return count;
  }
  setBlocked(chatId,reason){
    this.blocked.delete(chatId);
    if(reason)this.blocked.set(chatId,{reason,at:Date.now()});
    while(this.blocked.size>32)this.blocked.delete(this.blocked.keys().next().value);
  }
  async resetBacklog(ext,shared,control){
    const requests=Object.entries(shared).filter(([key,req])=>key.startsWith("serverReset/")&&req&&typeof req.id==="string"&&req.id.length<=128&&req.id&&req.revision===control.revision&&req.pauseToken===control.pauseToken&&typeof control.pauseToken==="string"&&typeof req.messageId==="string"&&req.messageId.length<=512&&Number.isFinite(Date.parse(req.createdAt))&&shared["serverResetResult/"+key.slice(12)]?.id!==req.id);
    if(!requests.length)return;
    const chats=scopeChats(await this.api.chats(),control);
    for(const [key,req] of requests.slice(0,1)){
      const id=key.slice(12), resultKey="serverResetResult/"+id;
      let receipt=this.ledger.state.resets?.[id];
      if(!chats.some(c=>c.id===id))receipt={id:req.id,revision:control.revision,status:"outside scope",at:Date.now()};
      else if(receipt?.id!==req.id||receipt.revision!==control.revision){
        const latest=await this.api.findMessage(id,m=>m.id===req.messageId&&m.createdAt===req.createdAt);
        const current=await this.control(ext,control.revision);
        if(!current?.serverRuntime.paused||current.serverRuntime.pauseToken!==control.pauseToken||current[key]?.id!==req.id)return;
        receipt=latest?await this.ledger.resetCursor(id,req.id,control.revision,messageCursor(latest)):{id:req.id,revision:control.revision,status:"target no longer available",at:Date.now()};
      }
      if(["advanced","already current"].includes(receipt.status))this.setBlocked(id,null);
      await this.api.patch(ext,{[resultKey]:receipt});
    }
  }
  async nativeBusy(chatId){
    if(!this.api.generationStatus)return false; // injected test adapter only
    const status=await this.api.generationStatus(chatId);
    return status.active||status.translating;
  }
  usage(){return this.ledger.usage();}
  async frameReference(url){
    if(typeof url!=="string"||!url.startsWith("/api/gallery/file/")||!this.api.response)return null;
    const r=await this.api.response(url.split("?")[0]);
    const type=(r.headers.get("content-type")||"").split(";")[0];
    if(!/^image\/(png|jpeg|webp)$/.test(type))return null;
    const bytes=await boundedBody(r,8*1024*1024);
    if(!bytes.length||bytes.length>8*1024*1024)return null;
    return "data:"+type+";base64,"+bytes.toString("base64");
  }
  async cleanupSpool(id){
    if(this.spool&&this.ledger.state.jobs[id]?.spool){
      try{await this.spool.remove(id);await this.ledger.mark(id,"done",{spool:null});}
      catch(e){if(e instanceof LedgerWriteError)throw e;await this.ledger.mark(id,"done",{spoolCleanupWarning:true});}
    }
  }
  async heartbeat(ext,mode,extra={}) {
    this.mode=mode;
    const now=Date.now(), busyUntil=mode==="animating photo"?now+930000:mode.startsWith("planning")?now+150000:mode==="generating image"?now+(this.companion?.image?.provider==="comfyui"?630000:390000):0;
    const usage=this.usage();
    await this.api.patch(ext,{serverWorkerStatus:{companion:this.companion,at:now,busyUntil,mode,resultAt:this.resultAt,resultChat:this.resultChat,runtime:"node",workerVersion:WORKER_VERSION,photoActivity:this.photoActivity||null,galleryRecovery:this.spool?1:0,pictureActions:1,movingPhoto:1,clipSchemas:1,modelChecks:1,photoSets:2,diagnostics:1,writerTools:1,sceneFollow:1,cardVision:1,characterMemory:1,portraitRetry:true,visionProvider:this.vision.provider||"venice",likenessLearning:!!(!this.companion?.error&&this.vision.key&&this.vision.vision),startedAt:this.startedAt,blocked:Object.fromEntries(this.blocked),...extra,results:Object.fromEntries(this.results),jobs:this.ledger.summary?.()||{},recentJobs:this.ledger.recent?.(8)||[],budget:{limit:this.limit,used:usage.claims,text:{used:usage.text,limit:this.providerLimits.text},image:{used:usage.image,limit:this.providerLimits.image}}}});
  }
  async tick() {
    const ext=await this.api.extension(), s=await this.api.storage(ext), c=s.serverRuntime;
    // Snapshot once per tick so an in-flight job retains its original settings.
    const config=s.config||{};
    const settings=resolveCompanion(config);
    this.companion=companionReport(config,settings);
    this.checkAll=await everyReply(this.ledger.dir,config.serverChecks);
    this.companion.photoChecks=this.checkAll?"every eligible reply":"cues and initiative";
    if(config.companion||this.beforeCompanion){
      this.beforeCompanion??={limit:this.limit,providerLimits:this.providerLimits,quiet:this.quiet,vision:this.vision};
      if(!settings.error){
        const {limit,providerLimits,quiet,vision}=config.companion?settings:this.beforeCompanion;
        Object.assign(this,{limit,providerLimits,quiet,vision});
        if(!config.companion)this.beforeCompanion=null;
      }
    }
    this.pollSeconds=settings.seconds;
    if(Date.now()-(this.mediaReviewAt||0)>=30000){this.mediaReviewAt=Date.now();await this.recoverMedia();}
    // Server tests also run in standby, so the worker can be checked before monitoring is on.
    if(s.serverDiagnostic){
      const {processDiagnostic}=await import("./diagnostics.mjs");
      if(await processDiagnostic(this,ext,s,c,{version:WORKER_VERSION,fetcher:this.diagnosticFetcher})){await this.heartbeat(ext,"server test finished");return;}
    }
    if(!c?.enabled || c.protocol!=="native-v1" || !c.revision){await this.heartbeat(ext,"standby (native worker)");return;}
    if(Date.now()-this.reviewAt>=60000){this.reviewAt=Date.now();await this.reconcile();}
    // Local gallery recovery remains available when provider settings are invalid.
    if(c.paused===true && s.serverPhotoRecovery)await recoverGalleryPhoto(this,ext,s,c,scopeChats);
    if(settings.error){
      await this.heartbeat(ext,"Docker settings rejected",c.paused?{drainedRevision:c.revision,drainedToken:c.pauseToken||null,drainedAt:Date.now()}:{});
      return;
    }
    if(c.paused===true){await this.resetBacklog(ext,s,c);const {processWardrobeRequest}=await import("./maintenance.mjs");await processWardrobeRequest(this.api,this.ledger,ext,s,c,undefined,{
      config:this.vision,
      limits:{jobs:this.limit,...this.providerLimits},quiet:this.quiet
    });await this.heartbeat(ext,"paused (server owns automatic jobs)",{drainedRevision:c.revision,drainedAt:Date.now(),drainedToken:c.pauseToken||null});return;}
    const storageBytes=Buffer.byteLength(JSON.stringify(s));
    if(storageBytes>=850000){await this.heartbeat(ext,"storage near limit; new jobs paused",{storageBytes});return;}
    const allChats=await this.api.chats(), chats=scopeChats(allChats,c);
    // Explicit one-shot actions never expand automatic polling or learning scope.
    const manualChats=allChats.filter(chat=>{
      if(!eligible(chat))return false;
      if(c.scope==="all"||c.chatIds?.includes(chat.id))return true;
      const r=s["serverManual/"+chat.id];
      return r?.once===true&&(writerTool(r.kind)||["context","scene","variation","set","animate"].includes(r.kind));
    });
    if(!this.lastWasLearning&&Object.keys(s).some(k=>k.startsWith("serverLikeness/"))){
      const {processLikeness}=await import("./likeness-learning.mjs");
      this.lastWasLearning=await processLikeness(this,ext,s,c,chats,this.vision,this.visionFetcher);
      if(this.lastWasLearning){await this.heartbeat(ext,"processed likeness feedback");return;}
    }
    // Heart descriptions and outfit learning (0.10.0) share the learning turn with likeness feedback.
    if(!this.lastWasLearning&&Object.keys(s).some(k=>k.startsWith("serverCardVision/"))){
      const {processCardVision}=await import("./card-vision.mjs");
      this.lastWasLearning=await processCardVision(this,ext,s,c,chats,this.vision,this.visionFetcher);
      if(this.lastWasLearning){await this.heartbeat(ext,"processed card vision");return;}
    }
    this.lastWasLearning=false;
    let cfg;
    try{cfg=this.providers.validate(s.config||{});}catch(e){await this.heartbeat(ext,e.message);return;}
    const manual=this.manualLast&&chats.length?null:manualRequest(s,manualChats,c.revision,Date.now(),this.lastManualId);
    if(!manual&&!chats.length){await this.heartbeat(ext,"no eligible chats");return;}
    if(manual)this.lastManualId=manual.req.id;
    this.manualLast=Boolean(manual); // reserve every other tick for automatic background work
    this.chatSeen??=new Map();this.chatTurn=(this.chatTurn||0)+1;
    const chat=manual?.chat||pickChat(chats,this.lastChatId,this.chatSeen,this.chatTurn);
    if(!manual){this.lastChatId=chat.id;const t=activityOf(chat);if(t!==null)this.chatSeen.set(chat.id,t);}
    const active=async()=>{const now=await this.control(ext,c.revision);return !!now&&!now.serverRuntime.paused;};
    const linked=linkedScene(chats,chat,s);
    if(linked&&manual?.req.kind!=="animate"&&!writerTool(manual?.req.kind)){
      await syncScene(this.api,ext,s,chats,linked,this.ledger,active);
      if(!manual && linked.id===chat.id && parse(chat.metadata)?.sceneStatus==="concluded"){
        await this.heartbeat(ext,"monitoring "+chats.length+" chats");return;
      }
    }
    const retry=manual?.req.kind==="retry";
    const retryId=retry?jobKey("retry",chat.id,manual.req.id):null;
    const isSet=manual?.req.kind==="set"&&!manual.receipt;
    const setIds=isSet?Array.from({length:setTotal(manual.req)},(_,i)=>jobKey("set-frame",chat.id,manual.req.id,i)):[];
    const setIndex=setIds.findIndex(id=>!Object.hasOwn(this.ledger.state.jobs,id));
    // One planning job writes every frame; frames then need only an image call.
    // Sets queued by an older client with frames already claimed keep per-frame planning.
    const setPlanId=isSet?jobKey("set-plan",chat.id,manual.req.id):null;
    const setPlan=isSet?this.ledger.state.jobs[setPlanId]:null;
    const legacySet=isSet&&!setPlan&&setIds.some(id=>Object.hasOwn(this.ledger.state.jobs,id));
    const planningSet=isSet&&!legacySet&&!setPlan;
    const plannedFrame=isSet&&setPlan?.status==="done"&&setIndex>=0?setPlan.shots?.[setIndex]:null;
    const previousSetFailure=setPlan&&setPlan.status!=="done"?setPlanId:setIds.find(id=>this.ledger.state.jobs[id]&&this.ledger.state.jobs[id].status!=="done");
    const finishManual=async(status,writer)=>{
      if(manual){
        const fresh=await this.api.storage(ext), key="serverManual/"+chat.id;
        if(fresh[key]?.id!==manual.req.id||fresh[key]?.revision!==manual.req.revision)return;
        if(writer&&(fresh.serverRuntime?.revision!==c.revision||!fresh.serverRuntime.enabled||fresh.serverRuntime.paused||fresh["serverManualCancel/"+chat.id]?.id===manual.req.id)){
          writer=undefined;status="cancelled";
        }
        // Keep a small receipt, not the submitted scene, after completion.
        const job=retry&&this.ledger.state.jobs[retryId];
        const candidate=job?.status==="done"&&job.galleryId&&job.galleryUrl?{
          ["serverPortrait/"+chat.id]:{id:manual.req.id,person:job.person,anchorRevision:job.previousRevision,
            galleryId:job.galleryId,path:job.galleryUrl}
        }:{};
        await this.api.patch(ext,{...candidate,[key]:{id:manual.req.id,kind:manual.req.kind||"context",revision:manual.req.revision,at:manual.req.at,receipt:true,status},["serverManualResult/"+chat.id]:{id:manual.req.id,status,at:Date.now(),...(writer?{writer}:{})}});
      }
    };
    if(manual?.receipt){await finishManual(manual.req.status);return;}
    if(manual?.cancelled){await finishManual("cancelled");return;}
    if(manual?.expired){await finishManual("expired");return;}
    if(manual?.req.kind==="animate")return runClip(this,ext,s,c,cfg,manual,finishManual);
    if(writerTool(manual?.req.kind))return runWriterTool(this,ext,s,c,cfg,manual,finishManual);
    if(isSet&&previousSetFailure){const job=this.ledger.state.jobs[previousSetFailure];await finishManual("set stopped: "+(job.status==="skipped"&&job.stage||job.status));return;}
    if(isSet&&setPlan?.status==="done"&&setIndex>=0&&!plannedFrame){await finishManual("set stopped: planned frame missing");return;}
    if(isSet&&setIndex<0){await finishManual("set complete");return;}
    const variation=manual?.req.kind==="variation";
    const action=manual?.req.action;
    if(variation&&(!["replace","regenerate"].includes(action)||!manual.req.target||
       (action==="replace"&&manual.req.confirm!==true))){await finishManual("invalid picture selection");return;}
    // Roleplay and Game sets attach every frame to the same reply.
    const edit=variation?{action,target:manual.req.target}:isSet&&chat.mode!=="conversation"?{action:"append"}:action==="append"&&["context","scene"].includes(manual?.req.kind)?{action}:null;
    const direct=retry||manual?.req.kind==="scene"||isSet||variation;
    const cursor=this.ledger.state.cursors[chat.id];
    const since=Math.max(Number(c.enabledAt||Infinity),Number.isFinite(msgTime(cursor))?msgTime(cursor):0);
    const sceneReply=variation||(direct&&!retry&&chat.mode!=="conversation");
    const history=manual?{messages:direct&&!sceneReply&&!planningSet?[]:await this.api.turns(chat.id,128),complete:true}:this.api.recentHistory?await this.api.recentHistory(chat.id,since):{messages:await this.api.turns(chat.id),complete:true};
    if(!history.complete){this.setBlocked(chat.id,"history exceeds catch-up limit");await this.heartbeat(ext,"history catch-up exceeds page limit; review chat "+String(chat.id).slice(-6));return;}
    this.setBlocked(chat.id,null);
    const turns=history.messages;
    const more=!manual&&continuation(s,chat,turns,this.ledger.state.jobs);
    const selected=more?{reply:more.reply}:direct&&!sceneReply?{}:manual?manualTarget(turns,manual.req.replyId,Date.now(),edit):nextReply(turns,c,chat.id,cursor);
    if(manual && selected.reason){await finishManual(selected.reason);return;}
    if(manual && selected.pending){await this.heartbeat(ext,"manual request waiting for reply to settle");return;}
    // A reply that is still settling keeps its chat at the front of the queue.
    if(!manual&&selected.pending)this.chatSeen.delete(chat.id);
    if(!manual && selected.advance)await this.ledger.cursor(chat.id,selected.advance);
    const latest=selected.reply;
    if(variation){
      const source=variantSource(parse(latest.extra)||{},edit.target,chat.id);
      if(!source){await finishManual("selected photo changed or unavailable");return;}
      if(manual.req.editedScene!==undefined){
        const scene=manual.req.editedScene;
        if(typeof scene!=="string"||!scene.trim()||scene.length>1800){await finishManual("invalid edited scene");return;}
        source.scene=scene;
      }
      manual.req={...manual.req,...source};
    }
    const context=latest?turns.slice(0,turns.findIndex(m=>m.id===latest.id)+1):turns;
    const daily=s.config.daily==="on"&&chat.mode==="conversation"?dailyKey(new Date()):null;
    const dayKey=daily?"daily/"+chat.id+"/"+daily:null;
    const storyOff=!manual&&chat.mode!=="conversation"&&s.config.story==="off";
    if(latest&&storyOff){await this.ledger.cursor(chat.id,messageCursor(latest));}
    const reply=latest&&!storyOff?latest:null;
    const dailyId=dayKey&&!s[dayKey]?jobKey("daily",chat.id,daily):null;
    const automaticId=more?.id||(reply?jobKey("reply",chat.id,reply.id):null);
    const frameKey="nativeFrame/"+chat.id,previous=s[frameKey];
    const intent=!manual&&reply&&chat.mode==="conversation"?photoIntent(context,previous,s.config.serverSets==="on"):{};
    const frame=more?.frame||1;
    const series=intent.total>1;
    const continuing=more||intent.follow;
    const sourceCurrent=async()=>photoIntent(await this.api.turns(chat.id,32),previous,true).source===intent.source;
    // Explicit alternatives are idempotent per click. Ordinary first attempts
    // still share the automatic claim so concurrent checks cannot double bill.
    let id;
    if(planningSet)id=setPlanId;
    else if(isSet)id=setIds[setIndex];
    else if(edit)id=jobKey("picture-action",chat.id,manual.req.id);
    else if(retry)id=retryId;
    else if(direct)id=jobKey("scene",chat.id,manual.req.id);
    else if(reply)id=manual&&this.ledger.state.jobs[automaticId]?.status==="skipped"?
      jobKey("manual",chat.id,reply.id,manual.req.id):automaticId;
    else if(!manual&&dailyId&&!Object.hasOwn(this.ledger.state.jobs,dailyId)&&!selected.pending)id=dailyId;
    if(!id){await finishManual("no eligible reply");await this.heartbeat(ext,"monitoring "+chats.length+" chats");return;}
    const current=await this.control(ext,c.revision);
    if(!current || current.serverRuntime.paused===true)return;
    if(manual&&current["serverManual/"+chat.id]?.id!==manual.req.id)return;
    if(manual&&current["serverManualCancel/"+chat.id]?.id===manual.req.id){await finishManual("cancelled");return;}
    const stateKey="state/"+chat.id;
    s[stateKey]=current[stateKey]||{};
    const policy=!manual&&reply?photoPolicy(context,chat.mode,s.config,this.checkAll):null;
    const stateOnly=!!(policy&&!continuing&&!policy.eligible);
    const world=reply&&!direct?await tracker(this.api,chat,reply,s.config):undefined;
    const command=!manual&&reply&&wardrobeCommand(context);
    if(command||(!manual&&world)){
      const details=await this.api.chat(chat.id),members=parse(details.characterIds,[]);
      const roster=[];
      if(Array.isArray(members))for(const cid of members.slice(0,8)){
        const card=await this.api.character(cid);
        if(card.id!==cid)throw Error("Unexpected character identity");
        roster.push(...profiles(card,profile,s[stateKey]?.outfitKeys||{}));
      }
      let next=sceneState(s[stateKey]||{},roster,{},world);
      if(command)next=await applyCommand(this.api,command,roster,next,active);
      if(!await active())return;
      next=rememberOutfits(s[stateKey],next);
      if(JSON.stringify(next)!==JSON.stringify(s[stateKey])){
        await this.api.patch(ext,{[stateKey]:next});
        s[stateKey]=next;
      }
    }
    if(stateOnly&&s.config.serverMemory!=="on"){
      await this.ledger.cursor(chat.id,messageCursor(reply));await this.heartbeat(ext,"monitoring "+chats.length+" chats");return;
    }
    if(Object.hasOwn(this.ledger.state.jobs,id)){
      if(reply&&!manual&&!more)await this.ledger.cursor(chat.id,messageCursor(reply));
      await finishManual(this.ledger.state.jobs[id].status);await this.heartbeat(ext,"monitoring "+chats.length+" chats");return;
    }
    if((series||intent.follow)&&!await sourceCurrent()){
      if(!more)await this.ledger.cursor(chat.id,messageCursor(reply));
      return;
    }
    if(await this.nativeBusy(chat.id)){this.setBlocked(chat.id,"Marinara generating");await this.heartbeat(ext,"waiting for Marinara generation to finish");return;}
    if(reservedTime(this.quiet)){await this.heartbeat(ext,"reserved provider quiet hours");return;}
    const usage=this.usage();
    if(usage.claims>=this.limit){await finishManual("job limit reached");await this.heartbeat(ext,"daily job limit reached ("+this.limit+")");return;}
    if((!plannedFrame&&usage.text>=this.providerLimits.text)||(!stateOnly&&!planningSet&&usage.image>=this.providerLimits.image)){await finishManual("provider allowance reached");await this.heartbeat(ext,"provider allowance reached");return;}
    if(!stateOnly&&cfg.shared&&!await ready(this.mediaDir,cfg.imageProvider)){
      await this.heartbeat(ext,"waiting for Marinara shared media connection");return;
    }
    const allowed=async()=>{
      const now=await this.control(ext,c.revision);
      return !!now&&!now.serverRuntime.paused&&(!series||now.config.serverSets==="on")&&(!manual||(now["serverManual/"+chat.id]?.id===manual.req.id&&
        now["serverManualCancel/"+chat.id]?.id!==manual.req.id));
    };
    if(!await this.ledger.claim(id,{chat:chat.id,reply:reply?.id||null,kind:planningSet?"set-plan":isSet?"set-frame":edit?edit.action:retry?"retry":series?"auto-frame":direct?"scene":manual?"manual":reply?"reply":"daily",accountingVersion:1,...(series?{frame,total:intent.total}:{}),...(isSet&&!planningSet?{setId:manual.req.id,frame:setIndex+1,total:setIds.length}:{}),...(planningSet?{setId:manual.req.id,total:setIds.length}:{})})) {
      if(reply&&!manual&&!more)await this.ledger.cursor(chat.id,messageCursor(reply));
      await finishManual(this.ledger.state.jobs[id]?.status||"needs-review");return;
    }
    const reportPhoto=phase=>{
      this.photoActivity={chat:chat.id,id:id.slice(0,12),phase,at:Date.now(),revision:c.revision,
        manual:!!manual,kind:this.ledger.state.jobs[id]?.kind};
    };
    try {
      if(reply&&!manual&&!more)await this.ledger.cursor(chat.id,messageCursor(reply));
      const details=await this.api.chat(chat.id);
      const ids=parse(details.characterIds,[]);
      if(!Array.isArray(ids)||!ids.length){await this.ledger.mark(id,"skipped",{stage:"no character selected"});return;}
      const roots=direct?[...new Set(manual.req.characterIds.map(id=>id.split("~friend~")[0]))]:ids.slice(0,8);
      if(roots.some(id=>!ids.includes(id))){
        await this.ledger.mark(id,"skipped",{stage:"cast not in chat"});return;
      }
      const available=[],cards=new Map();
      for(const cid of roots){
        const card=await this.api.character(cid);
        if(card.id!==cid)throw new Error("Unexpected character identity");
        cards.set(cid,card);
        if(retry){
          const person=initialPortrait(card,manual.req.characterIds[0]);
          if(!person){await this.ledger.mark(id,"skipped",{stage:"ineligible portrait"});return;}
          if(person.previousRevision!==manual.req.anchorRevision){
            await this.ledger.mark(id,"skipped",{stage:"heart changed"});return;
          }
          available.push(person);
        }else available.push(...profiles(card,this.providers.profile,s["state/"+chat.id]?.outfitKeys||{},editorId(cfg)));
      }
      const dailyPhoto=!manual&&!reply&&daily;
      const primary=dailyPhoto&&available.filter(p=>!p.owner&&!p.group);
      const members=dailyPhoto&&available.filter(p=>p.owner&&available.some(root=>root.group&&root.id===p.owner));
      const people=dailyPhoto?[primary.find(p=>p.refs?.length)||primary[0]||members.find(p=>p.refs?.length)||members[0]]:
        direct?manual.req.characterIds.map(id=>available.find(p=>p.id===id)):available.slice(0,16);
      if(!people.length||people.some(p=>!p)){await this.ledger.mark(id,"skipped",{stage:"cast not in chat"});return;}
      if(direct&&people.some(p=>p.group)){
        await this.ledger.mark(id,"skipped",{stage:"select a group member"});return;
      }
      const spicy=cfg.imageProvider==="spicyapi"&&editSpec(cfg.edit);
      if(direct&&editorRoute(cfg,{},people).blocked){
        await this.ledger.mark(id,"skipped",{stage:"pair needs two hearts and a multi-image editor"});return;
      }
      if(!stateOnly)reportPhoto("planning");
      await this.heartbeat(ext,"planning ("+chats.length+" chats)");
      if(!await allowed()){await this.ledger.mark(id,"cancelled");return;}
      if(reservedTime(this.quiet)){await this.ledger.mark(id,"skipped",{stage:"reserved provider quiet hours started"});return;}
      if(plannedFrame)await this.ledger.mark(id,"planning");
      else await this.ledger.mark(id,"planning",{textSubmittedAt:Date.now(),...(retry?{
        person:people[0].id,previousRevision:people[0].previousRevision
      }:{})});
      const scene=retry?"Create a fresh, solo, fully clothed head-and-shoulders portrait of this fictional adult against a simple backdrop. Respect stated features and age. Choose a distinct interpretation of unspecified facial details. Variation "+id.slice(0,12)+" (do not draw text).":
        isSet?(legacySet?manual.req.scenes[setIndex]:manual.req.premise||manual.req.dare||manual.req.scenes?.join("\n")||""):manual?.req.scene;
      if(!retry)prepareLooks(people,s);
      const capture=Boolean(!manual&&reply);
      let skipStage=stateOnly?"state update only":"no usable photo plan",writerReason="",rejectedPrompt;
      const options={capture,pov:s.config.pov===true,heat:s.config.heat,asked:!!policy?.asked,
        policy:stateOnly||continuing?undefined:policy,includeReply:edit?.action==="append"&&(!direct||isSet)?reply?.id:undefined,onSkip:(reason,why)=>{skipStage=reason;writerReason=why||"";},
        onRejectedPrompt:details=>{rejectedPrompt=details;},
        onRetry:async()=>{
          // Reserve the insisting retry against the same rolling text allowance.
          if(this.usage().text>=this.providerLimits.text||reservedTime(this.quiet)||!await allowed())return false;
          const job=this.ledger.state.jobs[id];
          await this.ledger.mark(id,"planning",{textRetrySubmittedAt:[...(Array.isArray(job?.textRetrySubmittedAt)?job.textRetrySubmittedAt:[]),Date.now()]});
          return true;
        },
        frame:series?{index:frame,total:intent.total}:undefined,
        previousPhoto:continuing?{cast:previous.cast,scene:previous.scene}:manual?.req.follow?{cast:manual.req.characterIds,scene:manual.req.follow.caption}:undefined,stateOnly:!!stateOnly,tracker:world,rootIds:ids,discover:capture&&s.config.autoFriends!=="off",
        caption:chat.mode==="conversation"&&s.config.photoText!=="off"&&!retry,
        ...(planningSet?{set:{count:setIds.length,scenes:manual.req.scenes,premise:manual.req.premise,dare:manual.req.dare}}:{})};
      const p=plannedFrame?{...structuredClone(plannedFrame),text:setIndex===0?setPlan.caption||"":""}:
        await this.providers.plan(cfg,direct&&!planningSet?[]:context,people,chat.mode,manual||reply?null:daily,undefined,retry?{}:s[stateKey]||{},Boolean(manual),direct?{scene,characterIds:manual.req.characterIds}:null,options);
      if(!await allowed()){await this.ledger.mark(id,"cancelled");return;}
      // "Picture her in it": the chosen saved outfit is worn, whatever the writer suggested.
      if(direct&&manual.req.outfitKey&&p&&p.picture!==false&&!p.set){
        const person=people[0],item=person?.closet?.find(x=>x.key===manual.req.outfitKey);
        if(!item){await this.ledger.mark(id,"skipped",{stage:"saved outfit missing"});return;}
        p.outfits={...p.outfits,[person.id]:item.outfit};p.outfitKeys={...p.outfitKeys,[person.id]:item.key};delete p.changeOutfit;
      }
      if(continuing&&p&&p.picture!==false){
        const target=p.characterIds||[p.characterId];
        if(previous.cast?.length!==target.length||target.some(x=>!previous.cast.includes(x))){
          await this.ledger.mark(id,"skipped",{stage:"follow-up cast changed"});return;
        }
      }
      // A user may have restored a different outfit during planning or rendering.
      let expectedWear=s[stateKey];
      const editedWear=new Set();
      if(capture&&p?.updates){
        const fresh=await this.control(ext,c.revision);
        if(!fresh||fresh.serverRuntime.paused){await this.ledger.mark(id,"cancelled");return;}
        const patch=rememberLooks(people,p.updates.looks,fresh);
        const before=fresh[stateKey]||{};
        // A phone edit made while the writer was running wins over that response.
        const updates={...p.updates};
        for(const field of sceneFields)if(before[field]!==s[stateKey]?.[field])delete updates[field];
        for(const person of people)if(outfitChanged(expectedWear,before,person.id)){
          editedWear.add(person.id);
        }
        const next=sceneState(before,people.filter(person=>!editedWear.has(person.id)),updates);
        if(command&&command.action==="wear"&&command.speaker&&!editedWear.has(command.speaker)&&before.outfitKeys?.[command.speaker]){
          const id=command.speaker;
          const item=people.find(x=>x.id===id)?.closet?.find(x=>x.key===before.outfitKeys[id]);
          if(item&&item.title.toLowerCase()===command.title.toLowerCase()){
            next.outfits[id]=item.outfit;next.outfitKeys[id]=item.key;
          }
        }
        expectedWear=rememberOutfits(before,next);
        if(JSON.stringify(before)!==JSON.stringify(expectedWear))patch[stateKey]=expectedWear;
        if(Object.keys(patch).length)await this.api.patch(ext,patch);
        if(s.config.serverCollect==="on"&&updates.outfits){
          try{
            await collectOutfits(this.api,people,before,expectedWear,updates.outfits,async(person,outfit)=>{
              const now=await this.control(ext,c.revision);
              return now?.config?.serverCollect==="on"&&!now.serverRuntime.paused&&now[stateKey]?.outfits?.[person]===outfit;
            });
          }catch{console.warn("Closet collection unconfirmed for job",id.slice(0,12));}
        }
        try{
          const group=await discover(this.api,s.config,{...chat,characterIds:ids,userName:details.userName||chat.userName},available,context,p.updates.newPeople,async()=>{
            const latest=await this.control(ext,c.revision);
            return !!latest&&scopeChats([chat],latest.serverRuntime).length>0&&latest.config?.autoFriends!=="off"&&JSON.stringify(latest?.config?.friendSkip)===JSON.stringify(s.config.friendSkip)&&await allowed();
          },p.updates.userName,p.updates.groupCard);
          if(group)console.log("Group card confirmed for job",id.slice(0,12));
        }catch{console.warn("Friend save unconfirmed for job",id.slice(0,12));}
      }
      if(planningSet&&p?.set){
        await this.ledger.mark(id,"done",{shots:p.shots,caption:p.caption||""});
        await this.api.patch(ext,{["serverSetProgress/"+chat.id]:{id:manual.req.id,completed:0,total:setIds.length,at:Date.now()}}).catch(()=>{});
        console.log("Planned a "+p.shots.length+"-photo set "+id.slice(0,12));
        await this.heartbeat(ext,"photo set planned");return;
      }
      if(planningSet&&p&&p.picture!==false)throw new Error("Writer returned no usable photo set");
      if(!p||p.picture===false||stateOnly){
        const shot=rejectedPrompt?.frame;
        const error=rejectedPrompt?"Age check flagged the writer's prompt"+(shot?" for photo "+shot.index+" of "+shot.total:"")+
          ". No image submitted for this job."+(intent.setsDisabled?" Conversation photo sets are off.":""):"";
        await this.ledger.mark(id,"skipped",{stage:skipStage,...(writerReason?{writerReason}:{}),...(error?{error}:{})});
        console.log("Skipped "+id.slice(0,12)+": "+skipStage+(writerReason?" ("+writerReason+")":"")+(error?" "+error:""));
        if(rejectedPrompt)await reportPlanningIssue(this.ledger.dir,id,rejectedPrompt);
        return;
      }
      if((p.characterIds||[p.characterId]).some(key=>people.find(person=>person.id===key)?.group)){
        await this.ledger.mark(id,"skipped",{stage:"select a group member"});return;
      }
      if(await this.nativeBusy(chat.id)){await this.ledger.mark(id,"skipped",{stage:"Marinara generation restarted"});return;}
      if(reservedTime(this.quiet)){await this.ledger.mark(id,"skipped",{stage:"reserved provider quiet hours started"});return;}
      if(this.spool)await this.spool.capacity();
      reportPhoto("generating");
      await this.heartbeat(ext,"generating image");
      const pictured=p.characterIds||[p.characterId];
      if(direct&&(pictured.length!==manual.req.characterIds.length||manual.req.characterIds.some(id=>!pictured.includes(id))))throw new Error("Planned cast differs from requested cast");
      const cast=pictured.map(id=>people.find(x=>x.id===id));
      if(cast.some(x=>!x||x.group))throw new Error("Unknown planned character");
      const route=editorRoute(cfg,p,cast);
      if(route.blocked){
        await this.ledger.mark(id,"skipped",{stage:"pair needs two hearts and a multi-image editor"});return;
      }
      // "Another 📸", as on main: the picked photo is a reference, so its place, light and
      // outfit carry over. It never counts as a likeness view for learning.
      let followed=false;
      if(manual?.req.follow&&cast.length===1&&(cfg.edit||cfg.imageProvider==="comfyui")){
        // Requests send at most 3 pictures of one person (spicyRequest/imageRequest cut there).
        // The picked photo is what was asked for, so it replaces the last extra heart rather
        // than being cut off the end (before 0.9.1 a heart with two extras lost it).
        const room=Math.min(3,referenceCapacity(cfg)),data=room>1||!cast[0].refs.length?await this.frameReference(manual.req.follow.path).catch(()=>null):null;
        if(data){
          cast[0]={...cast[0],refs:[...(cast[0].refs||[]).slice(0,room-1),data]};followed=true;p.followPhoto=true;
          p.prompt+=" Continue from the "+(cast[0].refs.length>1?"last ":"")+"reference photo: the same place, light and outfit, one step bolder, in a new pose and framing.";
        }
      }
      // A manual or automatic set can reuse its first delivered frame before
      // the user has saved a heart. A separate "More!" uses the most recent
      // verified delivery. Never trust a URL supplied by chat or shared state.
      const referenceJob=plannedFrame&&setIndex>0?setIds[0]:
        more?jobKey("reply",chat.id,reply.id):intent.follow?previous.job:null;
      const source=referenceJob&&this.ledger.state.jobs[referenceJob];
      if(source?.status==="done"&&source.chat===chat.id&&(source.referencePerson===pictured[0]||
         (!source.referencePerson&&plannedFrame&&setPlan.shots[0].characterId===pictured[0]&&(setPlan.shots[0].characterIds?.length||1)===1))&&cast.length===1&&
         !cast[0].refs?.length&&(cfg.edit||cfg.imageProvider==="comfyui")&&
         source.galleryUrl?.startsWith("/api/gallery/file/"+chat.id+"/")&&!/\.\.|[%?#\\]/.test(source.galleryUrl)){
        const first=await this.frameReference(source.galleryUrl).catch(()=>null);
        if(first){
          cast[0]={...cast[0],refs:[first]};followed=true;
          p.prompt+=" Continue from the reference photo: the same person, place, light and outfit, in a new pose and framing.";
          await this.ledger.mark(id,"planning",{frameReference:true});
        }
      }
      let filedOutfit;
      if(!retry&&!p.changeOutfit)for(const [index,person] of cast.entries()){
        const state=s["state/"+chat.id]||{};
        const key=p.outfitKeys?.[person.id]||(!p.outfits?.[person.id]&&state.outfitKeys?.[person.id]);
        if(!key||!person.closet?.some(item=>item.key===key))continue;
        if(cast.length===1)filedOutfit=key;
        const {closetPatch}=await import("./wardrobe.mjs");
        const owner=person.owner||person.id;
        const item=closetPatch(cards.get(owner),person.id).map[key];
        if(!item?.nativeConditioning&&!item?.nativeGuidance)continue;
        const latest=closetPatch(await this.api.character(owner),person.id).map[key];
        if(JSON.stringify(latest)!==JSON.stringify(item))throw Error("Clothing selection changed");
        const {approvedGuidance}=await import("./clothing-memory.mjs");
        const guidance=approvedGuidance(this.ledger,item,chat.id,person.id,key);
        if(guidance)(p.guidance??=[]).push({...guidance,index});
        if(cast.length===1&&item.nativeConditioning&&referenceCapacity(cfg)>1&&(!spicy||person.refs?.length)&&
          !(cfg.imageProvider==="comfyui"&&cfg.comfyOrigin&&!/klein|flux[-_.]?2/i.test(cfg.edit))){
          const {clothingReference}=await import("./clothing-learning.mjs");
          const data=await clothingReference(this.api,this.ledger,item,chat.id,person.id,key,cfg.imageProvider);
          if(data)p.clothing={data,description:item.outfit};
        }
      }
      if(cfg.imageProvider==="spicyapi"||cfg.imageProvider==="comfyui"||cfg.live){
        cfg={...cfg,jobId:id,allowed:async()=>!reservedTime(this.quiet)&&await allowed()};
      }
      // Recovery retries (shorter prompt after a length error, uncensored model after a
      // refusal) are second paid image calls: reserved, recorded and stopped by pause.
      cfg={...cfg,promptLimits:this.ledger.state.promptLimits||{},onImageRetry:async plan=>{
        if(plan.reason==="prompt length")this.ledger.state.promptLimits={...(this.ledger.state.promptLimits||{}),[plan.request.provider+"|"+plan.model]:plan.limit};
        if(this.usage().image>=this.providerLimits.image||reservedTime(this.quiet)||!await allowed()){await this.ledger.save();return false;}
        const job=this.ledger.state.jobs[id];
        await this.ledger.mark(id,"generating",{imageRetrySubmittedAt:[...(Array.isArray(job?.imageRetrySubmittedAt)?job.imageRetrySubmittedAt:[]),Date.now()],
          imageRecovery:plan.reason+" → "+(plan.reason==="prompt length"?plan.limit+" characters":plan.model)});
        console.log("Image retry "+id.slice(0,12)+": "+plan.reason);
        return true;
      }};
      if(series||intent.follow){
        if(!await sourceCurrent()){
          await this.ledger.mark(id,"cancelled",{stage:"conversation changed"});return;
        }
      }
      // Handy may have claimed the reply during planning. Check before a paid
      // render, including Conversation mode where delivery posts a new message.
      if(reply&&!edit&&hasHandyTag(reply)){
        const current=await this.api.findMessage(chat.id,m=>m.id===reply.id);
        const target=manualTarget(current?[current]:[],reply.id);
        if(!target.reply||current.content!==reply.content||current.activeSwipeIndex!==reply.activeSwipeIndex){
          await this.ledger.mark(id,"skipped",{stage:target.reason||(target.pending?"Handy picture pending":"reply changed")});
          return;
        }
      }
      const request=cfg.shared?imageRequest(cfg,p,cast):null;
      if(!await allowed()||reservedTime(this.quiet)){await this.ledger.mark(id,"cancelled");return;}
      await this.ledger.mark(id,"generating",{imageSubmittedAt:Date.now(),sharedMedia:!!cfg.shared});
      let lastBeat=Date.now();
      const result=cfg.shared?await exchange(this.mediaDir,id,request,async()=>{
        if(Date.now()-lastBeat>30000){await this.heartbeat(ext,"generating image");lastBeat=Date.now();}
        return !reservedTime(this.quiet)&&await allowed();
      }):await this.providers.image(cfg,p,cast.length===1?cast[0]:cast);
      if(this.spool){
        const saved=await this.spool.save(id,result.blob);
        await this.ledger.mark(id,"rendered",{spool:saved});
        if(cfg.shared)await acknowledge(this.mediaDir,id).catch(()=>{});
      }
      if(!await allowed()){await this.ledger.mark(id,"cancelled-after-generation");return;}
      await this.ledger.mark(id,"uploading");
      reportPhoto("posting");
      await this.heartbeat(ext,"posting photo").catch(()=>{});
      const row=await this.api.upload(chat.id,result.blob,result.model,p.prompt);
      const solo=!followed&&!result.written&&result.usedHeart!==false&&cast.length===1&&cast[0].anchorRevision&&cast[0].refs?.[0]&&result.blob.size<=4*1024*1024;
      const feedback=solo?{solo:cast[0].id,editor:editorId(!cfg.shared&&result.usedHeart?{...cfg,edit:result.model}:cfg),
        angles:result.usedAngles??cast[0].refs.slice(1,Math.min(3,referenceCapacity(cfg)-Number(!!p.clothing))).map(referenceId),anchorHash:jobKey(cast[0].anchorRevision,cast[0].refs[0]),
        imageHash:jobKey("data:"+result.blob.type+";base64,"+Buffer.from(await result.blob.arrayBuffer()).toString("base64"))}:{};
      await this.ledger.mark(id,"uploaded",{galleryId:row.id,galleryUrl:row.url,
        ...(["written appearance","compatible editor"].includes(result.recovered)?{imageRecovery:result.recovered+" → "+result.model}:{}),
        ...(cast.length===1?{referencePerson:cast[0].id}:{}),...feedback,...(typeof result.cost==="number"?{cost:result.cost}:{})});
      if(!await allowed()||((series||intent.follow)&&!await sourceCurrent())){await this.ledger.mark(id,"gallery-only");return;}
      if(retry){
        // Gallery only. Never advance a cursor, update a wardrobe or post to chat.
        await this.ledger.mark(id,"done");
        await this.cleanupSpool(id);
        reportPhoto("done");
        await this.heartbeat(ext,"portrait ready for review");
        return;
      }
      await this.ledger.mark(id,"delivering");
      const speaker=people.find(x=>x.id===p.characterId);
      if(!speaker)throw new Error("Unknown speaking character");
      // A Conversation set arrives as one message, as on main: later frames join the first.
      let target=reply,how=edit;
      if(isSet&&chat.mode==="conversation"&&setIndex>0&&this.api.findMessage){
        const firstJob=setIds[0],first=await this.api.findMessage(chat.id,m=>parse(m.extra)?.chromaServerJob===firstJob||parse(m.extra)?.attachments?.some(a=>a.chromaServerJob===firstJob)).catch(()=>null);
        if(first){target=first;how={action:"group"};}
      }
      await this.api.deliver(chat,target,speaker.owner||speaker.id,row,p.prompt,id,pictured,(options.caption||isSet)?p.text||"":"",how);
      await this.ledger.mark(id,"done");
      reportPhoto("done");
      this.resultAt=Date.now();this.resultChat=chat.id;
      this.results.delete(chat.id);this.results.set(chat.id,this.resultAt);
      while(this.results.size>64)this.results.delete(this.results.keys().next().value);
      const fresh=await this.control(ext,c.revision);
      if(fresh){
        const patch={[frameKey]:{job:id,cast:pictured,scene:p.prompt.slice(0,900),at:Date.now(),
          ...(series?{frame,total:intent.total,source:intent.source,reply:reply.id,revision:c.revision}:{})}};
        for(const person of pictured){
          const key="photos/"+person;
          const list=Array.isArray(fresh[key])?fresh[key]:[];
          patch[key]=[{path:row.url,id:row.id,caption:p.prompt.slice(0,300),...(filedOutfit?{outfitKey:filedOutfit}:{}),...(solo?{learnId:id,anchorRevision:cast[0].anchorRevision}:{}),chat:chat.id,at:Date.now()},...list.filter(x=>x.path!==row.url)].slice(0,80);
        }
        if(p.outfits&&Object.keys(p.outfits).length){
          const stateKey="state/"+chat.id, before=fresh[stateKey]||{};
          const keys={...before.outfitKeys},outfits={...before.outfits};
          for(const [person,outfit] of Object.entries(p.outfits)){
            if(editedWear.has(person)||outfitChanged(expectedWear,before,person))continue;
            outfits[person]=outfit;
            const selected=p.outfitKeys?.[person];
            const saved=people.find(x=>x.id===person)?.closet?.find(x=>x.key===selected&&x.outfit===outfit);
            if(saved)keys[person]=saved.key;
            else if(before.outfits?.[person]!==outfit||!people.find(x=>x.id===person)?.closet?.some(x=>x.key===keys[person]&&x.outfit===outfit))delete keys[person];
          }
          patch[stateKey]=rememberOutfits(before,{...before,outfits,outfitKeys:keys});
        }
        if(!manual&&!reply&&dayKey)patch[dayKey]={at:Date.now()};
        if(direct)patch["lastScene/"+chat.id+"/"+pictured.slice().sort().join("|")]=p.prompt.slice(0,1800);
        await this.api.patch(ext,patch);
      }
      if(s.config.charGallery!=="off"&&this.api.mirrorCharacter){
        const owners=[...new Set(pictured.map(id=>{const person=people.find(p=>p.id===id);return person.owner||person.id;}))];
        for(const owner of owners){
          try{
            const latest=await this.control(ext,c.revision);
            if(!latest)break;
            const key="copied/"+owner, copied=Array.isArray(latest[key])?latest[key]:[];
            if(copied.includes(row.url))continue;
            await this.api.mirrorCharacter(owner,result.blob);
            await this.api.patch(ext,{[key]:[row.url,...copied].slice(0,400)});
          }catch(e){if(e instanceof LedgerWriteError)throw e;await this.ledger.mark(id,"done",{mirrorFailed:true});}
        }
      }
      await this.cleanupSpool(id);
      await this.heartbeat(ext,"monitoring "+chats.length+" chats");
    } catch(e) {
      if(e instanceof LedgerWriteError)throw e;
      // No automatic retries of ambiguous paid submissions or writes.
      const previous=this.ledger.state.jobs[id]?.status;
      if(e.cancelled&&previous==="generating"){await this.ledger.mark(id,"cancelled");return;}
      // A short, plain reason for the Activity log (worker 0.9.1+): before, only the step was kept,
      // so "needs review" never said what went wrong.
      const error=failureText(e);
      if(previous!=="done")await this.ledger.mark(id,"needs-review",{stage:previous||"unknown",httpStatus:e.status||null,...(error?{error}:{})});
      else await this.ledger.mark(id,"done",{postDeliveryWarning:true,httpStatus:e.status||null});
      console.warn("Job needs review:",id.slice(0,12),previous||"unknown",e.status||e.name,error);
      if(e instanceof WriterTruncation)await reportPlanningIssue(this.ledger.dir,id,{error});
      reportPhoto(previous==="done"?"done":"needs-review");
      await this.heartbeat(ext,"job needs review").catch(()=>{});
      // Back off on rate limiting / overload without replaying an ambiguous paid job.
      if(e.status===429||e.status===503)await sleep(60000);
    } finally {
      if(!this.ledger.failed&&!stateOnly&&this.ledger.state.jobs[id]?.status!=="done"){
        reportPhoto(this.ledger.state.jobs[id]?.status||"needs-review");
        await this.heartbeat(ext,"monitoring "+chats.length+" chats").catch(()=>{});
      }
      if(manual&&!this.ledger.failed){
        const status=this.ledger.state.jobs[id]?.status||"needs-review";
        if(planningSet&&status==="done"){/* progress already reported; frames follow */}
        else if(planningSet){const job=this.ledger.state.jobs[id];await finishManual("set stopped: "+(status==="skipped"&&job?.stage||status)).catch(()=>{});}
        else if(isSet&&status==="done"){
          const shared=await this.api.storage(ext).catch(()=>null);
          // The set's total provider cost so far, where the provider reports one.
          const costs=setIds.map(x=>this.ledger.state.jobs[x]?.cost).filter(x=>typeof x==="number");
          if(shared?.["serverManual/"+chat.id]?.id===manual.req.id)await this.api.patch(ext,{["serverSetProgress/"+chat.id]:{id:manual.req.id,completed:setIndex+1,total:setIds.length,at:Date.now(),...(costs.length?{cost:Math.round(costs.reduce((a,b)=>a+b,0)*10000)/10000}:{})}}).catch(()=>{});
          if(setIndex===setIds.length-1)await finishManual("set complete").catch(()=>{});
        }else await finishManual(isSet?"set stopped: "+status:status).catch(()=>{});
      }
    }
  }
}
async function main(){
  if(!process.argv.includes("--kernel-locked"))throw new Error("Start via npm start or the Docker image to acquire the volume lock");
  const dir=process.env.DATA_DIR||"/data";
  let stopping=false, failures=0;
  const idle=new AbortController();
  const stop=()=>{stopping=true;idle.abort();};
  process.on("SIGTERM",stop);process.on("SIGINT",stop);
  try{
    const ledger=new Ledger(dir);await ledger.init();await ledger.recoverInterrupted();
    const worker=new Worker(new Marinara(),ledger);
    worker.spool=new PhotoSpool(dir);
    console.log("Native Chroma worker started (Node.js, no browser)");
    while(!stopping){
      try{await worker.tick();failures=0;}catch(e){if(e instanceof LedgerWriteError)throw e;failures++;console.warn("Worker check failed:",e.status||e.name,"next check in",scheduledDelay(failures,worker.pollSeconds)/1000,"seconds");}
      if(!stopping)await sleep(scheduledDelay(failures,worker.pollSeconds),undefined,{signal:idle.signal}).catch(e=>{if(e.name!=="AbortError")throw e;});
    }
  }finally{console.log("Native worker stopped");}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error("Worker startup failed:",e.code||e.name);process.exitCode=1;});
