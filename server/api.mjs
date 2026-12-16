import { settings } from "./probe.mjs";
export const parse = (x, fallback = {}) => {
  if (typeof x !== "string") return x ?? fallback;
  try { return JSON.parse(x); } catch { return fallback; }
};
export const enc = encodeURIComponent;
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
  async mirrorCharacter(id, image) {
    const extension={"image/png":"png","image/jpeg":"jpg","image/webp":"webp"}[image.type];
    if(!extension)throw new Error("Unsupported image MIME");
    const form=new FormData();form.append("file",image,"likeness."+extension);
    return this.request("/api/characters/"+enc(id)+"/gallery/upload","POST",form);
  }
  async deliveryConfirmed(chatId,jobId,url){
    return Boolean(await this.findMessage(chatId,m=>parse(m.extra)?.chromaServerJob===jobId&&parse(m.extra)?.attachments?.some(a=>a.url===url)));
  }
  async deliver(chat, reply, person, row, prompt, jobId, pictured=[person], text="") {
    const attachment = {type:"image",url:row.url,galleryId:row.id,name:"Character picture",prompt};
    const extra = {chromaLikeness:true,likenessCast:pictured,chromaServerJob:jobId};
    const path = "/api/chats/" + enc(chat.id) + "/messages";
    const turns = await this.turns(chat.id,60);
    if (turns.some(m => parse(m.extra)?.chromaServerJob === jobId && parse(m.extra)?.attachments?.some(a=>a.url===row.url))) return;
    if (turns.some(m => parse(m.extra)?.chromaServerJob === jobId)) throw new Error("Conflicting delivery marker");
    if(await this.deliveryConfirmed(chat.id,jobId,row.url))return;
    if (chat.mode !== "conversation" && reply) {
      const target = turns.find(m => m.id === reply.id) || await this.findMessage(chat.id,m=>m.id===reply.id);
      if (!target) throw new Error("Target reply missing; picture retained in gallery");
      if(target.content!==reply.content||target.createdAt!==reply.createdAt||target.role!==reply.role||target.characterId!==reply.characterId)throw new Error("Target reply changed; picture retained in gallery");
      const old = parse(target.extra) || {};
      if (old.hiddenFromAI===true||old.hiddenFromAICharacterIds?.length)throw new Error("Target reply became hidden; picture retained in gallery");
      if (old.attachments?.some(a=>a.type==="image")||["drawing","done"].includes(old.handyPicture?.state)) throw new Error("Reply already has an image or pending native image; picture retained in gallery");
      await this.request(path + "/" + enc(target.id) + "/extra","PATCH",{...extra,attachments:[...(old.attachments || []),attachment]});
    } else {
      await this.request(path,"POST",{role:"assistant",characterId:person,content:chat.mode==="conversation"&&typeof text==="string"?text.replace(/[\u0000-\u001f]/g," ").trim().slice(0,300):"",extra:{...extra,attachments:[attachment]}});
    }
    const confirmed = await this.deliveryConfirmed(chat.id,jobId,row.url);
    if (!confirmed) throw new Error("Delivery unconfirmed; inspect gallery before retrying");
  }
}
