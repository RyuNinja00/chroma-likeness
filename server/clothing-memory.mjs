// Count unique photos, never clicks. Rebuild the recommendation from current votes.
import {validateStudy} from "./garment-study.mjs";
import {jobKey} from "./ledger.mjs";
import {readLibrary} from "./outfit-references.mjs";

export const scopeKey=(chat,person,key)=>jobKey("clothing-v1",chat,person,key);
const fields=["color","fabric","pattern"];
const normalized=garments=>validateStudy({garmentsOnly:true,garments});
const uniqueMatch=(photo,category)=>{
  const matches=photo.garments.filter(g=>g.category===category);
  return matches.length===1?matches[0]:null;
};

export function summarize(samples,preferred=false){
  const positives=samples.filter(s=>s.rating==="up"),negatives=samples.filter(s=>s.rating==="down");
  if(!positives.length)throw Error("Missing positive photo");
  const target=positives[0],garments=structuredClone(target.garments);
  const categories=new Set(positives.flatMap(p=>p.garments.map(g=>g.category)));
  const disagreements=[],emphasis=[],corrections=[];
  for(const category of categories){
    const matches=positives.map(p=>uniqueMatch(p,category)).filter(Boolean);
    let garment=uniqueMatch({garments},category);
    if(!garment){
      if(garments.some(g=>g.category===category)||matches.length<2||
        matches.length<=positives.length/2||garments.length>=8)continue;
      garment={category,color:"unknown",fabric:"unknown",pattern:"unknown"};
      garments.push(garment);
    }
    for(const field of fields){
      const votes=new Map();
      for(const g of matches)if(g[field]!=="unknown")votes.set(g[field],(votes.get(g[field])||0)+1);
      if(votes.size>1)disagreements.push(category+" "+field);
      const winner=[...votes].find(([,count])=>count>=2&&count>matches.length/2);
      if(winner&&(!preferred||garment[field]==="unknown"))garment[field]=winner[0];
    }
    // A poor example may be cropped. Only emphasize a visible contradictory detail.
    const counts=new Map();
    let mismatches=0;
    for(const photo of negatives){
      const other=uniqueMatch(photo,category);
      if(!other)continue;
      const different=fields.filter(k=>other[k]!=="unknown"&&garment[k]!=="unknown"&&other[k]!==garment[k]);
      if(different.length)mismatches++;
      for(const field of different)counts.set(field,(counts.get(field)||0)+1);
    }
    if(mismatches)emphasis.push({category,count:mismatches});
    for(const [field,count] of counts)corrections.push({category,field,value:garment[field],count});
  }
  const study=normalized(garments);
  if(!study)throw Error("Invalid garment memory");
  return {description:study.description,garments:study.garments,summary:{
    positive:positives.length,negative:negatives.length,disagreements,
    emphasis:emphasis.sort((a,b)=>b.count-a.count),
    corrections:corrections.sort((a,b)=>b.count-a.count).slice(0,3)
  }};
}

export function recall(item,chat,rows,cache,model){
  const entries={};
  for(const row of readLibrary(item).items){
    if(row.chatId!==chat||row.rating==="unrated")continue;
    const matches=rows.filter(x=>x?.id===row.galleryId);
    const id=jobKey(row.id,row.galleryId),old=cache?.[id];
    if(old?.model!==model||matches.length!==1||old.pathHash!==jobKey(matches[0].url))continue;
    const study=normalized(old.garments);
    if(study)entries[id]={...old,garments:study.garments};
  }
  return entries;
}

export function combine(item,chat,primary,entries){
  const lib=readLibrary(item),used=new Set(),samples=[];
  // Remove duplicates even when two gallery IDs point to identical bytes.
  for(const row of [primary,...lib.items]){
    if(row.chatId!==chat||row.rating==="unrated")continue;
    const entry=entries[jobKey(row.id,row.galleryId)];
    if(!entry||used.has(entry.digest))continue;
    used.add(entry.digest);
    samples.push({rating:row.rating,garments:entry.garments});
  }
  return summarize(samples,primary.id===lib.preferredId);
}

// Preserve the original hash format for approvals made before field-level feedback.
export function guidanceHash(chat,person,key,outfit,record){
  return jobKey(chat,person,key,outfit,record.emphasis,...(record.corrections==null?[]:[record.corrections]));
}

// Only the human-approved, ledger-bound vocabulary can go directly to an image prompt.
export function approvedGuidance(ledger,item,chat,person,key){
  const record=item?.nativeGuidance;
  if(!record||record.chat!==chat)return null;
  const job=ledger.state.jobs[record.jobId];
  if(!job?.guidanceHash||job.guidanceHash!==guidanceHash(chat,person,key,item.outfit,record))return null;
  return {description:item.outfit,emphasis:record.emphasis,corrections:record.corrections||[]};
}
