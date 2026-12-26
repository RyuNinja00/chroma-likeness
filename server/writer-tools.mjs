// These manual actions stop after one writer call. Never enter the photo
// pipeline, move a monitor cursor, apply learning or mutate scene state.
import {parse} from "./api.mjs";
import {jobKey,LedgerWriteError} from "./ledger.mjs";
import {planningTurns,photoPolicy,storyTurn} from "./photo-policy.mjs";
import {everyReply} from "./photo-checks.mjs";
import {request} from "./continuity.mjs";
import {prepareLooks,tracker} from "./context.mjs";
import {profiles,editorId,WriterTruncation} from "./providers.mjs";
import {reservedTime} from "./companion.mjs";

export const writerTool=kind=>["draft","preview","outfit"].includes(kind);
export function validTool(req){
  const ids=req.characterIds;
  return req.textOnly===true&&Array.isArray(ids)&&new Set(ids).size===ids.length&&
    ids.every(id=>typeof id==="string"&&id.trim()&&id.length<=512)&&
    (req.kind==="preview"?ids.length===0:ids.length===1||req.kind==="draft"&&ids.length===2);
}

export async function runWriterTool(worker,ext,s,c,cfg,{chat,req},finish){
  const {api,providers,ledger}=worker, {kind,characterIds}=req;
  const id=jobKey("writer-tool",chat.id,req.id), preview=kind==="preview";
  const allowed=async()=>{
    const fresh=await worker.control(ext,c.revision);
    return fresh&&!fresh.serverRuntime.paused&&fresh["serverManual/"+chat.id]?.id===req.id&&
      fresh["serverManualCancel/"+chat.id]?.id!==req.id;
  };
  if(ledger.state.jobs[id])return finish("already attempted, check Activity");
  if(await worker.nativeBusy(chat.id)||reservedTime(worker.quiet))return;
  const turns=await api.turns(chat.id,32);
  const latest=turns.at(-1), extra=parse(latest?.extra)||{};
  const rows=planningTurns(turns);
  if(kind==="draft"&&!rows.some(row=>row.content.trim()))return finish("no recent visible chat text");
  const state=s["state/"+chat.id]||{}, config=s.config||{};
  let policy,frame,previousPhoto;
  if(preview){
    if(!["assistant","character","model","narrator"].includes(latest?.role)||!latest.content?.trim()||
       extra.hiddenFromAI||extra.hiddenFromAICharacterIds?.length)return finish("choose a visible character reply");
    if(!storyTurn(latest))return finish("no visible story text");
    if(extra.chromaLikeness||extra.attachments?.some(a=>a.type==="image")||["done","drawing"].includes(extra.handyPicture?.state))
      return finish("reply already pictured or reserved");
    const previous=s["nativeFrame/"+chat.id];
    const intent=chat.mode==="conversation"?request(turns,previous,config.serverSets==="on"):{};
    if(intent.follow)previousPhoto={cast:previous.cast,scene:previous.scene};
    if(intent.total>1)frame={index:1,total:intent.total};
    policy=photoPolicy(turns,chat.mode,config,await everyReply(ledger.dir,config.serverChecks));
    if(!intent.follow&&!policy.eligible)return finish("no automatic photo under current settings");
  }
  const details=await api.chat(chat.id), ids=parse(details.characterIds,[]);
  if(!Array.isArray(ids))return finish("missing chat cast");
  const roots=preview?ids.slice(0,8):[...new Set(characterIds.map(x=>x.split("~friend~")[0]))];
  if(roots.some(key=>!ids.includes(key)))return finish("cast not in chat");
  const available=[];
  for(const key of roots){
    const card=await api.character(key);
    if(card.id!==key)return finish("character changed");
    available.push(...profiles(card,providers.profile,state.outfitKeys||{},editorId(cfg)));
  }
  const people=preview?available.slice(0,16):characterIds.map(key=>available.find(p=>p.id===key&&!p.group));
  if(!people.length||people.some(p=>!p))return finish("cast not in chat");
  prepareLooks(people,s);
  const world=latest&&!extra.hiddenFromAI&&!extra.hiddenFromAICharacterIds?.length?await tracker(api,chat,latest,config):undefined;
  const usage=worker.usage();
  if(usage.claims>=worker.limit||usage.text>=worker.providerLimits.text)return finish("writer or job allowance reached");
  if(!await allowed()||reservedTime(worker.quiet))return;
  if(!await ledger.claim(id,{chat:chat.id,kind,accountingVersion:1}))return finish("already attempted");
  let result,status;
  try{
    await worker.heartbeat(ext,"planning "+kind);
    if(!await allowed()||reservedTime(worker.quiet)){
      await ledger.mark(id,"cancelled");return finish("cancelled");
    }
    await ledger.mark(id,"planning",{textSubmittedAt:Date.now()});
    let reason="no photo";
    const options={tool:kind,tracker:world,pov:config.pov===true,heat:config.heat,frame,previousPhoto,
      policy:previousPhoto?undefined:policy,asked:!!policy?.asked,caption:preview&&chat.mode==="conversation"&&config.photoText!=="off",
      onSkip:stage=>{reason=stage;},onRetry:()=>false};
    const plan=await providers.plan(cfg,turns,people,chat.mode,null,undefined,state,!preview,
      kind==="draft"?{characterIds}:null,options);
    if(!await allowed()){
      await ledger.mark(id,"cancelled");return finish("cancelled");
    }
    if(kind==="outfit"&&plan?.outfit)result={kind,characterIds,text:plan.outfit};
    if(kind!=="outfit"&&plan?.prompt){
      if(preview&&previousPhoto&&(previousPhoto.cast?.length!==plan.characterIds?.length||
        plan.characterIds?.some(key=>!previousPhoto.cast?.includes(key)))){
        await ledger.mark(id,"skipped",{stage:"follow-up cast changed"});
        return finish("follow-up cast changed");
      }
      const cast=plan.characterIds||[plan.characterId];
      result={kind,characterIds:cast,names:cast.map(key=>people.find(p=>p.id===key)?.name?.slice(0,100)),
        text:plan.prompt.slice(0,1800),ratio:plan.ratio};
    }
    status=result?"ready":reason;
    await ledger.mark(id,result?"done":"skipped",result?{}:{stage:reason});
  }catch(e){
    if(e instanceof LedgerWriteError)throw e;
    status=e instanceof WriterTruncation?"writer response truncated":"writer failed, check provider settings";
    await ledger.mark(id,"needs-review",{stage:"planning",error:status,httpStatus:e.status||null});
  }
  await finish(status,result);
  await worker.heartbeat(ext,"writer tool finished");
}
