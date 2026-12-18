import {parse} from "./api.mjs";
import {visible} from "./context.mjs";
import {jobKey} from "./ledger.mjs";

const count={two:2,three:3,four:4,2:2,3:3,4:4};
export function request(turns,previous,sets){
  const [user,reply]=visible(turns).slice(-2);
  if(user?.role!=="user"||!reply||reply.role==="user")return {};
  const line=String(user.content||"").trim().toLowerCase();
  if(/\b(no|never|without|not|stop|cancel|don['’]t)\b/.test(line))return {};
  const match=sets&&line.match(/^(?:(?:can|could|would) you |please )?(?:send|show|give|take|make)(?: me)? (two|three|four|2|3|4) (?:photos|pictures|selfies|pics|snapshots)\b/);
  const follow=previous&&/^(?:(?:can|could|would) you |please )?(?:(?:send|show|give|take|make)(?: me)? )?(?:another (?:one|angle|photo|picture|selfie)|one more(?: (?:photo|picture|selfie))?|more(?: (?:photos|pictures|pics))?|(?:a |from a )?different angle)(?: please)?[.!?]*$/i.test(line);
  return {total:match?count[match[1]]:1,follow:!!follow,source:jobKey(user.id,user.content,reply.id,reply.content,reply.characterId)};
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
function carry(from,to,ids,baseline){
  const outfits={...to.outfits},outfitKeys={...to.outfitKeys};
  for(const [id,value] of Object.entries(from.outfits||{})){
    if(!ids.includes(id.split("~friend~")[0])||typeof value!=="string"||
      (baseline?jobKey(outfits[id],outfitKeys[id])!==baseline[id]:outfits[id]))continue;
    outfits[id]=value;
    if(from.outfitKeys?.[id])outfitKeys[id]=from.outfitKeys[id];
    else delete outfitKeys[id];
  }
  return {...to,outfits,outfitKeys,...(from.mood&&(baseline?baseline.mood===jobKey(to.mood):!to.mood)?{mood:from.mood}:{})};
}
// Only follow reciprocal, in-scope Engine scene links observed while active.
// Preserve newer changes in the origin conversation on return.
export async function syncScene(api,ext,s,chats,scene,ledger,allowed){
  const meta=parse(scene.metadata)||{},origin=chats.find(c=>c.mode==="conversation"&&c.id===meta.sceneOriginChatId);
  if(!origin||scene.mode==="conversation")return;
  const home="state/"+origin.id,away="state/"+scene.id,key="nativeLink/"+scene.id;
  const link=s[key],before=s[home]||{},here=s[away]||{};
  if(link?.returned)return;
  const active=(parse(origin.metadata)||{}).activeSceneChatId;
  const ids=sharedIds(origin,scene);
  if(!ids.length)return;
  if(!link&&meta.sceneStatus==="active"&&active===scene.id){
    const baseline=Object.fromEntries(ids.map(id=>[id,jobKey(before.outfits?.[id],before.outfitKeys?.[id])]));
    for(const id of Object.keys(before.outfits||{}))if(ids.includes(id.split("~friend~")[0]))baseline[id]=jobKey(before.outfits[id],before.outfitKeys?.[id]);
    baseline.mood=jobKey(before.mood);
    const patch={[away]:carry(before,here,ids),[key]:{origin:origin.id,baseline,at:Date.now()}};
    if(await allowed()){await api.patch(ext,patch);Object.assign(s,patch);}
    return;
  }
  if(!link||link.origin!==origin.id||meta.sceneStatus!=="concluded"||active||!await allowed())return;
  const patch={[home]:carry(here,before,ids,link.baseline),[key]:{origin:origin.id,returned:Date.now()}};
  await api.patch(ext,patch);
  Object.assign(s,patch);
  if(s.config.serverReturn!=="on")return;
  const frame=s["nativeFrame/"+scene.id],job=ledger.state.jobs[frame?.job];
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
