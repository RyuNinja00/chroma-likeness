import {parse,enc} from "./api.mjs";
import {jobKey} from "./ledger.mjs";
import {mentionsMinor} from "./adult-rules.mjs";


const clip=(x,n=160)=>typeof x==="string"?x.trim().slice(0,n):"";
// Outfits, tracker state and appearances are kept as the chat states them (as on main);
// only text that mentions a minor is dropped.
const ordinary=x=>typeof x==="string"&&x.trim().length>=4&&x.length<=600&&!mentionsMinor(x);
const normalize=x=>clip(x,600).toLowerCase().replace(/\s+/g," ");
const extensions=card=>{const raw=parse(card.data)||{};return (raw.data??raw).extensions||{}};
export {storyTurn} from "./photo-policy.mjs";
export function visible(turns){
  return turns.filter(t=>{
    const e=parse(t.extra)||{};
    return ["assistant","character","model","narrator","user"].includes(t.role)&&!e.hiddenFromAI&&!e.hiddenFromAICharacterIds?.length&&!e.chromaLikeness;
  });
}
export async function tracker(api,chat,reply,config){
  if(!reply||chat.mode==="conversation"||config.trackers==="off"||!api.request)return;
  try{
    const r=await api.request("/api/chats/"+enc(chat.id)+"/game-state");
    const g=r?.data??r;
    if(!g||g.messageId!==reply.id)return;
    const presentCharacters=(Array.isArray(g.presentCharacters)?g.presentCharacters:[]).slice(0,8)
      .map(x=>({name:clip(x?.name,100),outfit:ordinary(x?.outfit)?x.outfit:"",mood:clip(x?.mood,60)})).filter(x=>x.name);
    return {location:clip(g.location),time:clip(g.time),date:clip(g.date),weather:clip(g.weather),presentCharacters};
  }catch{return;}
}
export const sceneFields = ["location","time","date","weather","activity"];
export function sceneState(before,people,updates={},world){
  const outfits={...before.outfits},outfitKeys={...before.outfitKeys};
  const next={...before,outfits,outfitKeys};
  if(Number.isFinite(updates.mood?.level))next.mood={level:Math.max(0,Math.min(10,Math.round(updates.mood.level))),note:clip(updates.mood.note,60)};
  for(const k of sceneFields){
    const value=clip(updates[k])||clip(world?.[k]);
    if(value)next[k]=value;
  }
  for(const person of people){
    const {id,name,closet=[]}=person;
    const named=world?.presentCharacters?.filter(x=>normalize(x.name)===normalize(name));
    const tracked=named?.length===1&&people.filter(x=>normalize(x.name)===normalize(name)).length===1?named[0].outfit:"";
    const key=closet.find(x=>x.key===updates.outfitKeys?.[id]);
    const desc=key?.outfit||updates.outfits?.[id]||tracked;
    if(!ordinary(desc))continue;
    const matches=closet.filter(x=>normalize(x.outfit)===normalize(desc));
    const found=key||matches.find(x=>x.key===outfitKeys[id])||(matches.length===1&&matches[0]);
    outfits[id]=found?.outfit||desc.trim();
    if(found)outfitKeys[id]=found.key;
    else delete outfitKeys[id];
  }
  return next;
}
export function wardrobeCommand(turns){
  const [user,answer]=visible(turns).slice(-2);
  if(user?.role!=="user"||!answer||answer.role==="user")return;
  const line=clip(user.content,500).replace(/^(?:(?:could|can|would) you )?(?:please,? )?/i,"").replace(/\s+(?:please|pls)\s*([.!?]*)$/i,"$1").trim();
  const match=line.match(/^(?:please\s+)?(?:(wear|put on|change into)\s+(?:the |your )?|(?:save|remember|keep) (?:this|that|it|your|the current)(?: (?:look|outfit))? as |(?:call|name) (?:this|that) (?:look|outfit) )["“]?([^"”\n.!?]{1,60}?)["”]?(?: (?:outfit|look))?[.!?]?$/i);
  if(match&&match[2].trim())return {action:match[1]?"wear":"save",title:match[2].trim(),speaker:answer.characterId};
  // Untitled saves, as main understood them: "Add this to your wardrobe", "save this outfit".
  if(/^(?:please\s+)?(?:(?:add|put|save) (?:this|that|it|this outfit|that outfit|this look|that look|what you(?:'|’)re wearing|your outfit) (?:to|in) (?:your|the) (?:wardrobe|closet)|(?:save|keep|remember) (?:this|that|your) (?:outfit|look))[.!?]*$/i.test(line))
    return {action:"save",title:"",speaker:answer.characterId};
}
// A short title for an untitled save, from the outfit's own words.
function outfitTitle(outfit){
  const words=clip(outfit,200).replace(/[,.;:].*$/,"").split(/\s+/).filter(Boolean).slice(0,5).join(" ");
  return words?words[0].toUpperCase()+words.slice(1):"Saved outfit";
}
export async function applyCommand(api,cmd,people,state,allowed){
  const options=people.filter(p=>!p.group&&(!cmd.speaker||p.id===cmd.speaker));
  if(options.length!==1)return state;
  const person=options[0],id=person.id,owner=person.owner||id;
  const card=await api.character(owner);
  const {closetPatch}=await import("./wardrobe.mjs");
  const {map}=closetPatch(card,id);
  if(cmd.action==="save"&&ordinary(state.outfits?.[id])){
    const same=Object.entries(map).find(([k,v])=>/^o[a-z0-9]+$/i.test(k)&&normalize(v?.outfit)===normalize(state.outfits[id]));
    if(same?.[1].auto===true){
      const [key,item]=same,title=cmd.title||item.title||outfitTitle(item.outfit);
      if(Object.entries(map).some(([k,v])=>k!==key&&normalize(v?.title)===normalize(title))||!await allowed())return state;
      // Promote in place so attached photos, votes and learning stay with the outfit.
      await api.request("/api/characters/"+enc(owner),"PATCH",closetPatch(card,id,{[key]:{auto:false,title}}).body);
      const saved=closetPatch(await api.character(owner),id).map[key];
      if(saved?.auto!==false||saved.title!==title||saved.outfit!==item.outfit)throw Error("Wardrobe save unconfirmed");
      return {...state,outfitKeys:{...state.outfitKeys,[id]:key}};
    }
    if(same&&!cmd.title)return {...state,outfitKeys:{...state.outfitKeys,[id]:same[0]}};
    if(!cmd.title)cmd={...cmd,title:outfitTitle(state.outfits[id])};
  }
  const matches=Object.entries(map).filter(([k,v])=>/^o[a-z0-9]+$/i.test(k)&&normalize(v?.title)===normalize(cmd.title));
  let key,item;
  if(cmd.action==="wear"&&matches.length===1)[key,item]=matches[0];
  if(cmd.action==="save"&&!matches.length&&ordinary(state.outfits?.[id])&&Object.keys(map).length<100){
    key="o"+jobKey(id,normalize(cmd.title)).slice(0,16);
    if(Object.hasOwn(map,key)||!await allowed())return state;
    item={title:cmd.title,outfit:state.outfits[id],at:Date.now()};
    await api.request("/api/characters/"+enc(owner),"PATCH",closetPatch(card,id,{[key]:item}).body);
    const saved=closetPatch(await api.character(owner),id).map[key];
    if(saved?.outfit!==item.outfit||saved.title!==item.title)throw Error("Wardrobe save unconfirmed");
  }
  if(!ordinary(item?.outfit))return state;
  return {...state,outfits:{...state.outfits,[id]:item.outfit},outfitKeys:{...state.outfitKeys,[id]:key}};
}
// Collect only fresh writer observations. Never evict another outfit to make
// room: even temporary entries can hold rated photos or a learned description.
export async function collectOutfits(api,people,before,next,observed,allowed){
  const {closetPatch}=await import("./wardrobe.mjs");
  for(const {id,owner,group} of people){
    const outfit=next.outfits?.[id];
    if(group||!ordinary(outfit)||next.outfitKeys?.[id]||observed?.[id]!==outfit||
      normalize(before.outfits?.[id])===normalize(outfit)||/^(?:nothing|nude|naked|bare|undressed|unknown|unchanged|none)\b/i.test(outfit))continue;
    const host=owner||id,card=await api.character(host),{map}=closetPatch(card,id);
    const entries=Object.values(map).filter(Boolean);
    const key="o"+jobKey("collected",id,normalize(outfit)).slice(0,16);
    if(entries.length>=100||entries.filter(x=>x.auto===true).length>=15||Object.hasOwn(map,key)||
      entries.some(x=>normalize(x.outfit)===normalize(outfit)))continue;
    if(!await allowed(id,outfit))return;
    await api.request("/api/characters/"+enc(host),"PATCH",closetPatch(card,id,{[key]:{outfit,auto:true,at:Date.now()}}).body);
  }
}
export async function discover(api,config,chat,people,turns,proposals,allowed,userName){
  if(config.autoFriends==="off"||!Array.isArray(proposals))return;
  const first=s=>normalize(s).split(/\s+/)[0];
  const roots=people.filter(p=>!p.owner);
  const seen=new Set([...people.map(p=>first(p.name)),first(userName),first(chat.userName)]);
  const messages=visible(turns).slice(-16).filter(x=>x.role!=="user"&&x.id);
  let added=0;
  for(const p of proposals.slice(0,6)){
    if(added===2)break;
    const name=clip(p?.name,60).replace(/\s+/g," "),owner=p?.host??p?.hostCard;
    const host=owner?roots.find(x=>x.id===owner):roots.length===1?roots[0]:null;
    if(!host||seen.has(first(name))||!/^\p{Lu}[\p{L}’'-]+(?: \p{Lu}[\p{L}’'-]+)?$/u.test(name)||
       /^(user|you|me|narrator|assistant|system|player|note|ooc|scene|setting|time|location|mood|outfit|status|image|photo|stranger|someone|man|woman|girl|boy|bartender|driver|guard|everyone|the|waiter|waitress)$/i.test(first(name))||
       mentionsMinor(name+" "+clip(p?.appearance,600))||config.friendSkip?.some(k=>k.startsWith(host.id+"/")&&first(k.slice(host.id.length+1))===first(name)))continue;
    const mention=new RegExp("(?<![\\p{L}\\p{N}])"+name.split(" ")[0]+"(?![\\p{L}\\p{N}])","u");
    if(new Set(messages.filter(m=>mention.test(m.content)).map(m=>m.id)).size<2)continue;
    const friends=extensions(await api.character(host.id)).chromaLikenessFriends||{};
    const slot="f"+jobKey(host.id,normalize(name)).slice(0,12);
    if(Object.keys(friends).length>=12||Object.values(friends).filter(x=>x?.auto).length>=4||friends[slot]||Object.values(friends).some(x=>first(x?.name)===first(name))||!await allowed())continue;
    const friend={name,auto:true,foundIn:chat.id,...(ordinary(p.appearance)?{appearance:p.appearance}:{})};
    await api.request("/api/characters/"+enc(host.id),"PATCH",{data:{extensions:{chromaLikenessFriends:{[slot]:friend}},skipVersionSnapshot:true,versionSource:"Chroma Likeness"}});
    if(extensions(await api.character(host.id)).chromaLikenessFriends?.[slot]?.name!==name)throw Error("Friend save unconfirmed");
    seen.add(first(name));added++;
  }
}
export function prepareLooks(people,settings){
  for(const p of people){
    if(p.refs?.length||p.group||!p.name)continue;
    const pinned=settings["characterMemory/"+p.id]?.appearance;
    if(ordinary(pinned)){
      p.appearance=pinned.trim();
      p.lookSource="pinned";
      continue;
    }
    const guess=settings.config?.appearanceMode==="guess";
    if(!guess&&p.explicitLook)continue;
    const fingerprint=jobKey(p.name,p.appearance);
    const key="nativeLook/"+(guess?"guess/":"card/")+p.id;
    const saved=settings[key];
    const valid=saved?.fingerprint===fingerprint&&ordinary(saved.text);
    // One appearance memory for both runtimes: the extension's saved look (including
    // "Regenerate imagined appearance") wins when it is newer than the worker's own.
    const browser=settings[(guess?"appearanceGuess/":"appearanceExtract/")+p.id];
    const browserText=typeof browser?.text==="string"&&browser.text.trim().length>=4&&!mentionsMinor(browser.text)?clip(browser.text.trim(),1400):"";
    if(browserText&&(!valid||Number(browser.at||0)>Number(saved.at||0))){p.appearance=browserText;p.lookSource="extension";}
    else if(valid)p.appearance=saved.text;
    else p.extract={key,fingerprint,mode:guess?"imagine":"extract"};
  }
}
export function rememberLooks(people,looks,fresh){
  const patch={};
  for(const p of people){
    const value=looks?.[p.id],x=p.extract;
    if(!x||!ordinary(value)||fresh[x.key]?.fingerprint===x.fingerprint)continue;
    patch[x.key]={fingerprint:x.fingerprint,text:value.trim(),at:Date.now()};
    p.appearance=value.trim();
  }
  return patch;
}
