// Loaded inside Marinara only. Use the Engine's live queue singleton, never a copy.
import {setTimeout as sleep} from "node:timers/promises";
import {announce,serveOne,expireMedia,MEDIA_DIR} from "./media-exchange.mjs";
import {renderImage} from "./providers.mjs";

export function validateWorkflow(raw,count,defaults){
  if(!raw){
    if(count)throw Error("Reference workflow required");
    return;
  }
  const graph=JSON.parse(raw);
  if(!graph||Array.isArray(graph)||typeof graph!=="object"||!Object.keys(graph).length||
     Object.values(graph).some(node=>typeof node?.class_type!=="string"||!node.class_type||
       !node.inputs||typeof node.inputs!=="object"||Array.isArray(node.inputs)))
    throw Error("Use a ComfyUI API-format graph");
  const inputs=JSON.stringify(Object.values(graph).map(node=>node.inputs));
  if(!inputs.includes("%prompt%"))throw Error("Missing prompt placeholder");
  const slots=new Set();
  for(const [token] of inputs.matchAll(/%reference_image[^%"]*%/g)){
    const match=/^%reference_image(?:_name)?(?:_0([1-4]))?%$/.exec(token);
    if(!match)throw Error("Invalid reference placeholder");
    slots.add(Number(match[1]||1));
  }
  for(let i=1;i<=count;i++)if(!slots.has(i))throw Error("Workflow drops a supplied reference");
  if([...slots].some(i=>i>count)&&!defaults?.comfyui?.uploadPlaceholderOnMissingReference)
    throw Error("Missing reference for required workflow slot");
}

export function mediaRenderer(engine,env,fetcher=fetch){
  const {queue,storage,resolveImageBackend,resolveConnectionImageDefaults,generateImage,
    normalizeLoopbackUrl,imageAdmissionKey,withConnectionAdmission}=engine;
  return async(request,signal)=>{
    signal.throwIfAborted();
    if(!queue.mediaProviderLanesEnabled())throw Error("Enable Marinara media queue");
    const {provider,prompt,width,height,references,model}=request;
    if(!["venice","runware","comfyui"].includes(provider)||typeof prompt!=="string"||!prompt.trim()||prompt.length>4000||
       ![width,height].every(n=>Number.isInteger(n)&&n>=512&&n<=1152)||
       !Array.isArray(references)||references.length>4||references.some(r=>typeof r!=="string"||
        r.length>6*1024*1024||!/^data:image\/(png|webp|jpeg);base64,[a-zA-Z0-9+/]+={0,2}$/.test(r)))
      throw Error("Invalid media job");
    let key=env.CHROMA_RUNWARE_KEY,endpoint="https://api.runware.ai/v1";
    const mode={kind:"background"};
    if(provider!=="runware"){
      const id=provider==="venice"?env.CHROMA_VENICE_CONNECTION:
        (references.length&&env.CHROMA_COMFY_REFERENCE_CONNECTION)||env.CHROMA_COMFY_CONNECTION;
      const conn=id&&await storage.getWithKey(id);
      if(!conn||conn.provider!=="image_generation"||!conn.baseUrl)throw Error("Missing or disabled image connection");
      const source=conn.imageGenerationSource||conn.model, hint=conn.imageService||source;
      const base=conn.baseUrl.replace(/\/+$/,"");
      if(resolveImageBackend(source,base,hint,conn.model)!==provider)throw Error("Image connection mismatch");
      if(provider==="comfyui"){
        const defaults=resolveConnectionImageDefaults(conn);
        validateWorkflow(conn.comfyuiWorkflow,references.length,defaults);
        // generateImage already takes lane -> GPU turn -> permit -> admission.
        const result=await generateImage(source,base,conn.apiKey||"",hint,{
          prompt,width,height,model:conn.model||undefined,referenceImages:references,
          comfyWorkflow:conn.comfyuiWorkflow||undefined,imageDefaults:defaults,signal,admissionMode:mode
        });
        if(!result?.base64||result.base64.length>40*1024*1024)throw Error("Invalid ComfyUI output");
        return {blob:new Blob([Buffer.from(result.base64,"base64")],{type:result.mimeType}),model:conn.model||"ComfyUI"};
      }
      if(new URL(base).origin!=="https://api.venice.ai")throw Error("Use a direct Venice connection");
      key=conn.apiKey;
      endpoint=imageAdmissionKey(normalizeLoopbackUrl(base),provider);
    }
    // Keep Chroma's multi-edit and Runware adapters, with Engine admission.
    if(!key||typeof model!=="string"||!model.trim()||model.length>256)throw Error("Missing key or model");
    return queue.runInMediaProviderLane({
      laneKey:queue.mediaProviderLaneKey(endpoint,key),gapMs:queue.mediaProviderLaneGapMs(provider),signal,
      task:()=>queue.runMediaGenerationRequest({
        connectionKey:"image:"+endpoint,queue:false,priority:"background",signal,
        task:()=>withConnectionAdmission(endpoint,mode,()=>{
          signal.throwIfAborted();
          return renderImage(request,key,(url,init)=>fetcher(url,{...init,signal:AbortSignal.any([signal,init.signal])}));
        })
      })
    });
  };
}

export function installMedia(app,engine,env=process.env,dir=MEDIA_DIR){
  const stop=new AbortController(),render=mediaRenderer(engine,env);
  const providers=["comfyui","venice","runware"].filter((_,i)=>
    [env.CHROMA_COMFY_CONNECTION,env.CHROMA_VENICE_CONNECTION,env.CHROMA_RUNWARE_KEY][i]);
  let lastSweep=0,refresh;
  const advertise=()=>announce(dir,engine.queue.mediaProviderLanesEnabled()?providers:[]);
  async function run(){
    while(!stop.signal.aborted){
      try{
        if(Date.now()-lastSweep>3600000){await expireMedia(dir);lastSweep=Date.now();}
        await serveOne(dir,render,stop.signal);
      }catch{app.log.warn("Chroma media exchange unavailable");}
      await sleep(750,undefined,{signal:stop.signal}).catch(()=>{});
    }
  }
  app.addHook("onReady",async()=>{
    refresh=setInterval(()=>advertise().catch(()=>{}),4000);
    void advertise().catch(()=>{});
    void run();
  });
  app.addHook("onClose",async()=>{clearInterval(refresh);stop.abort();});
}
