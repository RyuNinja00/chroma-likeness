// Explicit wardrobe administration, without model calls. Reuses the original card schema.
import {Marinara,parse} from "./api.mjs";
import {scopeChats} from "./worker.mjs";
import {randomUUID} from "node:crypto";
import {pathToFileURL} from "node:url";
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
export async function wardrobe(api,{chatId,person,action,key,title,outfit,confirm=false}){
 if(!safeId(chatId)||!safeId(person))throw Error("Specify chat and character IDs");
 const ext=await api.extension(), shared=await api.storage(ext), c=shared.serverRuntime;
 const chats=scopeChats(await api.chats(),c?.enabled?c:{scope:"all"});
 if(!chats.some(x=>x.id===chatId))throw Error("Chat outside scope");
 const chat=await api.chat(chatId),owner=person.split("~friend~")[0];
 const ids=parse(chat.characterIds,[]);
 if(!Array.isArray(ids)||!ids.includes(owner))throw Error("Character outside chat");
 const card=await api.character(owner),cl=closetPatch(card,person);
 const entries=Object.entries(cl.map).filter(([k,v])=>validKey(k)&&typeof v?.outfit==="string");
 if(action==="list")return entries.map(([key,v])=>({key,title:v.title||"",outfit:v.outfit,auto:!!v.auto}));
 if(!c?.enabled||c.paused!==true||!c.pauseToken||shared.serverWorkerStatus?.drainedToken!==c.pauseToken||shared.serverWorkerStatus?.drainedRevision!==c.revision||Date.now()-Number(shared.serverWorkerStatus?.at||0)>120000)throw Error("Pause native worker and wait for drain confirmation first");
 const check=async()=>{const s=await api.storage(ext);if(s.serverRuntime?.revision!==c.revision||!s.serverRuntime.paused||s.serverRuntime.pauseToken!==c.pauseToken)throw Error("Worker ownership changed");return s;};
 let patch,selected=key;
 if(action==="save"||action==="edit"){
  const nextTitle=text(title,60),nextOutfit=text(outfit,1200,4);
  if(entries.some(([k,v])=>k!==key&&((nextTitle&&norm(v.title)===norm(nextTitle))||norm(v.outfit)===norm(nextOutfit))))throw Error("Duplicate outfit or title");
  if(action==="edit"&&(!validKey(key)||!cl.map[key]))throw Error("Unknown outfit");
  if(action==="save")selected="o"+randomUUID().replace(/-/g,"");
  patch={[selected]:{title:nextTitle,outfit:nextOutfit,auto:false,at:Date.now()}};
 }else if(action==="remove"){
  if(!confirm||!validKey(key)||!cl.map[key])throw Error("Known outfit and explicit confirmation required");
  patch={[key]:null};
 }else if(!["wear","clear"].includes(action))throw Error("Unknown action");
 if(patch){
  await check();
  await api.request("/api/characters/"+encodeURIComponent(owner),"PATCH",closetPatch(card,person,patch).body);
  const actual=closetPatch(await api.character(owner),person).map;
  if(action==="remove"?actual[selected]!=null:actual[selected]?.outfit!==patch[selected].outfit||actual[selected]?.title!==patch[selected].title)throw Error("Wardrobe write not confirmed; inspect card before retrying");
 }
 if(["wear","clear","remove","edit"].includes(action)){
  const latest=await check(),stateKey="state/"+chatId,state=latest[stateKey]||{},outfits={...state.outfits},keys={...state.outfitKeys};
  if(action==="wear"){
   if(!validKey(key)||!cl.map[key]?.outfit)throw Error("Unknown outfit");
   outfits[person]=cl.map[key].outfit;keys[person]=key;
  }else if(action==="clear"||(action==="remove"&&keys[person]===key)){delete outfits[person];delete keys[person];}
  else if(action==="edit"&&keys[person]===key)outfits[person]=patch[key].outfit;
  else return {ok:true,key:selected};
  await api.patch(ext,{[stateKey]:{...state,outfits,outfitKeys:keys}});
 }
 return {ok:true,key:selected||null};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [action,chatId,person,key,title,outfit]=process.argv.slice(2);
  const args=action==="save"?{action,chatId,person,title:key,outfit:title}:{action,chatId,person,key,title,outfit,confirm:process.argv.includes("--confirm")};
  console.log(JSON.stringify(await wardrobe(new Marinara(),args),null,2));
 }catch(e){console.error("Wardrobe operation failed:",e.status||e.message);process.exitCode=1;}
}
