// User-managed clothing reference catalog. Metadata only; never sends images to a model.
import {randomUUID} from "node:crypto";
const MAX=24;
const clean=(v,max)=>{if(typeof v!=="string"||v.trim().length>max)throw Error("Invalid reference note");return v.trim();};
const identifier=v=>typeof v==="string"&&v.length>0&&v.length<=512&&!/[\x00-\x1f]/.test(v);
export const referenceActions=new Set(["reference-add","reference-remove","reference-prefer","reference-rate","reference-note","reference-clear-preferred","reference-prune"]);
export function readLibrary(item){
 const raw=item?.nativeOutfitReferences;
 if(raw==null)return {version:1,items:[],preferredId:null};
 if(raw.version!==1||!Array.isArray(raw.items)||raw.items.length>MAX)throw Error("Invalid outfit reference library; inspect before editing");
 const ids=new Set(),links=new Set();
 for(const r of raw.items){
  if(!identifier(r?.id)||!identifier(r.chatId)||!identifier(r.galleryId)||!["unrated","up","down"].includes(r.rating)||typeof r.note!=="string"||r.note.length>240||ids.has(r.id))throw Error("Invalid outfit reference record");
  const link=JSON.stringify([r.chatId,r.galleryId]);
  if(links.has(link))throw Error("Duplicate outfit reference record");
  links.add(link);ids.add(r.id);
 }
 if(raw.preferredId!=null&&(!ids.has(raw.preferredId)||raw.items.find(r=>r.id===raw.preferredId)?.rating==="down"))throw Error("Invalid preferred reference");
 return {version:1,items:raw.items.map(r=>({...r})),preferredId:raw.preferredId??null};
}
export function galleryReference(rows,chatId,galleryId,origin){
 if(!identifier(galleryId)||!identifier(chatId)||!Array.isArray(rows))throw Error("Invalid gallery selection");
 const row=rows.find(r=>r?.id===galleryId);
 if(!row||typeof row.url!=="string")throw Error("Image not found in selected chat gallery");
 const url=new URL(row.url,origin),parts=url.pathname.split("/");
 if(url.origin!==origin||parts.length!==6||parts[1]!=="api"||parts[2]!=="gallery"||parts[3]!=="file"||decodeURIComponent(parts[4])!==chatId||!/\.(png|jpe?g|webp)$/i.test(parts[5])||url.search||url.hash)throw Error("Only a local still image from the selected chat may be linked");
 if(row.mediaType&&row.mediaType!=="image")throw Error("Select a still image");
 return {chatId,galleryId};
}
// Availability means a valid gallery metadata record exists, not that image bytes were read.
export function auditLibrary(item,rows,chatId,origin){
 const lib=readLibrary(item);
 if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.id!=="string"))throw Error("Invalid gallery listing; no cleanup performed");
 const seen=new Set();
 for(const r of rows){if(seen.has(r.id))throw Error("Ambiguous gallery listing; no cleanup performed");seen.add(r.id);}
 const entries=lib.items.map(r=>{
  if(r.chatId!==chatId)return {id:r.id,status:"other chat"};
  if(!seen.has(r.galleryId))return {id:r.id,status:"missing"};
  try{galleryReference(rows,chatId,r.galleryId,origin);return {id:r.id,status:"available"};}
  catch{return {id:r.id,status:"invalid metadata"};}
 });
 const counts={available:0,missing:0,invalid:0,otherChat:0};
 for(const row of entries)counts[{"available":"available","missing":"missing","invalid metadata":"invalid","other chat":"otherChat"}[row.status]]++;
 return {counts,entries,preferredStatus:entries.find(r=>r.id===lib.preferredId)?.status||"not selected",status:counts.available+" available; "+counts.missing+" missing; "+counts.invalid+" invalid; "+counts.otherChat+" in other chats"};
}
// Read-only inventory of one wardrobe. Invalid catalogs are reported, never overwritten.
export function referenceReport(closet,rows,chatId,origin){
 const outfits=[],totals={outfits:0,references:0,preferred:0,available:0,missing:0,invalid:0,otherChat:0,unreadable:0};
 if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.id!=="string")||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error("Invalid or ambiguous gallery listing");
 for(const [key,item] of Object.entries(closet||{})){
  if(!/^o[a-z0-9]+$/i.test(key)||typeof item?.outfit!=="string")continue;
  totals.outfits++;
  try{
   const lib=readLibrary(item),audit=auditLibrary(item,rows,chatId,origin);
   const byId=new Map(audit.entries.map(x=>[x.id,x.status]));
   totals.references+=lib.items.length;totals.preferred+=Number(Boolean(lib.preferredId));
   for(const field of ["available","missing","invalid","otherChat"])totals[field]+=audit.counts[field];
   outfits.push({key,title:typeof item.title==="string"?item.title.slice(0,60):"",preferredId:lib.preferredId,preferredStatus:audit.preferredStatus,counts:audit.counts,references:lib.items.map(r=>({id:r.id,chatId:r.chatId,galleryId:r.galleryId,rating:r.rating,note:r.note,status:byId.get(r.id)}))});
  }catch{
   totals.unreadable++;outfits.push({key,title:typeof item.title==="string"?item.title.slice(0,60):"",status:"unreadable catalog"});
  }
 }
 return {version:1,totals,outfits};
}
export function changeLibrary(item,action,{referenceId,gallery,note,rating,confirm,audit}={}){
 const lib=readLibrary(item),index=lib.items.findIndex(r=>r.id===referenceId);
 if(action==="reference-add"){
  if(!confirm||!identifier(gallery?.chatId)||!identifier(gallery?.galleryId))throw Error("Confirm the selected ordinary clothing reference");
  if(lib.items.some(r=>r.chatId===gallery.chatId&&r.galleryId===gallery.galleryId))throw Error("Image already linked");
  if(lib.items.length>=MAX)throw Error("Reference library is full (24)");
  lib.items.push({id:randomUUID(),...gallery,rating:"unrated",note:"",at:Date.now()});
 }else if(action==="reference-prune"){
  if(!confirm||!Array.isArray(audit?.entries))throw Error("Confirm cleanup of missing references");
  const missing=new Set(audit.entries.filter(x=>x.status==="missing").map(x=>x.id));
  lib.items=lib.items.filter(r=>!missing.has(r.id));
  if(missing.has(lib.preferredId))lib.preferredId=null;
 }else if(action==="reference-clear-preferred")lib.preferredId=null;
 else{
  if(index<0)throw Error("Unknown reference");
  const r=lib.items[index];
  if(action==="reference-remove"){
   if(!confirm)throw Error("Confirm reference removal");
   lib.items.splice(index,1);
   if(lib.preferredId===r.id)lib.preferredId=null;
  }else if(action==="reference-prefer"){
   if(r.rating==="down")throw Error("A negatively rated reference cannot be preferred");
   lib.preferredId=r.id;
  }else if(action==="reference-rate"){
   if(!["unrated","up","down"].includes(rating))throw Error("Invalid rating");
   r.rating=rating;
   if(rating==="down"&&lib.preferredId===r.id)lib.preferredId=null;
  }else if(action==="reference-note")r.note=clean(note,240);
  else throw Error("Unknown reference action");
 }
 return lib;
}
