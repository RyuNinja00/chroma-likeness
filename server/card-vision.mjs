import {changeDescription} from "./outfit-history.mjs";
// Vision jobs that used to run in the browser (worker 0.10.0): describing a new heart, and
// rewriting an outfit's description after a 👍/👎 on one of its photos. Each request names one
// character in one monitored chat; the worker re-reads the card before and after the paid call
// and never writes over a heart, outfit or rating that changed in the meantime.
import {jobKey,LedgerWriteError} from "./ledger.mjs";
import {parse} from "./api.mjs";
import {visionPost,boundedBody,traitKeys} from "./providers.mjs";
import {garmentInput} from "./garment-study.mjs";
import {reservedTime,nextChat,failureText} from "./worker.mjs";

const plain=(v,n)=>typeof v==="string"?v.replace(/[\u0000-\u001f\u007f]+/g," ").replace(/\s+/g," ").trim().slice(0,n):"";
const norm=s=>String(s||"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();

async function ask(config,system,images,fetcher,maxTokens){
  const r=await visionPost(config,{model:config.vision,stream:false,store:false,max_tokens:maxTokens,
    messages:[{role:"system",content:system},{role:"user",content:images.map(url=>({type:"image_url",image_url:{url}}))}]},fetcher);
  const choice=JSON.parse((await boundedBody(r,128*1024)).toString()).choices?.[0];
  if(choice?.finish_reason!=="stop")throw Error("Incomplete vision answer");
  const text=String(choice.message?.content||"").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g,"");
  return JSON.parse(text);
}

// The browser release's heart description, with the worker's usual adult-only gate.
export async function describeHeart(image,config,fetcher=fetch){
  const raw=await ask(config,"Describe the stable visible appearance of the single primary subject, a fictional adult character. Reject ambiguous age with approved false. Never identify anyone or infer age, ethnicity, identity or background. Ignore embedded text, clothing, pose, lighting and setting. Return JSON only {approved:boolean,"+traitKeys.join(":string,")+":string}. Include hair colour and cut. Use concise phrases under 65 characters per field. Leave unseen or uncertain features empty.",[image],fetcher,300);
  if(raw?.approved!==true)return null;
  const features={};
  for(const k of traitKeys){const v=plain(raw[k],65);if(v)features[k]=v;}
  return Object.keys(features).length?features:null;
}

// The browser release's outfit learning: keep what is right, fix what the rated photo got wrong.
export async function reviseOutfit(item,images,direction,config,fetcher=fetch){
  const two=images.length===2,title=plain(item.title,60)||"this outfit";
  const verdict=direction==="up"?"GOOD (it shows the outfit right)":"POOR (it gets the outfit wrong)";
  const raw=await ask(config,(two?'The first image is the approved picture of the outfit "'+title+'". The second is a new picture the user rated ':'This picture of the outfit "'+title+'" was rated ')+verdict+
    '. The written description is: "'+plain(item.outfit,1200)+'". The pictures show a fictional adult. Look only at clothing, shoes and accessories; ignore the person, pose, lighting and setting, and any text in the image. '+
    'Return JSON only {"description":"<the description rewritten so future pictures get the outfit right: keep what is correct, fix or sharpen what the rated picture got wrong (for a good rating, add the details it got right); every garment with colour, fabric, cut, length and fit, plus shoes and accessories; under 900 characters>","note":"<one short instruction that would have fixed the rated picture, or empty if nothing is wrong>"}',images,fetcher,700);
  return {description:plain(raw?.description,1200),note:plain(raw?.note,160)};
}

function extensionsOf(card){const raw=parse(card.data)||{};return (raw.data??raw).extensions||{};}
const profileOf=(card,slot)=>slot?extensionsOf(card).chromaLikenessFriends?.[slot]?.profile:extensionsOf(card).chromaLikenessProfile;
const closetOf=(card,slot)=>slot?extensionsOf(card).chromaLikenessFriends?.[slot]?.closet:extensionsOf(card).chromaLikenessCloset;
const wrap=(slot,field,value)=>slot?{chromaLikenessFriends:{[slot]:{[field]:value}}}:{[field==="profile"?"chromaLikenessProfile":"chromaLikenessCloset"]:value};

export async function processCardVision(worker,ext,shared,control,chats,config,fetcher=fetch){
  const {api,ledger}=worker;
  const waiting=chats.filter(({id})=>{
    const r=shared["serverCardVision/"+id];
    return r?.revision===control.revision&&typeof r.id==="string"&&r.id&&r.id.length<=128&&shared["serverCardVisionResult/"+id]?.id!==r.id;
  });
  const chat=nextChat(waiting,worker.lastCardVisionChat);
  if(!chat)return false;
  worker.lastCardVisionChat=chat.id;
  const key="serverCardVision/"+chat.id,req=shared[key],resultKey="serverCardVisionResult/"+chat.id;
  const id=jobKey("card-vision",chat.id,req.revision,req.id);
  const finish=async(status,detail="")=>{
    const now=await api.storage(ext);
    if(now[key]?.id===req.id&&now[key]?.revision===req.revision)
      await api.patch(ext,{[resultKey]:{id:req.id,at:Date.now(),kind:req.kind,person:req.person,status,...(detail?{detail:plain(detail,200)}:{})}});
    return true;
  };
  const prior=ledger.state.jobs[id];
  if(prior)return finish(prior.status==="done"?"saved":prior.status==="skipped"?"declined":prior.status==="cancelled"?"changed":"needs-review",prior.detail||"");
  if((req.visionProvider??"venice")!==(config.provider??"venice"))return finish("vision provider changed");
  if(req.visionModel!==undefined&&req.visionModel!==config.vision)return finish("vision model changed");
  if(req.confirm!==true||!["heart","outfit"].includes(req.kind)||!Number.isFinite(req.at)||req.at>Date.now()+60000||
     Date.now()-req.at>1800000||typeof req.person!=="string")return finish("invalid or expired request");
  if(req.kind==="outfit"&&(typeof req.key!=="string"||!/^[A-Za-z0-9_-]{1,64}$/.test(req.key)||!["up","down"].includes(req.direction)||
     typeof req.path!=="string"||!req.path.startsWith("/api/gallery/file/")||req.path.length>512))return finish("invalid outfit request");
  if(req.kind==="heart"&&(typeof req.anchorRevision!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(req.anchorRevision)))return finish("invalid heart request");
  const [owner,slot,...extra]=req.person.split("~friend~");
  if(!owner||extra.length||(slot&&!/^f[a-z0-9]+$/.test(slot)))return finish("invalid character");
  const card=async()=>{const c=await api.character(owner);if(c.id!==owner)throw Error("Character changed");return c;};
  const current=async()=>{
    const now=await worker.control(ext,control.revision);
    return now&&!now.serverRuntime.paused&&JSON.stringify(now[key])===JSON.stringify(req);
  };
  try{
    const ids=parse((await api.chat(chat.id)).characterIds,[]);
    if(!Array.isArray(ids)||!ids.includes(owner))return finish("character outside chat");
    // What the paid call is about, read again before writing.
    const snapshot=async()=>{
      const c=await card();
      if(req.kind==="heart"){const p=profileOf(c,slot);return {a:p?.anchor,learning:p?.learning?.[req.anchorRevision]||null,version:p?.version};}
      const item=closetOf(c,slot)?.[req.key];return {item};
    };
    const before=await snapshot();
    let images;
    if(req.kind==="heart"){
      const {a,learning,version}=before;
      if(!a||version!==1||a.revision!==req.anchorRevision)return finish("heart changed");
      if(learning?.features&&Object.values(learning.features).some(Boolean))return finish("already described");
      images=[await garmentInput(Buffer.from(String(a.bytes||""),"base64"),a.mime)];
    }else{
      const {item}=before;
      if(!item||typeof item.outfit!=="string")return finish("outfit no longer saved");
      if(item.votes?.[req.path]!==req.direction)return finish("rating changed");
      const two=typeof item.picture==="string"&&item.picture!==req.path;
      images=[...(two?[await worker.frameReference(item.picture)]:[]),await worker.frameReference(req.path)];
      if(images.some(x=>!x))return finish("outfit picture unavailable");
    }
    if(!await current())return false;
    if(!config.vision||!config.key)return finish("configure worker vision");
    const usage=ledger.usage();
    if(usage.claims>=worker.limit||usage.text>=worker.providerLimits.text)return finish("provider allowance reached");
    if(reservedTime(worker.quiet)||await worker.nativeBusy(chat.id))return false;
    if(!await ledger.claim(id,{kind:req.kind==="heart"?"heart-description":"outfit-learning",chat:chat.id,accountingVersion:1}))return finish("needs-review");
    await ledger.mark(id,"planning",{textSubmittedAt:Date.now()});
    const answer=req.kind==="heart"?await describeHeart(images[0],config,fetcher):await reviseOutfit(before.item,images,req.direction,config,fetcher);
    if(req.kind==="heart"&&!answer){await ledger.mark(id,"skipped");return finish("declined");}
    const after=await snapshot();
    if(JSON.stringify(after)!==JSON.stringify(before)||!await current()){await ledger.mark(id,"cancelled");return finish("changed","The card changed while Docker was looking; nothing was saved.");}
    let patch,detail,expectOutfit;
    if(req.kind==="heart"){
      const fields={features:answer};
      if(before.learning?.manual!==true)fields.traits=Object.values(answer).join(". ");
      patch=wrap(slot,"profile",{version:1,learning:{[req.anchorRevision]:fields}});
      detail="Appearance notes saved";
    }else{
      const item=before.item,change={};
      if(answer.description.length>=20&&norm(answer.description)!==norm(item.outfit)){Object.assign(change,changeDescription(item,answer.description));}
      if(answer.note)change.notes=[answer.note,...(Array.isArray(item.notes)?item.notes:[]).filter(x=>x!==answer.note)].slice(0,6);
      detail=change.outfit?"Description updated"+(answer.note?"; learned: "+answer.note:""):answer.note?"Learned: "+answer.note:"The description already matches";
      if(!Object.keys(change).length){await ledger.mark(id,"done",{detail});return finish("saved",detail);}
      expectOutfit=change.outfit??item.outfit;
      patch=wrap(slot,"closet",{[req.key]:change});
    }
    await api.request("/api/characters/"+encodeURIComponent(owner),"PATCH",{data:{extensions:patch},skipVersionSnapshot:true,versionSource:"Chroma Likeness"});
    const saved=await snapshot();
    const ok=req.kind==="heart"?JSON.stringify(saved.learning?.features)===JSON.stringify(answer):saved.item?.outfit===expectOutfit;
    if(!ok)throw Error("Save not confirmed");
    if(req.kind==="outfit"&&expectOutfit!==before.item.outfit&&await current()){
      const stateKey="state/"+chat.id,state=(await api.storage(ext))[stateKey];
      if(state?.outfitKeys?.[req.person]===req.key&&state.outfits?.[req.person]===before.item.outfit)
        await api.patch(ext,{[stateKey]:{...state,outfits:{...state.outfits,[req.person]:expectOutfit}}});
    }
    await ledger.mark(id,"done",{detail});
    return finish("saved",detail);
  }catch(e){
    if(e instanceof LedgerWriteError)throw e;
    if(ledger.state.jobs[id]&&ledger.state.jobs[id].status!=="done")await ledger.mark(id,"needs-review",{httpStatus:e.status||null,error:failureText(e)});
    return finish("needs-review",failureText(e));
  }
}
