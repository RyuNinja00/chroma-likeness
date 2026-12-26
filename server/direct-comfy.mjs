import {randomUUID,randomInt} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {boundedBody,checkedImage,referenceId} from "./providers.mjs";
import {HttpError} from "./api.mjs";

// Pure workflow builders shared with the original extension. A regression
// test compares these definitions to the single-file client on each build.
const comfyFacePreset = "PLUS FACE (portraits)";
const comfySpeeds = {
  standard: { label: "Standard · DPM++ 2M SDE Karras, 30 steps, CFG 3.5", sampler: "dpmpp_2m_sde", scheduler: "karras", steps: 30, cfg: 3.5, detailSteps: 12 },
  dmd: { label: "DMD2 · LCM Exponential, 8 steps, CFG 1", sampler: "lcm", scheduler: "exponential", steps: 8, cfg: 1, detailSteps: 4 },
  lightning: { label: "Lightning / Hyper · DPM++ SDE Karras, 6 steps, CFG 1.5", sampler: "dpmpp_sde", scheduler: "karras", steps: 6, cfg: 1.5, detailSteps: 3 },
};
function comfySpeed(model, config) {
  const pick = config.comfy?.speed || "auto";
  const kind = Object.hasOwn(comfySpeeds,pick) ? pick : /dmd|lcm/i.test(model) ? "dmd" : /lightning|hyper|turbo/i.test(model) ? "lightning" : "standard";
  return { kind, ...comfySpeeds[kind] };
}
function comfyLikeness(config) {
  const w = Number(config.comfy?.likeness);
  return w > 0 && w <= 1.5 ? w : 0.75;
}
function comboValues(spec) {
  if (Array.isArray(spec?.[0])) return spec[0];
  if (Array.isArray(spec?.[1]?.options)) return spec[1].options;
  return [];
}
function comfyGraph({ ckpt, positive, negative, width, height, seed, speed, likeness = 0.75, faces = [], pair = null, detail = false, output = "PreviewImage" }) {
  const g = {}, at = (id, class_type, inputs, title) => { g[id] = { class_type, inputs, ...(title ? { _meta: { title } } : {}) }; return id; };
  at("1", "CheckpointLoaderSimple", { ckpt_name: ckpt }, "Checkpoint (Lustify)");
  let model = ["1", 0];
  const faceImage = (names, n) => {
    let img = null;
    names.forEach((name, i) => {
      const load = at(n + "0" + i, "LoadImage", { image: name }, "Hearted picture " + (i + 1));
      const prep = at(n + "1" + i, "PrepImageForClipVision", { image: [load, 0], interpolation: "LANCZOS", crop_position: "top", sharpening: 0 });
      img = img ? [at(n + "2" + i, "ImageBatch", { image1: img, image2: [prep, 0] }), 0] : [prep, 0];
    });
    return img;
  };
  if (faces.length || pair) {
    at("10", "IPAdapterUnifiedLoader", { model, preset: comfyFacePreset }, "IPAdapter Plus Face");
    const apply = (id, from, image, mask, title) => at(id, "IPAdapterAdvanced", {
      model: from, ipadapter: ["10", 1], image, weight: likeness, weight_type: "linear", combine_embeds: "average",
      start_at: 0, end_at: 1, embeds_scaling: "V only", ...(mask ? { attn_mask: mask } : {}),
    }, title);
    if (pair) {
      const half = Math.round(width / 2);
      at("40", "SolidMask", { value: 0, width, height });
      at("41", "SolidMask", { value: 1, width: half, height });
      at("42", "MaskComposite", { destination: ["40", 0], source: ["41", 0], x: 0, y: 0, operation: "add" }, "Left half");
      at("43", "MaskComposite", { destination: ["40", 0], source: ["41", 0], x: half, y: 0, operation: "add" }, "Right half");
      apply("30", ["10", 0], faceImage(pair.left, "5"), ["42", 0], "Face · person on the left");
      apply("31", ["30", 0], faceImage(pair.right, "6"), ["43", 0], "Face · person on the right");
      model = ["31", 0];
    } else {
      apply("30", ["10", 0], faceImage(faces, "5"), null, "Face from hearted pictures");
      model = ["30", 0];
    }
  }
  at("2", "CLIPTextEncode", { text: positive, clip: ["1", 1] }, "Prompt");
  at("3", "CLIPTextEncode", { text: negative, clip: ["1", 1] }, "Negative prompt");
  at("4", "EmptyLatentImage", { width, height, batch_size: 1 });
  const sample = (id, latent, steps, denoise, s) => at(id, "KSampler", {
    model, seed: s, steps, cfg: speed.cfg, sampler_name: speed.sampler, scheduler: speed.scheduler,
    positive: ["2", 0], negative: ["3", 0], latent_image: latent, denoise,
  });
  let latent = [sample("5", ["4", 0], speed.steps, 1, seed), 0];
  if (detail) {
    at("6", "LatentUpscaleBy", { samples: latent, upscale_method: "bislerp", scale_by: 1.4 }, "Detail pass · upscale");
    latent = [sample("7", ["6", 0], speed.detailSteps, 0.4, seed + 1), 0];
  }
  at("8", "VAEDecode", { samples: latent, vae: ["1", 2] });
  at("9", output, output === "SaveImage" ? { images: ["8", 0], filename_prefix: "likeness" } : { images: ["8", 0] });
  return g;
}
const kleinName = /klein|flux[-_.]?2/i;
const kleinEncoder = /qwen[-_]?3[-_]?8b/i;
const kleinVae = /flux2[-_]?vae|full[-_]encoder[-_]small[-_]decoder|flux[-_]?2.*vae/i;
function kleinSpeed(model, editing, people, config) {
  const base = /base/i.test(model) && !/turbo|distill/i.test(model);
  if (base) return { kind: "Klein base", steps: 24, cfg: 3.5 };
  if (config.comfy?.klein === "detailed" || people > 1) return { kind: people > 1 ? "Klein two people" : "Klein detailed", steps: 8, cfg: 1.5 };
  return { kind: "Klein fast", steps: 4, cfg: editing ? 2 : 1.3 };
}
function kleinGraph({ unet, encoder, vae, positive, negative = "", width, height, seed, steps, cfg, refs = [], output = "PreviewImage" }) {
  const g = {}, at = (id, class_type, inputs, title) => { g[id] = { class_type, inputs, ...(title ? { _meta: { title } } : {}) }; return id; };
  at("1", "UNETLoader", { unet_name: unet, weight_dtype: "default" }, "FLUX.2 Klein 9B");
  let model = ["1", 0];
  if (/[-_.]kv[-_.]/i.test(unet)) model = [at("15", "FluxKVCache", { model }), 0];
  at("2", "CLIPLoader", { clip_name: encoder, type: "flux2", device: "default" }, "Text encoder (Qwen3 8B)");
  at("3", "VAELoader", { vae_name: vae }, "FLUX.2 VAE");
  at("4", "CLIPTextEncode", { text: positive, clip: ["2", 0] }, "Prompt");
  // Above CFG 1 the negative prompt counts, so encode it; at CFG 1 it would be ignored, so use the template's zero-out.
  if (cfg > 1 && negative) at("5", "CLIPTextEncode", { text: negative, clip: ["2", 0] }, "Negative prompt");
  else at("5", "ConditioningZeroOut", { conditioning: ["4", 0] });
  let pos = ["4", 0], neg = ["5", 0];
  refs.forEach((name, i) => {
    const n = 20 + i * 10;
    at(String(n), "LoadImage", { image: name }, "Reference image " + (i + 1));
    at(String(n + 1), "ImageScaleToTotalPixels", { image: [String(n), 0], upscale_method: "lanczos", megapixels: 1, resolution_steps: 1 });
    at(String(n + 2), "VAEEncode", { pixels: [String(n + 1), 0], vae: ["3", 0] });
    pos = [at(String(n + 3), "ReferenceLatent", { conditioning: pos, latent: [String(n + 2), 0] }), 0];
    neg = [at(String(n + 4), "ReferenceLatent", { conditioning: neg, latent: [String(n + 2), 0] }), 0];
  });
  at("6", "EmptyFlux2LatentImage", { width, height, batch_size: 1 });
  at("7", "Flux2Scheduler", { steps, width, height });
  at("8", "KSamplerSelect", { sampler_name: "euler" });
  at("9", "RandomNoise", { noise_seed: seed });
  at("10", "CFGGuider", { model, positive: pos, negative: neg, cfg });
  at("11", "SamplerCustomAdvanced", { noise: ["9", 0], guider: ["10", 0], sampler: ["8", 0], sigmas: ["7", 0], latent_image: ["6", 0] });
  at("12", "VAEDecode", { samples: ["11", 0], vae: ["3", 0] });
  at("13", output, output === "SaveImage" ? { images: ["12", 0], filename_prefix: "likeness" } : { images: ["12", 0] });
  return g;
}

// Only the operator's origin is allowed. No browser credentials, custom
// workflow nodes or redirects. Each request queues exactly one graph.
export async function renderComfy(request,config,cast,fetcher=fetch,wait=delay) {
  const {model,width,height,prompt,references}=request;
  const deadline=Date.now()+600000;
  const active=async()=>{
    if(config.allowed&&!await config.allowed())throw Error("ComfyUI submission cancelled");
  };
  async function call(path,opts={},file=false){
    const remaining=deadline-Date.now();
    if(remaining<=0)throw Error("ComfyUI task timed out");
    const r=await fetcher(config.comfyOrigin+path,{...opts,redirect:"error",signal:AbortSignal.timeout(Math.min(remaining,45000))});
    if(!r.ok)throw new HttpError(r.status,"ComfyUI");
    const data=await boundedBody(r,(file?30:4)*1024*1024);
    if(file)return checkedImage(new Blob([data],{type:"image/png"}));
    return JSON.parse(data.toString());
  }
  async function options(node,field) {
    const info=await call("/object_info/"+node);
    return comboValues(info?.[node]?.input?.required?.[field]).filter(v=>typeof v==="string"&&!/(^|[\\/])\.\.([\\/]|$)/.test(v));
  }
  const klein=kleinName.test(model),pair=cast.length===2;
  const args={positive:prompt,negative:config.negative,width,height,seed:randomInt(2**32)};
  if(klein){
    const [unets,encoders,vaes]=await Promise.all([options("UNETLoader","unet_name"),options("CLIPLoader","clip_name"),options("VAELoader","vae_name")]);
    const encoder=encoders.find(n=>kleinEncoder.test(n)&&/fp8/i.test(n))||encoders.find(n=>kleinEncoder.test(n));
    const vae=vaes.find(n=>/flux2[-_]?vae/i.test(n))||vaes.find(n=>kleinVae.test(n));
    if(!unets.includes(model)||!encoder||!vae)throw Error("Check ComfyUI Klein model, encoder and VAE");
    Object.assign(args,{encoder,vae,unet:model},kleinSpeed(model,references.length>0,cast.length,config));
  }else{
    if(!(await options("CheckpointLoaderSimple","ckpt_name")).includes(model))throw Error("Missing ComfyUI checkpoint");
    if(references.length){
      for(const node of ["IPAdapterUnifiedLoader","IPAdapterAdvanced"]){
        const info=await call("/object_info/"+node);
        if(!info?.[node])throw Object.assign(Error("Install IPAdapter Plus Face or choose Klein"),{missingAdapter:true});
      }
    }
    Object.assign(args,{ckpt:model,speed:comfySpeed(model,config),likeness:comfyLikeness(config),detail:config.comfy?.detail==="on"});
    if(pair)args.positive="Person 1 on the left, person 2 on the right. "+prompt;
  }
  const names=[];
  for(const uri of references){
    const m=/^data:(image\/(?:png|jpeg|webp));base64,([a-z0-9+/]+={0,2})$/i.exec(uri);
    if(!m||m[2].length>14*1024*1024)throw Error("Invalid ComfyUI reference");
    const file=await checkedImage(new Blob([Buffer.from(m[2],"base64")],{type:m[1]}));
    const name="chroma-"+referenceId(uri)+"."+file.type.split("/")[1];
    const form=new FormData();
    form.append("image",file,name);form.append("overwrite","true");form.append("type","input");
    await active();
    const result=await call("/upload/image",{method:"POST",body:form});
    if(result.name!==name||result.subfolder||result.type&&result.type!=="input")throw Error("Unexpected ComfyUI reference");
    names.push(name);
  }
  const graph=klein?kleinGraph({...args,refs:names}):comfyGraph({...args,faces:names,
    pair:pair&&names.length===2?{left:[names[0]],right:[names[1]]}:null});
  if(!klein&&pair&&names.length===1){
    // One heart in a pair: use the original single-face graph, with only
    // the corresponding half of the pair mask. Never mirror it to both.
    const half=Math.round(width/2);
    graph["40"]={class_type:"SolidMask",inputs:{value:0,width,height}};
    graph["41"]={class_type:"SolidMask",inputs:{value:1,width:half,height}};
    graph["42"]={class_type:"MaskComposite",inputs:{destination:["40",0],source:["41",0],
      x:cast[0].refs.length?0:half,y:0,operation:"add"}};
    graph["30"].inputs.attn_mask=["42",0];
  }
  await active();
  const queued=await call("/prompt",{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({prompt:graph,client_id:randomUUID()})});
  const id=queued?.prompt_id;
  if(typeof id!=="string"||!/^[a-z0-9_-]{1,128}$/i.test(id))throw Error("ComfyUI submission unconfirmed");
  for(;;){
    await wait(1200);
    const history=await call("/history/"+id);
    if(!Object.hasOwn(history,id))continue;
    const job=history[id];
    if(job?.status?.status_str==="error")throw Error("ComfyUI workflow failed");
    const image=job?.outputs?.[klein?"13":"9"]?.images?.[0];
    if(!image&&!job?.status?.completed)continue;
    if(!image||image.type!=="temp"||image.subfolder||typeof image.filename!=="string"||
       !/^[\w. -]{1,240}\.(?:png|jpe?g|webp)$/i.test(image.filename))throw Error("Unexpected ComfyUI preview");
    return {model,blob:await call("/view?"+new URLSearchParams({type:"temp",filename:image.filename}),{},true)};
  }
}
