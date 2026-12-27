// Server diagnostics requested from the extension. Browser test buttons only prove
// that the browser's keys work; these run the worker's own writer or image settings.
// Generation tests use one counted attempt. Catalogue checks only read metadata.
import {jobKey} from "./ledger.mjs";
import {writerPing} from "./providers.mjs";
import {reservedTime} from "./companion.mjs";
import {capabilities} from "./live-models.mjs";
import {inspectClip,clipModel,modelInput} from "./spicy-api.mjs";
const kinds=new Set(["writer","image","models"]);
async function modelCheck(cfg,config,fetcher){
  const facts=[];
  let failed=false;
  const check=async(label,run)=>{
    try{facts.push(await run());}
    catch(e){
      failed=true;
      facts.push(label+(e.status?" HTTP "+e.status:" unavailable or incompatible"));
    }
  };
  if(!cfg.shared&&["spicyapi","venice"].includes(cfg.imageProvider)){
    for(const editing of [false,true]){
      if(editing&&!cfg.edit)continue;
      await check(editing?"Editor":"Generator",async()=>{
        const caps=await capabilities(cfg,editing,fetcher,true);
        if(caps.limit!=null&&caps.limit<64)throw Error("Prompt too short");
        if(caps.schema)modelInput(caps.schema,caps.model,"Check",editing?["sample"]:[],0.6,"1:1");
        return (editing?"Editor "+caps.refs+" refs":"Generator available")+(caps.limit?", "+caps.limit+" chars":"")+
          (Array.isArray(caps.ratios)&&caps.ratios.length?", "+caps.ratios.length+" ratios":"");
      });
    }
  }
  const key=(process.env.CHROMA_SPICYAPI_KEY||config.spicyKey||"").trim();
  const video=config.models?.video??clipModel;
  if(key&&video&&config.videoOn!==false){
    await check("Video",async()=>{
      await inspectClip(video,key,fetcher);
      return "Video accepts a 5s clip";
    });
  }
  if(!facts.length)return ["refused","Select direct SpicyAPI or Venice, or configure a SpicyAPI video model"];
  return [failed?"failed":"ok",facts.join(" · ")];
}
export function diagnosticRequest(s,c,now=Date.now()){
  const req=s.serverDiagnostic,result=s.serverDiagnosticResult;
  if(!req||typeof req.id!=="string"||!req.id||req.id.length>128||(c?.revision&&req.revision!==c.revision)||!kinds.has(req.kind))return null;
  if(result?.id===req.id||!Number.isFinite(req.at)||req.at>now+60000)return null;
  return {...req,expired:now-req.at>600000};
}
export async function processDiagnostic(worker,ext,s,c,{writer=writerPing,fetcher,version="unknown"}={}){
  const req=diagnosticRequest(s,c);
  if(!req)return false;
  const finish=async(status,detail="")=>{
    await worker.api.patch(ext,{serverDiagnosticResult:{id:req.id,kind:req.kind,status,detail:String(detail).slice(0,200),workerVersion:version,at:Date.now()}});
    return true;
  };
  if(req.expired)return finish("expired");
  if(c?.enabled&&c.paused)return finish("refused","server jobs are paused");
  if(reservedTime(worker.quiet))return finish("refused","provider quiet hours");
  let cfg;
  try{cfg=worker.providers.validate(s.config||{});}catch(e){return finish("failed","settings: "+e.message);}
  if(req.kind==="models")return finish(...await modelCheck(cfg,s.config,fetcher));
  const usage=worker.usage();
  if(usage.claims>=worker.limit)return finish("refused","daily job limit reached");
  if(req.kind==="writer"&&usage.text>=worker.providerLimits.text)return finish("refused","text allowance reached");
  if(req.kind==="image"&&usage.image>=worker.providerLimits.image)return finish("refused","image allowance reached");
  if(req.kind==="image"&&cfg.shared)return finish("refused","shared media mode: test pictures through Marinara");
  const id=jobKey("diagnostic",req.id);
  if(!await worker.ledger.claim(id,{kind:"diagnostic",accountingVersion:1}))return finish("refused","already run");
  const started=Date.now();
  try{
    if(req.kind==="writer"){
      await worker.ledger.mark(id,"planning",{textSubmittedAt:Date.now()});
      const r=await writer(cfg,fetcher);
      await worker.ledger.mark(id,"done");
      return finish("ok",r.model+" answered in "+(Date.now()-started)+" ms: "+r.reply);
    }
    await worker.ledger.mark(id,"generating",{imageSubmittedAt:Date.now()});
    const r=await worker.providers.image(cfg,{prompt:"A plain studio photo of a red apple on a white table.",ratio:"1:1",outfits:{}},{id:"diagnostic",name:"",refs:[]});
    await worker.ledger.mark(id,"done");
    return finish("ok",(r.model||cfg.gen||"image model")+" made a "+Math.round((r.blob?.size||0)/1024)+" KB picture in "+(Date.now()-started)+" ms (not posted)");
  }catch(e){
    await worker.ledger.mark(id,"failed",{httpStatus:e.status||null}).catch(()=>{});
    return finish("failed",(e.status?"HTTP "+e.status+": ":"")+(e.message||e.name));
  }
}
