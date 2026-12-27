import {validate,visionSettings} from "./providers.mjs";
export function budgetLimit(value) {
  const n=Number(value ?? 24);
  if(!Number.isInteger(n)||n<1||n>1000)throw new Error("MAX_JOBS_PER_24H must be an integer from 1 to 1000");
  return n;
}
export function providerLimits(env=process.env,limit=budgetLimit(env.MAX_JOBS_PER_24H)){
  const inherit=value=>value===undefined||value===""?limit:value;
  return {text:budgetLimit(inherit(env.MAX_TEXT_CALLS_PER_24H)),image:budgetLimit(inherit(env.MAX_IMAGE_CALLS_PER_24H))};
}
// An unavailable Engine must not be polled aggressively for hours.
export function scheduledDelay(failures,seconds=6){
  return failures>0?Math.min(120000,seconds*1000*2**Math.min(failures,5)):seconds*1000;
}
// Local-time reservation windows for independent services sharing an account.
export function quietHours(value=""){
  if(!value)return [];
  return value.split(",").map(part=>{
    const m=/^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(part.trim());
    if(!m||Number(m[1])>23||Number(m[3])>23||Number(m[2])>59||Number(m[4])>59)throw Error("CHROMA_QUIET_HOURS must use HH:MM-HH:MM ranges");
    const start=Number(m[1])*60+Number(m[2]),end=Number(m[3])*60+Number(m[4]);
    if(start===end)throw Error("Quiet hours cannot have identical endpoints");
    return {start,end};
  });
}
export function reservedTime(ranges,date=new Date()){
  const minute=date.getHours()*60+date.getMinutes();
  return ranges.some(({start,end})=>start<end?minute>=start&&minute<end:minute>=start||minute<end);
}
// Blank fields inherit Docker settings. Explicit host ceilings and reservations
// are never relaxed by a shared extension-storage write.
const present=x=>typeof x==="string"&&!!x.trim();
const credentials={openuncensored:["CHROMA_OPENUNCENSORED_KEY","ouKey"],nanogpt:["CHROMA_NANOGPT_KEY","nanoKey"],redpill:["CHROMA_REDPILL_KEY","redpillKey"],
  venice:["CHROMA_VENICE_KEY","veniceKey"],runware:["CHROMA_RUNWARE_KEY","runwareKey"],spicyapi:["CHROMA_SPICYAPI_KEY","spicyKey"]};
function asNumber(value,min,max){
  if(!Number.isInteger(value)||value<min||value>max)throw Error("Invalid number");
  return value;
}
function modelId(value){
  return typeof value==="string"&&value.trim()===value&&value.length<=256&&!/[\u0000-\u001f\u007f]/.test(value)?value:"";
}
export function resolveCompanion(config={},env=process.env){
  const draft=config.companion;
  const revision=typeof draft?.revision==="string"&&/^[a-zA-Z0-9_-]{1,80}$/.test(draft.revision)?draft.revision:null;
  const p=draft??{};
  let error="Invalid Docker settings format. Save settings again.";
  try{
    if(draft!==undefined&&(!revision||p.version!==1))throw Error();
    const cap=(name,value,fallback)=>{
      const ceiling=present(env[name])?budgetLimit(env[name]):1000;
      if(value==null)return present(env[name])?ceiling:fallback;
      error=name+" must be between 1 and "+ceiling+".";
      return asNumber(value,1,ceiling);
    };
    const limit=cap("MAX_JOBS_PER_24H",p.jobs,24);
    const providerLimits={text:cap("MAX_TEXT_CALLS_PER_24H",p.text,limit),image:cap("MAX_IMAGE_CALLS_PER_24H",p.image,limit)};
    error="Choose a polling interval from 6 to 60 seconds.";
    const seconds=asNumber(p.seconds??6,6,60);
    error="Use HH:MM-HH:MM quiet hours with distinct endpoints.";
    const extra=p.quiet??"";
    if(typeof extra!=="string"||extra.length>256)throw Error();
    const quiet=[...quietHours(env.CHROMA_QUIET_HOURS),...quietHours(extra)];
    error="Choose Docker default, off, RedPill or Venice for server vision.";
    let vision=visionSettings(env);
    switch(p.vision??"inherit"){
      case "inherit":break;
      case "off":vision={provider:"off"};break;
      case "redpill":
      case "venice":
        error="Enter the server vision model ID.";
        if(!modelId(p.model))throw Error();
        vision={provider:p.vision,vision:p.model,key:env[credentials[p.vision][0]]};
        break;
      default:throw Error();
    }
    if(vision.vision&&!present(vision.key)&&(p.vision==="venice"||vision.provider==="redpill")){
      error="Missing Docker vision key for "+vision.provider+". Choose another provider or turn server vision off.";
      throw Error();
    }
    if(!present(vision.key))vision={provider:"off"};
    return {revision,limit,providerLimits,seconds,quiet,vision};
  }catch{return {revision,error,seconds:6};}
}
const clock=n=>String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
// Construct an allowlist. Never copy a provider config, key or request into the heartbeat.
export function companionReport(config,settings,env=process.env){
  const keys=Object.fromEntries(Object.entries(credentials).map(([name,[key,field]])=>[
    name,present(env[key])?"Docker":field&&present(config[field])?"extension":"missing"
  ]));
  const report={version:1,revision:settings.revision,keys,shared:env.CHROMA_SHARED_MEDIA==="1",
    zone:Intl.DateTimeFormat().resolvedOptions().timeZone};
  if(settings.error)return {...report,error:settings.error};
  const {vision,quiet,seconds}=settings;
  report.seconds=seconds;
  report.quiet=quiet.map(x=>clock(x.start)+"-"+clock(x.end)).join(", ");
  report.vision=vision.vision?{provider:vision.provider,model:modelId(vision.vision)}:null;
  let cfg;
  try{cfg=validate(config,env);}catch(e){
    return {...report,warning:e instanceof TypeError?"Invalid provider settings. Save settings again.":e.message};
  }
  report.writer={provider:cfg.provider,model:modelId(cfg.writer)};
  if(!cfg.shared&&["spicyapi","venice"].includes(cfg.imageProvider))report.models=cfg.live?"live":"bundled";
  report.discovery=config.autoFriends==="off"?"manual":"automatic";
  report.editorFallback=cfg.shared?"shared Engine":cfg.fallback;
  report.image={provider:cfg.imageProvider,gen:modelId(cfg.gen),edit:modelId(cfg.edit)};
  if(!report.writer.model||cfg.imageProvider!=="comfyui"&&!report.image.gen)report.warning="Save valid writing and image model IDs.";
  else if(cfg.imageProvider!=="comfyui"&&!report.image.edit)report.warning="Select a compatible model for hearted pictures.";
  return report;
}
