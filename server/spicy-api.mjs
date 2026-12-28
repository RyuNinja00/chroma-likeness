// Direct, opt-in worker adapter. No automatic replay or cross-provider fallback.
import {randomUUID} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {HttpError} from "./api.mjs";
import {boundedBody,checkedImage,spicyGenerators,lengthLimitFrom} from "./providers.mjs";
import {imageField,videoPath,spicySchema,nearestRatio,imagePath} from "./live-models.mjs";
import {editSpec} from "./editor-routing.mjs";

const api="https://api.spicyapi.ai/api/v1";
// Storage requests must never carry the SpicyAPI bearer token or follow redirects.
function storageUrl(value){
  const url=new URL(value);
  const trusted=/(^|\.)spicyapi\.ai$|\.r2\.cloudflarestorage\.com$|\.s3([.-][a-z0-9-]+)?\.amazonaws\.com$/.test(url.hostname);
  if(!trusted||url.protocol!=="https:"||url.port||url.username||url.password)throw Error("Unexpected SpicyAPI media location");
  return url.href;
}
export const clipModel="alibaba/wan-2.2-spicy/image-to-video";
export function renderSpicy(request,key,fetcher=fetch,options={}){
  return runTask(request,key,fetcher,options,false);
}
export function renderClip(request,key,fetcher=fetch,options={}){
  return runTask(request,key,fetcher,options,true);
}
function requiredInputs(schema,input){
  for(const key of schema.required||[]){
    if(Object.hasOwn(input,key))continue;
    if(schema.properties[key]?.default===undefined)throw Error("Unsupported required model input");
  }
  return input;
}
function clipInput(model,schema,uri,prompt){
  const props=schema.properties;
  if(prompt.length>props.prompt.maxLength)throw Error("Video prompt too long");
  const first=["image_url","first_frame_url","first_frame","start_image_url","start_image","input_image_url","input_image","image","start_frame_url"]
    .find(k=>props[k]?.type==="string");
  const field=first?{key:first}:imageField(props);
  if(!field||field.min>1||field.max<1)throw Error("Video needs a single opening frame");
  const input={prompt,[field.key]:field.array?[uri]:uri};
  const duration=["duration_seconds","duration","duration_in_seconds","seconds"].find(k=>props[k]);
  if(duration){
    const d=props[duration],value=d.enum?.find(x=>/^(5|5s)$/.test(String(x)))??(d.type==="string"?"5":5);
    if(d.enum&&!d.enum.includes(value)||d.minimum>5||d.maximum<5||d.const!=null&&d.const!==value||
      d.multipleOf&&5%d.multipleOf!==0)throw Error("Five-second video unavailable");
    input[duration]=value;
  }else if(![clipModel,"alibaba/wan-2.2/image-to-video"].includes(model))throw Error("Unconfirmed video duration");
  for(const key of ["generate_audio","enable_audio","audio","sound","with_audio"]){
    if(props[key]?.type==="boolean"){
      if(props[key].const===true||props[key].enum&&!props[key].enum.includes(false))throw Error("Silent video unavailable");
      input[key]=false;
    }
  }
  if(props.resolution?.enum?.includes("720p"))input.resolution="720p";
  return requiredInputs(schema,input);
}
export async function inspectClip(model,key,fetcher=fetch){
  if(!videoPath(model))throw Error("Unsupported video model");
  const schema=await spicySchema(model,key,fetcher,true);
  clipInput(model,schema,"",""); // Verify compatibility before any writer call.
  return schema;
}
export function modelInput(schema,model,prompt,refs,strength,ratio){
  const props=schema.properties;
  if(prompt.length>props.prompt.maxLength)throw Error("Model prompt too long");
  const input={prompt};
  if(refs.length){
    const field=imageField(props);
    if(!field||refs.length>field.max||refs.length<field.min)throw Error("Reference count outside model limits");
    input[field.key]=field.array?refs:refs[0];
  }
  if(editSpec(model)?.kind==="repaint"){
    const field=["strength","denoise","denoising_strength","image_strength"].find(k=>props[k]?.type==="number");
    if(!field)throw Error("Unknown repaint strength");
    const {minimum=0,maximum=1}=props[field];
    if(minimum>maximum||minimum>1||maximum<0)throw Error("Unsupported repaint range");
    input[field]=Math.max(minimum,Math.min(maximum,strength??0.6));
  }
  if(props.aspect_ratio){
    const aspect=props.aspect_ratio.enum?nearestRatio(ratio,props.aspect_ratio.enum):ratio;
    if(aspect)input.aspect_ratio=aspect;
  }
  if(props.resolution?.enum?.length&&props.resolution.default===undefined){
    const normal=props.resolution.enum.find(x=>/^(1k|1024|720p)$/i.test(x));
    if(normal)input.resolution=normal;
  }
  return requiredInputs(schema,input);
}
export async function inspectEditor(request,cfg,fetcher){
  const {model,prompt,references,strength,ratio}=request;
  if(!editSpec(model)||!cfg.imageKey)throw Error("Unknown reference editor");
  if(cfg.allowed&&!await cfg.allowed())throw Object.assign(Error("Editor selection cancelled"),{cancelled:true});
  let schema;
  try{schema=await spicySchema(model,cfg.imageKey,fetcher);}
  catch(e){if([404,410].includes(e.status)||e.message==="Model unavailable or mismatched")return null;throw e;}
  try{modelInput(schema,model,prompt,references,strength,ratio);return schema;}catch{return null;}
}
async function runTask({model,prompt,references,ratio,strength,editorSchema,clipSchema},key,fetcher,
    {id=randomUUID(),wait=delay,allowed=async()=>true},video){
  const spec=editSpec(model);
  const custom=editorSchema&&imagePath(model,references.length>0);
  if(!key||!prompt?.trim()||(video?!videoPath(model)||references.length!==1:spec?(!references.length||references.length>spec.refs||prompt.length>spec.limit):
      !custom&&(!spicyGenerators.has(model)||references.length)))throw Error("Invalid SpicyAPI input");
  const deadline=Date.now()+(video?900000:360000);
  async function request(url,opts,timeout=45000){
    const left=deadline-Date.now();
    if(left<=0)throw Error("SpicyAPI task timed out");
    const response=await fetcher(url,{...opts,redirect:"error",signal:AbortSignal.timeout(Math.min(left,timeout))});
    if(!response.ok){
      const err=Object.assign(new HttpError(response.status,"SpicyAPI"),phase);
      if(!video&&phase.submission&&[400,422].includes(response.status)){
        // Provider messages can echo sensitive input. Keep only a numeric prompt limit.
        const body=await boundedBody(response,16384).catch(()=>null);
        const detail=body?.toString()||"";
        const limit=/\bprompt\b/i.test(detail)&&!/policy|moderat|safety|filter|negative.prompt/i.test(detail)&&lengthLimitFrom(detail);
        if(limit)err.detail="prompt maximum "+limit+" characters";
      }
      throw err;
    }
    return response;
  }
  // Where a failure happened, so a fallback only follows a refused submission or a failed
  // task, and never re-bills a finished render whose download failed.
  let phase={};
  async function call(path,body,headers={}){
    const response=await request(api+path,{method:body?"POST":"GET",headers:{
      authorization:"Bearer "+key,...(body?{"content-type":"application/json"}:{}),...headers},
      body:body?JSON.stringify(body):undefined});
    const result=JSON.parse((await boundedBody(response,512*1024)).toString());
    if(result.code!=null&&Number(result.code)!==200)throw Error("SpicyAPI rejected request");
    return result.data??result;
  }
  async function active(){
    if(!await allowed())throw Object.assign(Error("SpicyAPI submission cancelled"),{cancelled:true});
  }
  async function upload(uri){
    const m=/^data:(image\/(?:png|jpeg|webp));base64,([a-z0-9+/]+={0,2})$/i.exec(uri);
    if(!m||m[2].length>14*1024*1024)throw Error("Invalid SpicyAPI reference");
    const bytes=Buffer.from(m[2],"base64");
    const blob=await checkedImage(new Blob([bytes],{type:m[1]}));
    if(bytes.length>10*1024*1024)throw Error("SpicyAPI reference too large");
    const ticket=await call("/common/upload-url",{contentType:blob.type,bytes:bytes.length});
    if(ticket.method!=="PUT"||!/^fil_[a-z0-9_-]+$/i.test(ticket.fileId)||bytes.length>ticket.maxBytes)
      throw Error("Invalid SpicyAPI upload ticket");
    const headers=new Headers(ticket.headers);
    for(const name of headers.keys())if(!/^(content-type|content-length|content-md5|x-amz-[a-z0-9-]+)$/.test(name))
      throw Error("Unexpected storage header");
    await request(storageUrl(ticket.uploadUrl),{method:"PUT",headers,body:bytes});
    const done=await call("/files/"+ticket.fileId+"/commit",{});
    if(done.uri!=="spicy://f/"+ticket.fileId)throw Error("SpicyAPI reference unconfirmed");
    return done.uri;
  }
  let schema;
  if(video){
    await active();
    schema=clipSchema??await inspectClip(model,key,fetcher);
    clipInput(model,schema,"",prompt); // Validate before uploading a private photo.
  }
  if(spec?.kind==="repaint"&&!editorSchema)
    editorSchema=await inspectEditor({model,prompt,references,strength},{imageKey:key,allowed},fetcher);
  if(spec?.kind==="repaint"&&!editorSchema)throw Error("Unsupported reference editor schema");
  if(editorSchema)modelInput(editorSchema,model,prompt,references,strength,ratio);
  const refs=[];
  for(const uri of references){await active();refs.push(await upload(uri));}
  const input=video?clipInput(model,schema,refs[0],prompt):{prompt};
  if(editorSchema)Object.assign(input,modelInput(editorSchema,model,prompt,refs,strength,ratio));
  else if(spec?.kind==="qwen")input.image_url=refs[0];
  else if(spec)input.image_urls=refs;
  if(!editorSchema&&model.startsWith("bytedance/seedream-")&&["1:1","3:4","4:3","9:16","16:9","2:3","3:2"].includes(ratio))input.aspect_ratio=ratio;
  await active();
  phase={submission:true};
  let task=await call("/jobs/createTask",{model,input},{"Idempotency-Key":id});
  const taskId=task?.taskId;
  if(typeof taskId!=="string"||!/^job_[a-z0-9_-]+$/i.test(taskId))throw Error("Unconfirmed SpicyAPI submission");
  phase={};
  const word=x=>String(x??"").replace(/[^\w .:-]+/g," ").trim().slice(0,60);
  for(;;){
    if(task.taskId!==taskId)throw Error("SpicyAPI task changed");
    if(task.state==="succeeded"){
      const assets=task.output?.assets;
      const asset=(video&&Array.isArray(assets)&&assets.find(a=>
        /^video\//i.test(a?.mime||a?.contentType||"")||/\.(mp4|webm)(?:[?#]|$)/i.test(a?.url)))||assets?.[0];
      if(asset&&!asset.pending&&asset.url){
        phase={afterRender:true};
        const result=await request(storageUrl(asset.url),{method:"GET"},90000);
        const bytes=await boundedBody(result,30*1024*1024);
        const cost=Number(task.cost);
        let blob;
        if(video){
          const mp4=bytes.length>=16&&bytes.toString("ascii",4,8)==="ftyp"&&/^(?:iso.|mp4.|avc1|M4V |dash)/.test(bytes.toString("ascii",8,12));
          const webm=bytes.length>=16&&bytes.readUInt32BE(0)===0x1a45dfa3&&bytes.subarray(0,256).includes("webm");
          if(!mp4&&!webm)throw Error("Invalid video payload");
          blob=new Blob([bytes],{type:mp4?"video/mp4":"video/webm"});
        }else blob=await checkedImage(new Blob([bytes],{type:"image/png"}));
        return {model,blob,...(Number.isFinite(cost)&&cost>=0&&cost<100?{cost}:{})};
      }
      if(!asset?.pending)throw Error("SpicyAPI returned no result");
    }else if(!["queued","running"].includes(task.state)){
      // Keep SpicyAPI's own state and error code (a refusal reads like CONTENT_POLICY) for the log.
      const state=word(task.state),code=word(task.errorCode);
      throw Object.assign(Error("SpicyAPI task did not complete"+(state?" ("+state+(code?", "+code:"")+")":"")),
        {taskFailed:/fail/i.test(state),...(task.errorMessage?{detail:word(task.errorMessage)}:{})});
    }
    // Once submitted, finish collecting the result for the existing recovery
    // spool. The worker checks pause/cancellation again before delivery.
    if(Date.now()>=deadline)throw Error("SpicyAPI timed out");
    await wait(3000);
    task=await call("/jobs/recordInfo?taskId="+encodeURIComponent(taskId));
  }
}
