// Resolve capabilities before touching a reference or submitting a job.
// Model IDs are fixed here. A writer can describe the change, never pick a route.
import {spicyEditProfile} from "./spicy-prompts.mjs";
import {mentionsMinor} from "./adult-rules.mjs";

const repaints=new Set(["alibaba/z-image-turbo-lora/edit","alibaba/z-image-base-lora/edit"]);
const seedream=["bytedance/seedream-5.5/edit","bytedance/seedream-5.0-pro/edit"];
const qwen="alibaba/qwen-image-spicy-edit/edit";
export function editSpec(model){
  return repaints.has(model)?{kind:"repaint",refs:1,limit:1500,scene:900,
    writer:"Describe the whole finished photo including pose, clothes, place, lighting and framing. Return change as small for a detail or big for a new place, pose or outfit. For a set give change in each shot."}:spicyEditProfile(model);
}
export function editorSettings(config){
  return {live:config.serverModelChecks==="live"&&["venice","spicyapi"].includes(config.imageProvider),
    bigHandoff:["off","qwen"].includes(config.bigHandoff)?config.bigHandoff:"auto",
    fallback:["compatible","written"].includes(config.serverEditorFallback)?config.serverEditorFallback:"strict"};
}
export function editorRoute(cfg,p,cast){
  const hearts=cast.filter(c=>c?.refs?.length).length;
  if(!hearts||cfg.shared)return {};
  const allow=["compatible","written"].includes(cfg.fallback);
  const text=cfg.fallback==="written"&&cfg.gen&&!p.followPhoto;
  if(cfg.imageProvider==="spicyapi"){
    const spec=editSpec(cfg.edit);
    if(!spec&&!cfg.live)return {blocked:true};
    const slots=cfg.caps?.editing&&cfg.caps.model===cfg.edit?cfg.caps.refs:Infinity;
    if(cast.length>1&&(hearts!==cast.length||Math.min(slots,spec?.refs??4)<hearts)){
      if(allow&&hearts===cast.length)return {alternates:seedream.filter(id=>id!==cfg.edit)};
      return text?{written:true}:{blocked:true};
    }
    if(spec?.kind==="repaint"&&p.change==="big"&&cfg.bigHandoff!=="off")
      return {alternates:cfg.bigHandoff==="qwen"?[qwen,...seedream]:[...seedream,qwen],repaint:true};
  }
  if(cfg.imageProvider==="runware"&&cfg.edit==="runware:108@20"&&hearts>1)
    return allow?{edit:"runware:108@22"}:{blocked:true};
  if(!cfg.edit&&cfg.imageProvider&&cfg.imageProvider!=="comfyui"&&text)return {written:true};
  return {};
}
export function writtenInput(p,cast){
  // Do not paste raw card descriptions, reference data or private URLs into a prompt.
  if(p.followPhoto)throw Error("Follow-up requires a reference editor");
  const notes=cast.map((c,i)=>{
    const traits=String(c.traits||"").split("Match reference details:")[0].trim();
    const detail=traits||((c.explicitLook||["pinned","extension","learned"].includes(c.lookSource))?c.appearance:"");
    const label=String(c.name||"Person "+(i+1)).slice(0,80);
    if(typeof detail!=="string"||detail.trim().length<4||mentionsMinor(label+" "+detail)||/data:|https?:|\/api\/gallery/i.test(label+" "+detail))
      throw Error("Save a usable written appearance before rendering without a heart");
    return label+" — "+detail.slice(0,450);
  });
  return {plan:{...p,clothing:undefined,prompt:p.prompt+" "+notes.join(". ")},cast:cast.map(c=>({...c,refs:[]}))};
}
