// Direct, opt-in worker adapter. No automatic replay or cross-provider fallback.
import {randomUUID} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {HttpError} from "./api.mjs";
import {boundedBody,checkedImage,spicyGenerators,lengthLimitFrom} from "./providers.mjs";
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
function clipInput(schema,uri,prompt){
  const props=schema?.properties;
  if(!props?.prompt)throw Error("Missing video model schema");
  const many=["image_urls","images","reference_images"].find(k=>props[k]?.type==="array");
  const one=["image_url","image","first_frame_url","first_frame","start_image_url","start_image","input_image"].find(k=>props[k]?.type==="string");
  if(!many&&!one)throw Error("Missing video image field");
  const input={prompt,[many||one]:many?[uri]:uri};
  if(props.duration){
    const d=props.duration;
    if(d.enum&&!d.enum.map(Number).includes(5)||d.minimum>5||d.maximum<5)throw Error("Five-second video unavailable");
    input.duration=d.type==="string"?"5":5;
  }
  if(props.resolution?.enum?.includes("720p")&&props.resolution.default===undefined)input.resolution="720p";
  if(schema.required?.some(k=>!Object.hasOwn(input,k)&&props[k]?.default===undefined))throw Error("Unsupported video setting");
  return input;
}
// Probe only candidate editors, never a user-supplied URL. Treat an absent
// listing or an incompatible schema as unavailable, not a transport failure.
function editorInput(schema,model,prompt,refs,strength){
  const props=schema?.properties;
  if(!props?.prompt||prompt.length>props.prompt.maxLength)return null;
  const many=["image_urls","images","reference_images"].find(k=>props[k]?.type==="array");
  const one=["image_url","image","input_image","image_uri","input_image_url"].find(k=>props[k]?.type==="string");
  if(many?refs.length>props[many].maxItems||refs.length<props[many].minItems:!one||refs.length!==1)return null;
  const input={prompt,[many||one]:many?refs:refs[0]};
  if(editSpec(model).kind==="repaint"){
    const field=["strength","denoise","denoising_strength","image_strength"].find(k=>props[k]?.type==="number");
    if(!field)return null;
    const {minimum=0,maximum=1}=props[field];
    if(minimum>maximum||minimum>1||maximum<0)return null;
    input[field]=Math.max(minimum,Math.min(maximum,strength??0.6));
  }
  if(schema.required?.some(k=>!Object.hasOwn(input,k)&&props[k]?.default===undefined))return null;
  return input;
}
export async function inspectEditor(request,cfg,fetcher){
  const {model,prompt,references,strength}=request;
  if(!editSpec(model)||!cfg.imageKey)throw Error("Unknown reference editor");
  if(cfg.allowed&&!await cfg.allowed())throw Object.assign(Error("Editor selection cancelled"),{cancelled:true});
  const r=await fetcher(api+"/models/"+model+"?includeSchema=1",{method:"GET",redirect:"error",
    headers:{authorization:"Bearer "+cfg.imageKey},signal:AbortSignal.timeout(15000)});
  if([404,410].includes(r.status))return null;
  if(!r.ok)throw new HttpError(r.status,"SpicyAPI");
  const response=JSON.parse((await boundedBody(r,512*1024)).toString());
  if(response.code!=null&&Number(response.code)!==200)throw Error("Editor lookup failed");
  const schema=(response.data??response).inputSchema;
  return editorInput(schema,model,prompt,references,strength)?schema:null;
}
async function runTask({model,prompt,references,ratio,strength,editorSchema},key,fetcher,
    {id=randomUUID(),wait=delay,allowed=async()=>true},video){
  const spec=editSpec(model);
  if(!key||!prompt?.trim()||(video?model!==clipModel||references.length!==1:spec?(!references.length||references.length>spec.refs||prompt.length>spec.limit):
      (!spicyGenerators.has(model)||references.length)))throw Error("Invalid SpicyAPI input");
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
    schema=(await call("/models/"+clipModel+"?includeSchema=1")).inputSchema;
    clipInput(schema,"",prompt); // Validate before uploading a private photo.
  }
  if(spec?.kind==="repaint"&&!editorSchema)
    editorSchema=await inspectEditor({model,prompt,references,strength},{imageKey:key,allowed},fetcher);
  if((spec?.kind==="repaint"||editorSchema)&&!editorInput(editorSchema,model,prompt,references,strength))
    throw Error("Unsupported reference editor schema");
  const refs=[];
  for(const uri of references){await active();refs.push(await upload(uri));}
  const input=video?clipInput(schema,refs[0],prompt):{prompt};
  if(editorSchema)Object.assign(input,editorInput(editorSchema,model,prompt,refs,strength));
  else if(spec?.kind==="qwen")input.image_url=refs[0];
  else if(spec)input.image_urls=refs;
  if(model.startsWith("bytedance/seedream-")&&(!editorSchema||editorSchema.properties.aspect_ratio&&(!editorSchema.properties.aspect_ratio.enum||editorSchema.properties.aspect_ratio.enum.includes(ratio)))&&["1:1","3:4","4:3","9:16","16:9","2:3","3:2"].includes(ratio))input.aspect_ratio=ratio;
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
      const asset=task.output?.assets?.[0];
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
