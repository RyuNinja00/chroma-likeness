import {outfitHistory,changeDescription} from "./outfit-history.mjs";
// Drained wardrobe maintenance. Only confirmed learning actions may use vision.
import {rememberOutfits} from "./character-memory.mjs";
import {spicyEditProfile} from "./spicy-prompts.mjs";
import {Marinara,parse} from "./api.mjs";
import {learningActions,learnClothing,approveClothing,verifyProposal,selectEvidence} from "./clothing-learning.mjs";
import {scopeKey,guidanceHash} from "./clothing-memory.mjs";
import {jobKey} from "./ledger.mjs";
import {scopeChats} from "./worker.mjs";
import {randomUUID} from "node:crypto";
import {pathToFileURL} from "node:url";
import {readLibrary,referenceActions,galleryReference,changeLibrary,auditLibrary,referenceReport} from "./outfit-references.mjs";
const validKey=k=>typeof k==="string"&&/^o[a-z0-9]+$/i.test(k);
const safeId=k=>typeof k==="string"&&k.length>0&&k.length<=512&&!["__proto__","constructor","prototype"].includes(k);
const norm=s=>String(s||"").trim().toLowerCase().replace(/\s+/g," ");
function text(value,max,min=0){
 if(typeof value!=="string"||value.trim().length<min||value.trim().length>max)throw Error("Invalid wardrobe text length");
 return value.trim();
}
export function closetPatch(card,person,patch){
 const [owner,slot,...rest]=person.split("~friend~");
 if(rest.length||!safeId(owner)||owner!==card.id||(slot&&!/^f[a-z0-9]+$/.test(slot)))throw Error("Invalid wardrobe owner");
 const raw=parse(card.data)||{}, ext=(raw.data??raw).extensions||{};
 if(slot&&!ext.chromaLikenessFriends?.[slot]?.name)throw Error("Friend does not exist");
 const map=(slot?ext.chromaLikenessFriends[slot].closet:ext.chromaLikenessCloset)||{};
 return {owner,map,body:patch===undefined?null:{data:{extensions:slot?{chromaLikenessFriends:{[slot]:{closet:patch}}}:{chromaLikenessCloset:patch}},skipVersionSnapshot:true,versionSource:"Chroma Likeness"}};
}
export async function wardrobe(api,{chatId,person,action,key,title,outfit,confirm=false,expected=null,referenceId,galleryId,rating,note,learning,proposalId,evidence,conditionProvider,historyAt,currentDescription}){
 if(!safeId(chatId)||!safeId(person))throw Error("Specify chat and character IDs");
 const ext=await api.extension(), shared=await api.storage(ext), c=shared.serverRuntime;
 if(expected&&(c?.revision!==expected.revision||c?.pauseToken!==expected.pauseToken||shared[expected.storageKey]?.id!==expected.id))throw Error("Maintenance request changed");
 const chats=scopeChats(await api.chats(),c?.enabled?c:{scope:"all"});
 if(!chats.some(x=>x.id===chatId))throw Error("Chat outside scope");
 const chat=await api.chat(chatId),owner=person.split("~friend~")[0];
 const ids=parse(chat.characterIds,[]);
 if(!Array.isArray(ids)||!ids.includes(owner))throw Error("Character outside chat");
 const card=await api.character(owner),cl=closetPatch(card,person);
 const entries=Object.entries(cl.map).filter(([k,v])=>validKey(k)&&typeof v?.outfit==="string");
 if(action==="list")return entries.map(([key,v])=>({key,title:v.title||"",outfit:v.outfit,auto:!!v.auto}));
 const stateKey="state/"+chatId;
 const inspect=(state,map)=>{
  const selected=state?.outfitKeys?.[person], current=state?.outfits?.[person], item=selected&&map[selected];
  return {savedCount:Object.entries(map).filter(([k,v])=>validKey(k)&&typeof v?.outfit==="string").length,
   selectedKey:selected||null,status:!selected?(current?"unsaved description":"not selected"):!item||typeof item.outfit!=="string"?"missing outfit":current!==item.outfit?"description differs":"synchronized"};
 };
 if(action==="audit")return inspect(shared[stateKey],cl.map);
 if(action==="reference-report")return referenceReport(cl.map,await api.gallery(chatId),chatId,api.config.origin);
 if(action==="reference-list"||action==="reference-audit"){
  if(!validKey(key)||!cl.map[key])throw Error("Unknown outfit");
  if(action==="reference-list")return readLibrary(cl.map[key]);
  return auditLibrary(cl.map[key],await api.gallery(chatId),chatId,api.config.origin);
 }
 if(!c?.enabled||c.paused!==true||!c.pauseToken||shared.serverWorkerStatus?.drainedToken!==c.pauseToken||shared.serverWorkerStatus?.drainedRevision!==c.revision||Date.now()-Number(shared.serverWorkerStatus?.at||0)>120000)throw Error("Pause native worker and wait for drain confirmation first");
 const check=async()=>{const s=await api.storage(ext),control=s.serverRuntime,worker=s.serverWorkerStatus;const age=Date.now()-Number(worker?.at||0);
  if(!control?.enabled||control.revision!==c.revision||!control.paused||control.pauseToken!==c.pauseToken||worker?.drainedToken!==c.pauseToken||worker?.drainedRevision!==c.revision||age<0||age>120000)throw Error("Worker ownership or drain confirmation changed");
  if(expected&&s[expected.storageKey]?.id!==expected.id)throw Error("Maintenance request changed");
  return s;};
 const reread=async()=>closetPatch(await api.character(owner),person).map;
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 if(action==="repair"){
  const map=await reread(),latest=await check(),state=latest[stateKey]||{},before=inspect(state,map);
  if(!["missing outfit","description differs"].includes(before.status))return {ok:true,changed:false,...before};
  const outfits={...state.outfits},outfitKeys={...state.outfitKeys};
  if(before.status==="missing outfit"){delete outfitKeys[person];}
  else outfits[person]=map[before.selectedKey].outfit;
  await api.patch(ext,{[stateKey]:{...state,outfits,outfitKeys}});
  const after=inspect((await check())[stateKey],map);
  if(["missing outfit","description differs"].includes(after.status))throw Error("Wardrobe state repair not confirmed");
  return {ok:true,changed:true,...after};
 }
 if(learningActions.has(action)){
  if(!learning||!expected||!confirm||!validKey(key)||typeof cl.map[key]?.outfit!=="string")throw Error("Confirmed worker request required");
  let before=structuredClone(cl.map[key]);
  const stable=async()=>{
   if(!same((await reread())[key],before))throw Error("Outfit changed during review");
   return check();
  };
  const write=async delta=>{
   await stable();
   await api.request("/api/characters/"+encodeURIComponent(owner),"PATCH",closetPatch(card,person,{[key]:delta}).body);
   const after=(await reread())[key];
   if(!after||Object.entries(delta).some(([k,v])=>v===null?after[k]!=null:!same(after[k],v)))throw Error("Learning write not confirmed");
   before=structuredClone(after);
  };
  const syncWorn=async description=>{
   const latest=await check(),state=latest[stateKey]||{};
   if(state.outfitKeys?.[person]!==key)return;
   await api.patch(ext,{[stateKey]:{...state,outfits:{...state.outfits,[person]:description}}});
   if((await check())[stateKey]?.outfits?.[person]!==description)throw Error("Worn outfit write not confirmed");
  };
  if(action==="restore-description"){
   const history=before.nativeOutfitHistory?.length?before.nativeOutfitHistory:outfitHistory(before),previous=history?.[0];
   if(!Array.isArray(history)||!Number.isFinite(historyAt)||historyAt!==previous?.at||
      previous.description!==outfit||before.outfit!==currentDescription)throw Error("Description history changed");
   const restored=text(previous.description,1200,4);
   if(entries.some(([k,v])=>k!==key&&norm(v.outfit)===norm(restored)))throw Error("Duplicate outfit");
   await write({outfit:restored,prevOutfit:history[1]?.description??(before.prevOutfit===restored?null:before.prevOutfit??null),nativeOutfitHistory:history.slice(1),nativeProposal:null,nativeGuidance:null,nativeConditioning:null});
   await syncWorn(restored);
   return {status:"Restored previous description and stopped photo reuse"};
  }
  if(action==="forget-learning"){
   await write({nativeProposal:null,nativeGuidance:null,nativeConditioning:null});
   const {ledger}=learning;
   delete ledger.state.clothingMemory?.[scopeKey(chatId,person,key)];
   await ledger.save();
   return {status:"Forgot clothing observations here. Ratings and descriptions retained."};
  }
  if(action==="stop-conditioning"){
   await write({nativeConditioning:null});return {status:"Clothing photo use stopped"};
  }
  if(action==="reject"){
   if(!proposalId||before.nativeProposal?.id!==proposalId)throw Error("Proposal changed");
   await write({nativeProposal:null});return {status:"Proposal dismissed"};
  }
  if(action==="approve"){
   if(conditionProvider==="comfyui"&&process.env.CHROMA_SHARED_MEDIA!=="1"&&
      !/klein|flux[-_.]?2/i.test(shared.config?.comfyModels?.edit||shared.config?.comfyModels?.gen))throw Error("IPAdapter accepts faces only");
   if(conditionProvider==="runware"&&shared.config?.runwareModels?.edit==="runware:108@20")throw Error("Editor accepts only the heart");
   if(conditionProvider==="spicyapi"&&!(spicyEditProfile(shared.config?.models?.edit)?.refs>1))throw Error("Editor accepts only the heart");
   if(conditionProvider&&(!["venice","runware","comfyui","spicyapi","openuncensored"].includes(conditionProvider)||conditionProvider!==shared.config?.imageProvider))
    throw Error("Image provider changed");
   const {ledger}=learning,p=before.nativeProposal;
   const delta=approveClothing(before,{chat:chatId,person,key,proposalId,ledger,conditionProvider});
   if(entries.some(([k,v])=>k!==key&&norm(v.outfit)===norm(delta.outfit)))throw Error("Duplicate outfit");
   await verifyProposal(api,before,ledger);
   await stable();
   await ledger.mark(p.id,"done",{
    guidanceHash:delta.nativeGuidance?guidanceHash(chatId,person,key,delta.outfit,delta.nativeGuidance):null,
    ...(conditionProvider?{imageDigest:p.digest,approvedGalleryId:p.galleryId,
      conditioning:jobKey(chatId,person,key,delta.outfit,p.primary,conditionProvider,p.digest)}:{})
   });
   await write(delta);
   await syncWorn(delta.outfit);
   return {status:conditionProvider?"Approved with clothing photo":"Approved description"};
  }
  if(action==="rate-learn"){
   let source=before;
   if(galleryId){
    const recent=shared["photos/"+person]?.find(r=>r.chat===chatId&&r.outfitKey===key);
    if(recent?.id!==galleryId||referenceId!=="recent-"+galleryId||!["up","down"].includes(rating))throw Error("Latest photo changed");
    const rows=await api.gallery(chatId),gallery=galleryReference(rows,chatId,galleryId,api.config.origin);
    const lib=changeLibrary(before,"reference-add",{gallery,confirm:true});
    referenceId=lib.items.at(-1).id;
    evidence=evidence?.map(([id,g,r])=>[id==="recent-"+galleryId?referenceId:id,g,r]);
    source={...before,nativeOutfitReferences:lib};
   }
   const next=changeLibrary(source,"reference-rate",{referenceId,rating});
   const approvedRows=selectEvidence({nativeOutfitReferences:next},chatId,referenceId);
   if(!same(approvedRows.map(r=>[r.id,r.galleryId,r.rating]),evidence))throw Error("Selected evidence changed");
   const reset=before.nativeConditioning?.referenceId===referenceId&&rating!=="up";
   await write({nativeOutfitReferences:next,nativeProposal:null,...(reset?{nativeConditioning:null}:{})});
  }
  const proposal=await learnClothing({api,item:before,chat:chatId,person,key,referenceId,evidence,context:learning,check:stable,refresh:action==="refresh-learning",batch:action==="learn-batch"});
  if(!proposal)return {status:"Analysis declined. Description unchanged."};
  await write({nativeProposal:proposal});
  return {status:proposal.summary.newPhotos?"Proposal ready. Refresh wardrobe to review.":"Used saved observations without a provider call. Refresh to review."};
 }
 if(referenceActions.has(action)){
  if(!validKey(key)||!cl.map[key])throw Error("Unknown outfit");
  const before=structuredClone(cl.map[key]);
  const gallery=action==="reference-add"?galleryReference(await api.gallery(chatId),chatId,galleryId,api.config.origin):undefined;
  const audit=action==="reference-prune"?auditLibrary(before,await api.gallery(chatId),chatId,api.config.origin):undefined;
  const next=changeLibrary(before,action,{referenceId,gallery,note,rating,confirm,audit});
  const current=await reread();
  if(!same(current[key],before))throw Error("Outfit changed while editing references");
  await check();
  if(action==="reference-prune"&&same(readLibrary(before),next))return {ok:true,key,status:"No missing links to remove",count:next.items.length};
  // The catalog is deliberately separate from legacy generator-facing picture/vote fields.
  const reset=before.nativeConditioning&&!next.items.some(r=>r.id===before.nativeConditioning.referenceId&&r.rating==="up");
  const delta={nativeOutfitReferences:next,...(before.nativeProposal?{nativeProposal:null}:{}),...(reset?{nativeConditioning:null}:{})};
  await api.request("/api/characters/"+encodeURIComponent(owner),"PATCH",closetPatch(card,person,{[key]:delta}).body);
  const actual=(await reread())[key];
  if(!same(readLibrary(actual),next))throw Error("Reference library write not confirmed");
  return {ok:true,key,status:action==="reference-prune"?(readLibrary(before).items.length-next.items.length)+" missing links removed":"Reference library updated",count:next.items.length};
 }
 let patch,selected=key;
 if(action==="save"||action==="edit"){
  const nextTitle=text(title,60),nextOutfit=text(outfit,1200,4);
  if(entries.some(([k,v])=>k!==key&&((nextTitle&&norm(v.title)===norm(nextTitle))||norm(v.outfit)===norm(nextOutfit))))throw Error("Duplicate outfit or title");
  if(action==="edit"&&(!validKey(key)||!cl.map[key]))throw Error("Unknown outfit");
  if(action==="save")selected="o"+randomUUID().replace(/-/g,"");
  patch={[selected]:{title:nextTitle,outfit:nextOutfit,auto:false,at:Date.now(),
    ...(action==="edit"?changeDescription(cl.map[key],nextOutfit):{})}};
 }else if(action==="remove"){
  if(!confirm||!validKey(key)||!cl.map[key])throw Error("Known outfit and explicit confirmation required");
  patch={[key]:null};
 }else if(!["wear","clear"].includes(action))throw Error("Unknown action");
 if(patch){
  const actualBefore=await reread();
  if(!same(actualBefore,cl.map))throw Error("Wardrobe changed while editing; reload before retrying");
  await check();
  await api.request("/api/characters/"+encodeURIComponent(owner),"PATCH",closetPatch(card,person,patch).body);
  const actual=closetPatch(await api.character(owner),person).map;
  if(action==="remove"?actual[selected]!=null:actual[selected]?.outfit!==patch[selected].outfit||actual[selected]?.title!==patch[selected].title)throw Error("Wardrobe write not confirmed; inspect card before retrying");
 }
 if(["wear","clear","remove","edit"].includes(action)){
  const currentMap=action==="wear"?await reread():null;
  const latest=await check(),state=latest[stateKey]||{},outfits={...state.outfits},keys={...state.outfitKeys};
  if(action==="wear"){
   if(!validKey(key)||typeof currentMap[key]?.outfit!=="string")throw Error("Unknown outfit");
   outfits[person]=currentMap[key].outfit;keys[person]=key;
  }else if(action==="clear"||(action==="remove"&&keys[person]===key)){delete outfits[person];delete keys[person];}
  else if(action==="edit"&&keys[person]===key)outfits[person]=patch[key].outfit;
  else return {ok:true,key:selected};
  const updated={...state,outfits,outfitKeys:keys};
  await api.patch(ext,{[stateKey]:action==="wear"?rememberOutfits(state,updated):updated});
  const after=(await check())[stateKey]||{};
  if(after.outfitKeys?.[person]!==keys[person]||after.outfits?.[person]!==outfits[person])throw Error("Worn outfit update not confirmed; inspect state before retrying");
 }
 return {ok:true,key:selected||null};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [action,chatId,person,key,title,outfit]=process.argv.slice(2);
  const extra=action==="reference-add"?{galleryId:title}:action==="reference-rate"?{referenceId:title,rating:outfit}:action==="reference-note"?{referenceId:title,note:outfit}:action.startsWith("reference-")?{referenceId:title}:{};
  const args=action==="save"?{action,chatId,person,title:key,outfit:title}:{action,chatId,person,key,title,outfit,confirm:process.argv.includes("--confirm"),...extra};
  console.log(JSON.stringify(await wardrobe(new Marinara(),args),null,2));
 }catch(e){console.error("Wardrobe operation failed:",e.status||e.message);process.exitCode=1;}
}
