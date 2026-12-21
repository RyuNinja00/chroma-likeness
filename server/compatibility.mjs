// Read-only live API compatibility audit; never reads image bytes or calls providers.
import { Marinara,parse } from "./api.mjs";
import { settings } from "./probe.mjs";
import { scopeChats } from "./worker.mjs";
import { pathToFileURL } from "node:url";
const modes=["conversation","roleplay","game"];
const status=e=>Number.isInteger(e?.status)?"HTTP "+e.status:"Unexpected response or unavailable";
export async function compatibility(api,{perMode=2}={}){
 if(!Number.isInteger(perMode)||perMode<1||perMode>5)throw Error("Sample size must be 1 to 5 per mode");
 const checks=[],samples=[];
 const add=(name,ok,detail)=>checks.push({name,ok,detail});
 let shared,chats;
 try{const ext=await api.extension();shared=await api.storage(ext);add("approved extension storage",true,"Readable");}
 catch(e){add("approved extension storage",false,status(e));}
 try{chats=await api.chats();if(!Array.isArray(chats))throw Error();add("chat list",true,chats.length+" chats");}
 catch(e){add("chat list",false,status(e));return {ok:false,checks,samples};}
 const eligible=scopeChats(chats,{scope:"all"}),control=shared?.serverRuntime;
 const scoped=control?.enabled?scopeChats(eligible,control):eligible;
 const cardCache=new Map();
 for(const mode of modes){
  const candidates=scoped.filter(c=>c.mode===mode), selected=candidates.slice(0,perMode);
  const summary={mode,eligible:candidates.length,sampled:selected.length,checks:[]};
  samples.push(summary);
  for(const [i,chat] of selected.entries()){
   const sample={sample:i+1,checks:[]};summary.checks.push(sample);
   const check=async(name,fn)=>{
    try{const detail=await fn();sample.checks.push({name,ok:true,detail});}
    catch(e){sample.checks.push({name,ok:false,detail:status(e)});}
   };
   let ids=[];
   await check("chat details",async()=>{
    const row=await api.chat(chat.id);
    ids=parse(row?.characterIds,[]);
    if(row?.id!==chat.id||row.mode!==mode||!Array.isArray(ids)||ids.some(x=>typeof x!=="string"))throw Error();
    return ids.length+" character cards";
   });
   await check("generation status",async()=>{const s=await api.generationStatus(chat.id);return s.active||s.translating?"Currently busy":"Idle";});
   await check("message pagination",async()=>{
    const page=await api.page(chat.id,2);
    if(page.some(m=>typeof m.id!=="string"||!Number.isFinite(Date.parse(m.createdAt))))throw Error();
    if(page.length===2){
     const older=await api.page(chat.id,2,page[0]),ids=new Set(page.map(m=>m.id));
     if(older.some(m=>ids.has(m.id)||typeof m.id!=="string"||!Number.isFinite(Date.parse(m.createdAt))||Date.parse(m.createdAt)>Date.parse(page[0].createdAt)))throw Error();
     return "Cursor accepted; no repeated messages";
    }
    return "Readable; fewer than two messages";
   });
   await check("chat gallery",async()=>{const rows=await api.gallery(chat.id);return rows.length+" gallery records (metadata only)";});
   if(ids.length)await check("character card",async()=>{
    const id=ids[0];
    if(!cardCache.has(id))cardCache.set(id,await api.character(id));
    const row=cardCache.get(id),data=parse(row?.data);
    if(row?.id!==id||!data||typeof data!=="object"||Array.isArray(data))throw Error();
    return "Card schema readable";
   });
  }
 }
 return {ok:checks.every(x=>x.ok)&&samples.every(s=>s.checks.every(c=>c.checks.every(x=>x.ok))),checks,samples,limits:"Read-only sampled API checks. No provider authentication, image upload, actual delivery, Slurp scheduling or browser-closed operation verified."};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const result=await compatibility(new Marinara(settings()));console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1;}
 catch{console.error("Compatibility check could not start. Check Marinara URL and credentials.");process.exitCode=1;}
}
