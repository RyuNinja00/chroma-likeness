import {rememberOutfits} from "./character-memory.mjs";
import {parse} from "./api.mjs";
import {visible,sceneFields} from "./context.mjs";
import {jobKey} from "./ledger.mjs";

const count={two:2,three:3,four:4,2:2,3:3,4:4};
// Each extra frame can spend a provider call. Require a direct request at
// the start of the user's turn, or a count that is the entire request.
function requestedFrames(line){
  const text=line.replace(/\s+/g," ").replace(/^please,? /,"");
  const action=/^(?:(?:(?:can|could|would|will) you (?:please,? )?)?(?:send|show|give|take|make)(?: me)?|(?:can|could|may) i (?:please )?(?:get|have|see)) /;
  const subject=text.replace(action,"");
  const match=subject.match(/^(?:a set of )?(two|three|four|[234]) (?:different |separate )?(?:photos|photographs|pictures|selfies|pics|snapshots)\b/);
  if(!match)return 1;
  if(subject===text&&!/^(?:,? please)?[!.?]*$/.test(subject.slice(match[0].length)))return 1;
  return count[match[1]];
}
export function request(turns,previous,sets){
  const [user,reply]=visible(turns).slice(-2);
  if(user?.role!=="user"||!reply||reply.role==="user")return {};
  const line=String(user.content||"").trim().toLowerCase();
  if(/\b(no|never|without|not|stop|cancel|don['’]?t)\b/.test(line))return {};
  const follow=previous&&/^(?:(?:can|could|would) you |please )?(?:(?:send|show|give|take|make)(?: me)? )?(?:another (?:one|angle|photo|picture|selfie)|one more(?: (?:photo|picture|selfie))?|more(?: (?:photos|pictures|pics))?|(?:a |from a )?different angle)(?: please)?[.!?]*$/i.test(line);
  const requested=requestedFrames(line);
  return {total:sets?requested:1,setsDisabled:!sets&&requested>1,follow:!!follow,source:jobKey(user.id,user.content,reply.id,reply.content,reply.characterId)};
}
export function continuation(s,chat,turns,jobs){
  const prior=s["nativeFrame/"+chat.id];
  if(!prior||!Array.isArray(prior.cast)||chat.mode!=="conversation"||s.config.serverSets!=="on"||
    prior.revision!==s.serverRuntime.revision||Date.now()-prior.at>15*60000||
    jobs[prior.job]?.status!=="done"||prior.frame>=prior.total)return;
  const reply=visible(turns).at(-1),intent=request(turns,prior,true);
  if(!reply||intent.source!==prior.source||intent.total!==prior.total||reply.id!==prior.reply)return;
  const id=jobKey("auto-frame",chat.id,reply.id,prior.frame+1);
  if(Object.hasOwn(jobs,id))return;
  return {id,reply,frame:prior.frame+1};
}

function sharedIds(a,b){
  const ids=parse(a.characterIds,[]),other=parse(b.characterIds,[]);
  return Array.isArray(ids)&&Array.isArray(other)?ids.filter(id=>other.includes(id)):[];
}
function carry(from,to,ids,shared,link){
  const baseline=link?.baseline;
  const outfits={...to.outfits},outfitKeys={...to.outfitKeys};
  for(const [id,value] of Object.entries(from.outfits||{})){
    if(shared["characterMemory/"+id]?.carryOutfit===false)continue;
    if(!ids.includes(id.split("~friend~")[0])||typeof value!=="string"||
      (baseline?jobKey(outfits[id],outfitKeys[id])!==baseline[id]:outfits[id]))continue;
    outfits[id]=value;
    if(from.outfitKeys?.[id])outfitKeys[id]=from.outfitKeys[id];
    else delete outfitKeys[id];
  }
  const next={...to,outfits,outfitKeys};
  if(from.mood && (baseline ? baseline.mood===jobKey(to.mood) : !to.mood))next.mood=from.mood;
  // On entry fill gaps only. On return compare each field with its own starting
  // value. Older links lack a setting baseline, so leave those fields alone.
  for(const field of sceneFields){
    if(typeof from[field]!=="string")continue;
    if(link ? link.setting?.[field]!==jobKey(to[field]) : to[field]?.trim?.())continue;
    const value=from[field].trim().slice(0,160);
    if(value || link)next[field]=value;
  }
  return rememberOutfits(to,next);
}
// Only follow reciprocal, in-scope Engine scene links observed while active.
// Preserve newer changes in the origin conversation on return.
export async function syncScene(api,ext,s,chats,scene,ledger,allowed){
  const meta=parse(scene.metadata)||{},origin=chats.find(c=>c.mode==="conversation"&&c.id===meta.sceneOriginChatId);
  if(!origin||scene.mode==="conversation")return;
  const home="state/"+origin.id,away="state/"+scene.id,key="nativeLink/"+scene.id;
  const active=(parse(origin.metadata)||{}).activeSceneChatId;
  const ids=sharedIds(origin,scene);
  if(!ids.length || !chats.some(c=>c.id===scene.id) || s[key]?.returned)return;
  const entering=meta.sceneStatus==="active" && active===scene.id && !s[key];
  const returning=meta.sceneStatus==="concluded" && !active && s[key]?.origin===origin.id;
  if(!entering && !returning)return;
  // The poll snapshot may predate an edit in the panel. Read both sides together
  // just before merging, and reject a different monitoring session.
  const fresh=await api.storage(ext);
  if(fresh.serverRuntime?.revision!==s.serverRuntime?.revision || !await allowed())return;
  const link=fresh[key],before=fresh[home]||{},here=fresh[away]||{};
  if(link?.returned)return;
  if(entering && !link){
    const baseline=Object.fromEntries(ids.map(id=>[id,jobKey(before.outfits?.[id],before.outfitKeys?.[id])]));
    for(const id of Object.keys(before.outfits||{}))if(ids.includes(id.split("~friend~")[0]))baseline[id]=jobKey(before.outfits[id],before.outfitKeys?.[id]);
    baseline.mood=jobKey(before.mood);
    const setting=Object.fromEntries(sceneFields.map(k=>[k,jobKey(before[k])]));
    const patch={[away]:carry(before,here,ids,fresh),[key]:{origin:origin.id,baseline,setting,at:Date.now()}};
    await api.patch(ext,patch);
    Object.assign(s,patch);
    return;
  }
  if(!returning || link?.origin!==origin.id || !link.baseline)return;
  // If two scenes ended between polls, an older one must never rewind the newer one.
  if(Object.entries(fresh).some(([k,v])=>k.startsWith("nativeLink/") && v?.origin===origin.id && v.at>link.at)){
    const closed={...link,returned:Date.now(),superseded:true};
    delete closed.baseline; delete closed.setting;
    await api.patch(ext,{[key]:closed});s[key]=closed;return;
  }
  const patch={[home]:carry(here,before,ids,fresh,link),[key]:{origin:origin.id,at:link.at,returned:Date.now()}};
  await api.patch(ext,patch);
  Object.assign(s,patch);
  if(fresh.config?.serverReturn!=="on")return;
  const frame=fresh["nativeFrame/"+scene.id],job=ledger.state.jobs[frame?.job];
  if(!job||job.chat!==scene.id||job.status!=="done"||job.at<link.at||!job.galleryUrl||
     !Array.isArray(frame.cast)||!frame.cast.length||!frame.cast.every(id=>ids.includes(id.split("~friend~")[0])))return;
  const source=await api.findMessage(scene.id,m=>{
    const e=parse(m.extra)||{};
    return !e.hiddenFromAI&&!e.hiddenFromAICharacterIds?.length&&e.chromaServerJob===frame.job&&
      e.attachments?.some(a=>a.url===job.galleryUrl&&a.galleryId===job.galleryId);
  });
  if(!source||!await allowed())return;
  const latest=await api.storage(ext);
  if(latest.config?.serverReturn!=="on"||latest.serverRuntime?.revision!==s.serverRuntime.revision)return;
  const owner=frame.cast[0].split("~friend~")[0];
  const id=jobKey("scene-return",scene.id,origin.id);
  if(!await ledger.claim(id,{chat:origin.id,kind:"scene-return",accountingVersion:1,galleryUrl:job.galleryUrl,galleryId:job.galleryId}))return;
  try{
    await api.deliver(origin,null,owner,{id:job.galleryId,url:job.galleryUrl},"Scene photo",id,frame.cast);
    await ledger.mark(id,"done");
  }catch(e){await ledger.mark(id,"needs-review",{stage:"delivering"});throw e;}
}

// An origin may be picked before the worker next polls its scene. Use only a
// reciprocal active scene or an observed, concluded link within the same scope.
export function linkedScene(chats,chat,shared){
  if(!chats.some(c=>c.id===chat.id))return;
  if(chat.mode!=="conversation")return parse(chat.metadata)?.sceneOriginChatId ? chat : undefined;
  const active=parse(chat.metadata)?.activeSceneChatId;
  if(active)return chats.find(c=>c.id===active && c.mode!=="conversation" && parse(c.metadata)?.sceneOriginChatId===chat.id);
  let latest;
  for(const scene of chats){
    const link=shared["nativeLink/"+scene.id];
    if(link?.origin!==chat.id || link.returned || scene.mode==="conversation")continue;
    const meta=parse(scene.metadata);
    if(meta?.sceneOriginChatId===chat.id && meta.sceneStatus==="concluded" &&
       (!latest || link.at>shared["nativeLink/"+latest.id].at))latest=scene;
  }
  return latest;
}
