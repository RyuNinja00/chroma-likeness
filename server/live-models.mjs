// Provider metadata is untrusted. Use fixed HTTPS origins, account-scoped
// short-lived successes and only the fields needed to construct a request.
import {createHash} from "node:crypto";
import {HttpError,boundedBody} from "./api.mjs";
const catalogs=new WeakMap();
const spicy="https://api.spicyapi.ai/api/v1/models/";
const venice="https://api.venice.ai/api/v1/models?type=";
export function modelPath(id){
  return typeof id==="string"&&id.length<=160&&/^[a-z0-9][a-z0-9_.-]*(?:\/[a-z0-9][a-z0-9_.-]*){1,4}$/i.test(id)&&!id.includes("..");
}
export const videoPath=id=>modelPath(id)&&/\/(?:image-to-video|i2v)$/.test(id);
export const imagePath=(id,edit)=>modelPath(id)&&(edit?/\/(?:edit|image-to-image|i2i)$/:/\/(?:text-to-image|t2i)$/).test(id);
const active=m=>m&&m.available!==false&&m.enabled!==false&&m.callable!==false&&!m.offline&&!m.model_spec?.offline;
export function nearestRatio(want,options){
  const value=r=>{const [w,h]=r.split(":").map(Number);return w/h;};
  const list=Array.isArray(options)?options.filter(r=>typeof r==="string"&&/^[1-9]\d{0,3}:[1-9]\d{0,3}$/.test(r)):[];
  if(!list.length)return undefined;
  const distance=r=>Math.abs(Math.log(value(r)/value(want||"1:1")));
  return list.reduce((a,b)=>distance(b)<distance(a)?b:a);
}
async function lookup(url,key,fetcher,fresh,parse){
  if(!key)throw Error("Missing model lookup key");
  let entries=catalogs.get(fetcher);
  if(!entries){entries=new Map();catalogs.set(fetcher,entries);}
  const id=createHash("sha256").update(key+"\n"+url).digest("hex");
  const saved=entries.get(id);
  if(!fresh&&saved?.until>Date.now())return saved.value;
  entries.delete(id);
  const r=await fetcher(url,{method:"GET",redirect:"error",headers:{authorization:"Bearer "+key},signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw new HttpError(r.status,"Model lookup");
  let body;
  try{body=JSON.parse((await boundedBody(r,url.startsWith(venice)?4*1024*1024:512*1024)).toString());}
  catch{throw Error("Invalid model catalogue response");}
  if(body?.code!=null&&Number(body.code)!==200)throw Error("Model lookup failed");
  const value=parse(body?.data??body);
  if(entries.size>=32)entries.delete(entries.keys().next().value);
  entries.set(id,{value,until:Date.now()+300000});
  return value;
}
export async function spicySchema(model,key,fetcher=fetch,fresh=false){
  if(!modelPath(model))throw Error("Invalid SpicyAPI model ID");
  return lookup(spicy+model+"?includeSchema=1",key,fetcher,fresh,m=>{
    const returned=m?.model??m?.modelId??m?.id;
    if(!active(m)||returned!=null&&returned!==model)throw Error("Model unavailable or mismatched");
    const modality=String(m.modality||m.type||"").toLowerCase();
    if(videoPath(model)?["audio","image","text"].includes(modality):["video","audio","text"].includes(modality))
      throw Error("Unexpected model modality");
    const schema=m.inputSchema;
    if(!schema?.properties?.prompt||typeof schema.properties.prompt!=="object"||schema.properties.prompt.type&&schema.properties.prompt.type!=="string"||
       schema.required!=null&&!Array.isArray(schema.required)||schema.oneOf||schema.anyOf||schema.allOf)
      throw Error("Unsupported model schema");
    return schema;
  });
}
const amount=n=>n!==null&&n!==""&&Number.isSafeInteger(Number(n))&&Number(n)>=0?Number(n):undefined;
export function imageField(props){
  const many=["image_urls","images","reference_images","input_images","reference_image_urls"].find(k=>props[k]?.type==="array");
  const one=["image_url","image","input_image","image_uri","input_image_url","reference_image","reference_image_url"].find(k=>props[k]?.type==="string");
  return many?{key:many,array:true,max:amount(props[many].maxItems)??4,min:amount(props[many].minItems)??1}:
    one?{key:one,array:false,max:1,min:1}:null;
}
export async function capabilities(cfg,editing,fetcher=fetch,fresh=false){
  const model=editing?cfg.edit:cfg.gen;
  if(!model||cfg.shared)throw Error("Select a direct image model");
  if(cfg.imageProvider==="spicyapi"){
    const schema=await spicySchema(model,cfg.imageKey,fetcher,fresh),props=schema.properties;
    const field=editing?imageField(props):null;
    if(editing&&(!field||!field.max))throw Error("Selected editor takes no references");
    return {model,editing,schema,refs:field?.max||0,limit:amount(props.prompt.maxLength),
      ratios:props.aspect_ratio?.enum};
  }
  if(cfg.imageProvider!=="venice")throw Error("Live model check supports direct SpicyAPI and Venice");
  const list=await lookup(venice+(editing?"inpaint":"image"),cfg.imageKey,fetcher,fresh,m=>{
    const list=Array.isArray(m)?m:m?.models??m?.items;
    if(!Array.isArray(list))throw Error("Unexpected Venice catalogue");
    return list;
  });
  const matches=list.filter(m=>m?.id===model);
  if(matches.length!==1||!active(matches[0]))throw Error("Selected Venice model unavailable");
  const spec=matches[0].model_spec||{},c=spec.constraints||{};
  const refs=amount(spec.capabilities?.maxInputImages??c.maxInputImages)??(c.combineImages===false?1:3);
  if(editing&&!refs)throw Error("Selected Venice editor takes no references");
  return {model,editing,refs:editing?refs:0,limit:amount(c.promptCharacterLimit??c.prompt_character_limit),
    ratios:c.aspectRatios??c.aspect_ratios,divisor:amount(c.widthHeightDivisor)};
}
