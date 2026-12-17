import {learningActions} from "./clothing-learning.mjs";
import {wardrobe} from "./wardrobe.mjs";
import {jobKey,LedgerWriteError} from "./ledger.mjs";
const prefix="serverWardrobe/";
import {referenceActions} from "./outfit-references.mjs";
const actions=new Set(["save","edit","wear","clear","remove","audit","repair","reference-audit",...referenceActions,...learningActions]);
export async function processWardrobeRequest(api,ledger,ext,shared,control,operate=wardrobe,learning=null){
 if(!control?.enabled||!control.paused||typeof control.pauseToken!=="string")return false;
 const candidate=Object.entries(shared).find(([key,r])=>key.startsWith(prefix)&&r&&!r.receipt&&r.revision===control.revision&&r.pauseToken===control.pauseToken&&typeof r.id==="string"&&r.id.length>0&&r.id.length<=128&&shared["serverWardrobeResult/"+key.slice(prefix.length)]?.id!==r.id);
 if(!candidate)return false;
 const [key,req]=candidate,chatId=key.slice(prefix.length),resultKey="serverWardrobeResult/"+chatId;
 const hash=jobKey("wardrobe",chatId,req.revision,req.id);
 const prior=ledger.state.maintenance?.[hash];
 let record=prior;
 const base={id:req.id,revision:req.revision,at:Date.now()};
 const fresh=await api.storage(ext),c=fresh.serverRuntime,age=Date.now()-Number(fresh.serverWorkerStatus?.at||0);
 if(c?.revision!==req.revision||!c.paused||c.pauseToken!==req.pauseToken||fresh[key]?.id!==req.id||fresh.serverWorkerStatus?.drainedToken!==req.pauseToken||fresh.serverWorkerStatus?.drainedRevision!==req.revision||age<0||age>120000)return false;
 if(prior?.status==="claimed")record=await ledger.maintenanceReceipt(hash,{...base,status:"needs-review",detail:"Interrupted maintenance; inspect wardrobe before retrying"});
 else if(!prior){
  const analyzing=["learn","learn-batch","rate-learn","refresh-learning"].includes(req.action);
  const sameProvider=(req.visionProvider??"venice")===(learning?.config?.provider??"venice");
  const sameModel=req.visionModel===undefined||req.visionModel===learning?.config?.vision;
  const valid=(!analyzing||(sameProvider&&sameModel))&&actions.has(req.action)&&typeof req.person==="string"&&req.person.length>0&&req.person.length<=512&&Number.isFinite(req.at)&&req.at<=Date.now()+60000&&Date.now()-req.at<=1800000;
  if(!valid)record=await ledger.maintenanceReceipt(hash,{...base,status:"rejected",detail:"Invalid or expired request"});
  else{
   await ledger.maintenanceReceipt(hash,{...base,status:"claimed"});
   try{
    const result=await operate(api,{chatId,person:req.person,action:req.action,key:req.key,title:req.title,outfit:req.outfit,confirm:req.confirm===true,referenceId:req.referenceId,galleryId:req.galleryId,rating:req.rating,note:req.note,
      learning:learning&&{...learning,ledger,jobId:jobKey("learn",hash)},proposalId:req.proposalId,evidence:req.evidence,
      conditionProvider:req.conditionProvider,historyAt:req.historyAt,currentDescription:req.currentDescription,expected:{revision:req.revision,pauseToken:req.pauseToken,id:req.id,storageKey:key}});
    const detail=learningActions.has(req.action)||["audit","repair","reference-audit","reference-prune"].includes(req.action)?String(result?.status||"completed").slice(0,80):"Completed";
    record=await ledger.maintenanceReceipt(hash,{...base,status:"done",detail});
   }catch(e){
    if(e instanceof LedgerWriteError)throw e;
    record=await ledger.maintenanceReceipt(hash,{...base,status:"needs-review",detail:"Inspect wardrobe before retrying"+(Number.isInteger(e.status)?" (HTTP "+e.status+")":"")});
   }
  }
 }
 const latest=await api.storage(ext);
 if(latest[key]?.id===req.id&&latest[key]?.revision===req.revision)await api.patch(ext,{[key]:{id:req.id,revision:req.revision,pauseToken:req.pauseToken,person:req.person,action:req.action,receipt:true},[resultKey]:record});
 return true;
}
