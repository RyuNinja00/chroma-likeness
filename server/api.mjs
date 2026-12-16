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
  async request(path, method = "GET", body) {
    if (!path.startsWith("/api/") || path.startsWith("//")) throw new Error("Invalid API path");
    const headers = { "x-marinara-csrf": "1", accept: "application/json" };
    if (this.config.secret) headers["X-Admin-Secret"] = this.config.secret;
    if (this.config.user) headers.authorization = "Basic " + Buffer.from(this.config.user + ":" + this.config.pass).toString("base64");
    if (body !== undefined && !(body instanceof FormData)) {
      headers["content-type"] = "application/json"; body = JSON.stringify(body);
    }
    const r = await this.fetcher(this.config.origin + path, { method, headers, body, redirect: "error", signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new HttpError(r.status, "Marinara");
    return r.json();
  }
  async extension() {
    const rows = await this.request("/api/personal-extensions/runtime/client");
    const matches = rows.filter(x => x.name === "Chroma Likeness" && x.executionMode === "full-page");
    if (matches.length !== 1 || !matches[0].id) throw new Error("Exactly one approved Chroma Likeness extension is required");
    return matches[0];
  }
  async storage(ext) {
    const r = await this.request("/api/personal-extensions/" + enc(ext.id) + "/storage");
    if (!r.value || typeof r.value !== "object") throw new Error("Invalid extension storage");
    return r.value;
  }
  async patch(ext, patch) {
    return this.request("/api/personal-extensions/" + enc(ext.id) + "/storage", "PATCH", patch);
  }
  chats() { return this.request("/api/chats"); }
  chat(id) { return this.request("/api/chats/" + enc(id)); }
  async turns(id, limit=32) {
    const rows = await this.request("/api/chats/" + enc(id) + "/messages?limit=" + limit);
    return rows.filter(x => ["assistant","character","model","narrator","user"].includes(x.role))
      .sort((a,b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
  }
  character(id) { return this.request("/api/characters/" + enc(id)); }
  async upload(id, image, model, prompt) {
    const f = new FormData();
    f.append("provider","chroma-likeness");
    f.append("model",model); f.append("prompt",prompt);
    f.append("file",image,"likeness.png");
    const row = await this.request("/api/gallery/" + enc(id) + "/upload","POST",f);
    if (!row?.id || typeof row.url !== "string") throw new Error("Gallery upload unconfirmed");
    const url = new URL(row.url,this.config.origin);
    if (url.origin !== this.config.origin || !/^\/api\/gallery\/file\/[^/]+\/[^/]+$/.test(url.pathname))
      throw new Error("Unexpected gallery URL");
    return { id: row.id, url: url.pathname };
  }
  async deliver(chat, reply, person, row, prompt, jobId) {
    const attachment = {type:"image",url:row.url,galleryId:row.id,name:"Character picture",prompt};
    const extra = {chromaLikeness:true,likenessCast:[person],chromaServerJob:jobId};
    const path = "/api/chats/" + enc(chat.id) + "/messages";
    const turns = await this.turns(chat.id,60);
    if (turns.some(m => parse(m.extra).chromaServerJob === jobId)) return;
    if (chat.mode !== "conversation" && reply) {
      const target = turns.find(m => m.id === reply.id);
      if (!target) throw new Error("Target reply missing; picture retained in gallery");
      const old = parse(target.extra);
      if (old.attachments?.some(a=>a.type==="image")) throw new Error("Reply already has an image; picture retained in gallery");
      await this.request(path + "/" + enc(target.id) + "/extra","PATCH",{...extra,attachments:[...(old.attachments || []),attachment]});
    } else {
      await this.request(path,"POST",{role:"assistant",characterId:person,content:"",extra:{...extra,attachments:[attachment]}});
    }
    const confirmed = (await this.turns(chat.id,60)).some(m => parse(m.extra).chromaServerJob === jobId && parse(m.extra).attachments?.some(a=>a.url===row.url));
    if (!confirmed) throw new Error("Delivery unconfirmed; inspect gallery before retrying");
  }
}
