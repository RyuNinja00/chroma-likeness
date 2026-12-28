import { settings } from "./probe.mjs";
export const parse = (x, fallback = {}) => {
  if (typeof x !== "string") return x ?? fallback;
  try { return JSON.parse(x); } catch { return fallback; }
};
export const enc = encodeURIComponent;
// Handy Adaptive also accepts the legacy <pics="…"> syntax.
export const hasHandyTag = message => /<(?:handy\b|pics\s*=)/i.test(message.content);
// Keep the job marker with each attachment as well as the legacy message marker.
function delivered(message,id,url) {
  const e=parse(message.extra)||{};
  return e.attachments?.some(a=>a.url===url&&(a.chromaServerJob||e.chromaServerJob)===id);
}
export function variantSource(extra,target,chatId){
  const a=extra.attachments?.[target?.index];
  if(!Number.isSafeInteger(target?.index)||target.index<0||!extra.chromaLikeness||extra.likenessLocked||
     a?.type!=="image"||(!a.chromaServerJob&&a.name!=="Character picture")||!a.galleryId||a.galleryId!==target.galleryId||a.url!==target.url||
     typeof a.url!=="string"||!a.url.startsWith("/api/gallery/file/"+enc(chatId)+"/")||
     !/^[^/?#]+$/.test(a.url.split("/").at(-1))||a.url.split("/").length!==6||
     typeof a.prompt!=="string"||!a.prompt.trim()||a.prompt.length>1800)return null;
  const cast=a.likenessCast||extra.likenessCast;
  if(!Array.isArray(cast)||!cast.length||cast.length>2||new Set(cast).size!==cast.length||
      cast.some(id=>typeof id!=="string"||!id||id.length>512))return null;
  return {scene:a.prompt,characterIds:cast};
}
// Read network responses with a hard byte limit before decoding.
export async function boundedBody(response,maxBytes){
  const declared=Number(response.headers.get("content-length")||0);
  if(declared>maxBytes){await response.body?.cancel().catch(()=>{});throw new Error("Provider response exceeds size limit");}
  if(!response.body)throw new Error("Provider returned an empty response");
  const reader=response.body.getReader(), chunks=[];
  let size=0;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>maxBytes){await reader.cancel().catch(()=>{});throw new Error("Provider response exceeds size limit");}
      chunks.push(Buffer.from(value));
    }
  }finally{reader.releaseLock();}
  return Buffer.concat(chunks,size);
}
export class HttpError extends Error {
  constructor(status, action) { super(action + " HTTP " + status); this.status = status; }
}
export class Marinara {
  constructor(config = settings(), fetcher = fetch) {
    this.config = config; this.fetcher = fetcher;
  }
  async response(path, method = "GET", body) {
    if (!path.startsWith("/api/") || path.startsWith("//")) throw new Error("Invalid API path");
    const headers = { "x-marinara-csrf": "1", accept: "application/json" };
    if (this.config.secret) headers["X-Admin-Secret"] = this.config.secret;
    if (this.config.user) headers.authorization = "Basic " + Buffer.from(this.config.user + ":" + this.config.pass).toString("base64");
    if (body !== undefined && !(body instanceof FormData)) {
      headers["content-type"] = "application/json"; body = JSON.stringify(body);
    }
    const r = await this.fetcher(this.config.origin + path, { method, headers, body, redirect: "error", signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new HttpError(r.status, "Marinara");
    return r;
  }
  async request(path, method = "GET", body) {
    const r=await this.response(path,method,body);
    if(r.status===204)return null;
    return r.json();
  }
  async gallery(id){
    const rows=await this.request("/api/gallery/"+enc(id));
    if(!Array.isArray(rows))throw new Error("Unexpected gallery response");
    return rows;
  }
  async extension() {
    const rows = await this.request("/api/personal-extensions/runtime/client");
    if(!Array.isArray(rows))throw new Error("Unexpected approved extensions response");
    const matches = rows.filter(x => x.name === "Chroma Likeness" && x.executionMode === "full-page");
    if (matches.length !== 1 || !matches[0].id) throw new Error("Exactly one approved Chroma Likeness extension is required");
    return matches[0];
  }
  async storage(ext) {
    const r = await this.request("/api/personal-extensions/" + enc(ext.id) + "/storage");
    if (!r?.value || typeof r.value !== "object" || Array.isArray(r.value)) throw new Error("Invalid extension storage");
    return r.value;
  }
  async patch(ext, patch) {
    return this.request("/api/personal-extensions/" + enc(ext.id) + "/storage", "PATCH", patch);
  }
  async chats() { const rows=await this.request("/api/chats");if(!Array.isArray(rows))throw new Error("Unexpected chat list");return rows; }
  chat(id) { return this.request("/api/chats/" + enc(id)); }
  async generationStatus(id) {
    const value=await this.request("/api/generate/status/"+enc(id));
    if(typeof value?.active!=="boolean" || (value.translating!==undefined&&typeof value.translating!=="boolean"))throw new Error("Unexpected generation status response");
    return {active:value.active,translating:value.translating===true};
  }
  async page(id, limit=64, before=null) {
    const query = new URLSearchParams({limit:String(limit)});
    if(before) query.set("before",before.createdAt+"|"+enc(before.id));
    const rows=await this.request("/api/chats/"+enc(id)+"/messages?"+query);
    if(!Array.isArray(rows))throw new Error("Unexpected messages response");
    if(rows.some(m=>!m||typeof m.id!=="string"||!Number.isFinite(Date.parse(m.createdAt))))throw new Error("Malformed message page");
    return rows.sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||(a.id<b.id?-1:a.id>b.id?1:0));
  }
  async turns(id, limit=32) {
    return (await this.page(id,limit)).filter(x=>["assistant","character","model","narrator","user"].includes(x.role));
  }
  // Bounded pagination; never silently advance the cursor past a truncated page.
  async recentHistory(id,since,{pageSize=64,maxPages=5}={}) {
    let before=null, pages=[], complete=false;
    for(let n=0;n<maxPages;n++){
      const page=await this.page(id,pageSize,before);
      pages=page.concat(pages);
      if(page.length<pageSize || Date.parse(page[0]?.createdAt||"")<since){complete=true;break;}
      if(before?.id===page[0]?.id&&before?.createdAt===page[0]?.createdAt)break;
      before=page[0];
    }
    const unique=[...new Map(pages.map(m=>[m.id,m])).values()];
    return {messages:unique,complete};
  }
  async findMessage(id,predicate,{pageSize=64,maxPages=5}={}){
    let before=null;
    for(let i=0;i<maxPages;i++){
      const page=await this.page(id,pageSize,before);
      const found=page.find(predicate);if(found)return found;
      if(page.length<pageSize)return null;
      before=page[0];
    }
    return null;
  }
  character(id) { return this.request("/api/characters/" + enc(id)); }
  async upload(id, image, model, prompt) {
    const f = new FormData();
    f.append("provider","chroma-likeness");
    f.append("model",model); f.append("prompt",prompt);
    const extension={"image/png":"png","image/jpeg":"jpg","image/webp":"webp"}[image.type];
    if(!extension)throw new Error("Unsupported image MIME");
    f.append("file",image,"likeness."+extension);
    const row = await this.request("/api/gallery/" + enc(id) + "/upload","POST",f);
    if (!row?.id || typeof row.url !== "string") throw new Error("Gallery upload unconfirmed");
    const url = new URL(row.url,this.config.origin);
    if (url.origin !== this.config.origin || !/^\/api\/gallery\/file\/[^/]+\/[^/]+$/.test(url.pathname) || decodeURIComponent(url.pathname.split("/")[4])!==id)
      throw new Error("Unexpected gallery URL");
    return { id: row.id, url: url.pathname };
  }
  async uploadVideo(owner, clip, model, prompt) {
    const ext = {"video/mp4":"mp4","video/webm":"webm"}[clip.type];
    if (!ext || !owner || /^\.{1,2}$/.test(owner)) throw new Error("Invalid video or character");
    const root = "/api/characters/" + enc(owner) + "/gallery/videos/";
    const form = new FormData();
    form.append("provider","chroma-likeness");
    form.append("label","Chroma moving photo");
    form.append("model",model);
    form.append("prompt",prompt);
    form.append("file",clip,"likeness."+ext);
    const saved = await this.request(root+"upload","POST",form);
    if (!saved?.id || typeof saved.url !== "string") throw new Error("Video upload unconfirmed");
    const url = new URL(saved.url,this.config.origin);
    const filename = url.pathname.split("/").at(-1);
    if (url.origin !== this.config.origin || url.pathname !== root+"file/"+filename ||
        !/^[a-zA-Z0-9_-]+\.(mp4|webm)$/i.test(filename) || !filename.toLowerCase().endsWith("."+ext))
      throw new Error("Unexpected character video URL");
    // Verify that Marinara serves the uploaded bytes before attaching a permanent link.
    const response = await this.response(url.pathname);
    const bytes = await boundedBody(response,clip.size);
    if (!bytes.equals(Buffer.from(await clip.arrayBuffer()))) throw new Error("Saved video differs from upload");
    return {id:saved.id,url:url.pathname,filename};
  }
  async mirrorCharacter(id, image) {
    const extension={"image/png":"png","image/jpeg":"jpg","image/webp":"webp"}[image.type];
    if(!extension)throw new Error("Unsupported image MIME");
    const form=new FormData();form.append("file",image,"likeness."+extension);
    return this.request("/api/characters/"+enc(id)+"/gallery/upload","POST",form);
  }
  async deliveryConfirmed(chatId,jobId,url){
    return Boolean(await this.findMessage(chatId,m=>delivered(m,jobId,url)));
  }
  async deliver(chat, reply, person, row, prompt, jobId, pictured=[person], text="", edit=null, clip=false) {
    const attachment = {url:row.url,prompt,chromaServerJob:jobId,likenessCast:pictured,
      ...(clip ? {type:"video",videoId:row.id,filename:row.filename,name:"Character video",durationSeconds:5}
               : {type:"image",galleryId:row.id,name:"Character picture"})};
    const extra = {chromaLikeness:true,likenessCast:pictured,chromaServerJob:jobId};
    const path = "/api/chats/" + enc(chat.id) + "/messages";
    const turns = await this.turns(chat.id,60);
    if (turns.some(m => delivered(m,jobId,row.url))) return;
    if (turns.some(m => parse(m.extra)?.chromaServerJob === jobId || parse(m.extra)?.attachments?.some(a=>a.chromaServerJob===jobId))) throw new Error("Conflicting delivery marker");
    if(await this.deliveryConfirmed(chat.id,jobId,row.url))return;
    let post=true;
    if (reply && (chat.mode !== "conversation" || edit || hasHandyTag(reply))) {
      const target = turns.find(m => m.id === reply.id) || await this.findMessage(chat.id,m=>m.id===reply.id);
      if (!target) throw new Error("Target reply missing; picture retained in gallery");
      if(target.content!==reply.content||target.createdAt!==reply.createdAt||target.role!==reply.role||target.characterId!==reply.characterId)throw new Error("Target reply changed; picture retained in gallery");
      const old = parse(target.extra) || {};
      if (old.hiddenFromAI===true||old.hiddenFromAICharacterIds?.length)throw new Error("Target reply became hidden; picture retained in gallery");
      const before=parse(reply.extra)||{};
      if(old.handyPicture?.state==="drawing"||(!edit&&(old.attachments?.some(a=>a.type==="image")||old.handyPicture?.state==="done")))
        throw new Error("Reply already has an image or pending native image; picture retained in gallery");
      if(edit){
        if(!["append","regenerate","replace","group"].includes(edit.action)||old.likenessLocked||
           JSON.stringify(old.attachments||[])!==JSON.stringify(before.attachments||[])||
           (!["append","group"].includes(edit.action)&&(!variantSource(old,edit.target,chat.id)||
            JSON.stringify(old.likenessCast)!==JSON.stringify(before.likenessCast))))
          throw new Error("Picture changed during generation; new picture retained in gallery");
      }
      // Migrate the legacy single-image marker before overwriting message-level defaults.
      const attachments=(old.attachments||[]).map(a=>a.type==="image"&&a.name==="Character picture"&&old.chromaLikeness&&!a.likenessCast?
        {...a,likenessCast:old.likenessCast,chromaServerJob:old.chromaServerJob}:a);
      if(edit?.action==="replace")attachments[edit.target.index]=attachment;
      else attachments.push(attachment);
      // "group": a later frame of a Conversation set joins the set's first message.
      if(chat.mode!=="conversation"||edit?.action==="replace"||edit?.action==="group"){
        post=false;
        await this.request(path + "/" + enc(target.id) + "/extra","PATCH",{...extra,attachments});
      }
    }
    if(post){
      await this.request(path,"POST",{role:"assistant",characterId:person,content:chat.mode==="conversation"&&typeof text==="string"?text.replace(/[\u0000-\u001f]/g," ").trim().slice(0,300):"",extra:{...extra,attachments:[attachment]}});
    }
    const confirmed = await this.deliveryConfirmed(chat.id,jobId,row.url);
    if (!confirmed) throw new Error("Delivery unconfirmed; inspect gallery before retrying");
  }
}
