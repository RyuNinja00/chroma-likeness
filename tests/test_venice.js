// Venice pictures and writing without a browser: request bodies, sizes, references, refusals, model lists,
// the default-provider fallback and the chat body.
// Run: node tests/test_venice.js "extension/Chroma Likeness/extension.js"
const fs = require("fs");
const s = fs.readFileSync(process.argv[2], "utf8");
const grab = (n) => { const i = s.indexOf(n); if (i < 0) throw Error("missing " + n); const j = s.indexOf("\n}\n", i); return s.slice(i, j + 3); };
const line = (n) => { const i = s.indexOf(n); if (i < 0) throw Error("missing " + n); return s.slice(i, s.indexOf("\n", i) + 1); };
const span = (a, b) => s.slice(s.indexOf(a), s.indexOf(b));
let fails = 0;
const check = (name, ok, extra = "") => { console.log((ok ? "✓ " : "✗ FAIL ") + name + (extra ? " | " + extra : "")); if (!ok) fails++; };

// Fake network: records each Venice request and answers from REPLY.
globalThis.SENT = [];
globalThis.REPLY = () => ({ ok: true, headers: new Map(), json: async () => ({ images: ["iVBORw0KGgo="] }), blob: async () => new Blob(["png"], { type: "image/png" }) });
const env = `
let config = { veniceKey: "vk" }; globalThis.CONFIG = () => config; globalThis.SETCONFIG = (c) => { config = c; };
const anatomyHint = " Correct anatomy."; const defaultNegative = "bad hands";
function logStep(){} function num(x){const n=Number(x);return Number.isFinite(n)?n:undefined}
function listOf(d){return Array.isArray(d)?d:Array.isArray(d?.data)?d.data:[]}
function relayAddress(){return ""} function viaRelay(u){return u} function sleep(){return Promise.resolve()}
function dataUriBlob(u){return new Blob(["x"],{type:"image/png"})}
async function portableImage(b){return { mime: "image/png", bytes: "QUJD" }}
async function request(url, opts){ globalThis.SENT.push({ url, opts, body: opts.body ? JSON.parse(opts.body) : null }); const r = globalThis.REPLY(url, opts); if (r.status && r.status >= 400) throw Error("HTTP " + r.status + ": " + r.text); return r; }
const imageRoles = new Set(["gen", "edit"]);
function textProvider(){return config.textProvider || "nanogpt"}
const imageProviderNames = { venice: "Venice", spicyapi: "SpicyAPI" };
let imageProviderOverride = null;
async function browserSpendGate(){return true}
`;
eval(env + span("// Shorten at a whole word", "// NanoGPT")
  + span("// Venice (venice.ai): the default picture provider", "// Writing and vision run on")
  + grab("function seedreamVersion")
  + span("const veniceBlocked", "async function ouImage(")
  + span("// Venice is the default. Until a Venice key is saved", "function runwareKey()")
  + line("const nanoApi") + line("const spicyChatUrl") + line("const textProviderNames") + grab("async function sendChat")
  + line("const veniceHandOff") + grab("function veniceOffers") + grab("function handOffEditor") + line("const qwenSpicyEdit") + "function offered(){return true}" + grab("function uncensoredModel") + grab("function refCapacity") + grab("function fallbackModel")
  + "globalThis.VI = veniceImage; globalThis.VMI = veniceModelInfo; globalThis.VR = veniceRatio; globalThis.IP = imageProvider; globalThis.HO = handOffEditor; globalThis.FB = fallbackModel; globalThis.VC = veniceCatalog; globalThis.LVC = loadVeniceCatalog; globalThis.LVT = loadVeniceTextCatalog; globalThis.VTC = veniceTextCatalog; globalThis.SC = sendChat;");

(async () => {
  const pic = new Blob(["heart"], { type: "image/png" });
  // New picture: generate endpoint, safe mode off, width/height for Z-Image, aspect ratio + 1.5K for Seedream 5.5.
  await VI("A woman on a sofa.", "z-image-turbo", "3:4", 896, 1152, [], "vk");
  let req = SENT.at(-1);
  check("generate: endpoint, safe mode off, no watermark", /\/image\/generate$/.test(req.url) && req.body.safe_mode === false && req.body.hide_watermark === true && req.body.model === "z-image-turbo", JSON.stringify(req.body));
  check("Z-Image: width and height", req.body.width === 896 && req.body.height === 1152 && !req.body.aspect_ratio);
  check("Bearer key", req.opts.headers.Authorization === "Bearer vk");
  // Qwen editors take 1500 characters; a prompt that already fills the room is not cut off to fit the hands line.
  SENT.length = 0;
  const full = "Edit image 1. " + "She leans on the balcony rail at dusk in a white linen dress. ".repeat(40);
  await VI(full.slice(0, 1495), "qwen-edit-uncensored", "3:4", 896, 1152, [new Blob(["a"])], "vk");
  const qp = SENT.at(-1).body.prompt;
  check("Qwen Edit Uncensored prompt kept to 1500, end intact", qp.length <= 1500 && qp === full.slice(0, 1495), qp.length + " chars");
  await VI("A woman on a sofa.", "seedream-v5-5", "3:4", 896, 1152, [], "vk");
  req = SENT.at(-1);
  check("Seedream 5.5 generate: aspect ratio and 1.5K", req.body.aspect_ratio === "3:4" && req.body.resolution === "1.5K" && !req.body.width, JSON.stringify(req.body));
  await VI("A woman on a sofa.", "lustify-v8", "3:4", 896, 1152, [], "vk");
  check("Lustify: negative prompt sent", SENT.at(-1).body.negative_prompt === "bad hands");
  // Edit: multi-edit, heart first, capped at the model's picture count, PNG back as a file.
  const out = await VI("Using Image 1, create a new photo.", "seedream-v5-5-edit", "9:16", 768, 1344, [pic, pic, pic, pic], "vk");
  req = SENT.at(-1);
  check("edit: multi-edit with modelId, safe mode off", /\/image\/multi-edit$/.test(req.url) && req.body.modelId === "seedream-v5-5-edit" && req.body.safe_mode === false && !req.body.model, JSON.stringify(Object.keys(req.body)));
  check("edit: pictures as data URLs, capped at 3", req.body.images.length === 3 && /^data:image\/png;base64,/.test(req.body.images[0]));
  check("edit: aspect ratio and 1.5K", req.body.aspect_ratio === "9:16" && req.body.resolution === "1.5K");
  check("edit: picture returned", out.blob instanceof Blob);
  // Refusals: content-violation header, blurred picture and a 422 read as refusals (for the fallback model).
  REPLY = () => ({ ok: true, headers: new Map([["x-venice-is-content-violation", "true"]]), json: async () => ({}), blob: async () => new Blob([]) });
  let err = ""; try { await VI("x", "seedream-v5-5-edit", "1:1", 1024, 1024, [pic], "vk"); } catch (e) { err = e.message; }
  check("content violation → refusal message", /content policy/i.test(err), err);
  REPLY = () => ({ ok: true, headers: new Map([["x-venice-is-blurred", "true"]]), json: async () => ({ images: ["x"] }), blob: async () => new Blob([]) });
  err = ""; try { await VI("x", "z-image-turbo", "1:1", 1024, 1024, [], "vk"); } catch (e) { err = e.message; }
  check("blurred → refusal message", /content filter/i.test(err), err);
  // Size mix-up: a 400 about width/height switches to an aspect ratio once.
  let n = 0;
  REPLY = (url, opts) => (n++ === 0 ? { status: 400, text: "width and height are not supported, use aspect_ratio" } : { ok: true, headers: new Map(), json: async () => ({ images: ["iVBORw0KGgo="] }) });
  await VI("x", "z-image-turbo", "3:4", 896, 1152, [], "vk");
  check("400 about size → resent with aspect ratio", SENT.at(-1).body.aspect_ratio === "3:4" && !SENT.at(-1).body.width);
  // Model list: limits come from model_spec.
  const info = VMI({ id: "new-edit", model_spec: { name: "New Edit", constraints: { promptCharacterLimit: 2000, aspectRatios: ["1:1", "3:4"], combineImages: false } } }, "inpaint");
  check("model list: prompt limit, one picture when combineImages is false", info.edit && info.maxPrompt === 2000 && info.maxInputs === 1 && info.ratioList.join() === "1:1,3:4", JSON.stringify(info));
  const info2 = VMI({ id: "big-edit", model_spec: { capabilities: { maxInputImages: 6 } } }, "inpaint");
  check("model list: maxInputImages read", info2.maxInputs === 6);
  check("ratio picks the closest offered", VR("9:16", 0, 0, ["1:1", "2:3", "3:4"]) === "2:3");
  REPLY = (url) => ({ ok: true, headers: new Map(), json: async () => ({ data: /type=image/.test(url) ? [{ id: "z-image-turbo", model_spec: { name: "Z-Image Turbo" } }] : /type=inpaint/.test(url) ? [{ id: "qwen-edit-uncensored", model_spec: { name: "Qwen Edit Uncensored", constraints: { combineImages: true } } }] : [{ id: "venice-uncensored", model_spec: { name: "Venice Uncensored", capabilities: { supportsVision: false } } }, { id: "mistral-31-24b", model_spec: { name: "Mistral", capabilities: { supportsVision: true } } }] }) });
  await LVC(true);
  check("live list replaces the known one", VC.lists.gen.map(([id]) => id).join() === "z-image-turbo" && VC.lists.edit.map(([id]) => id).join() === "qwen-edit-uncensored", JSON.stringify(VC.lists));
  await LVT(true);
  check("writing models with vision flags", VTC.lists.writer.length === 2 && VTC.lists.vision.map(([id]) => id).join() === "mistral-31-24b");
  // Hand-off and fallback on Venice: Seedream 5.5 gone from the live list → Qwen Edit Uncensored.
  check("hand-off on Venice uses what is listed", HO("x") === "qwen-edit-uncensored" && FB("x", true) === "qwen-edit-uncensored" && FB("lustify-v8", false) === "z-image-turbo", HO("x") + " " + FB("lustify-v8", false));
  const capacity = VC.meta.get("qwen-edit-uncensored").maxInputs;
  check("fallback respects the editor's reference limit", FB("x", true, capacity) === "qwen-edit-uncensored" && FB("x", true, capacity + 1) === "");
  // Writing on Venice: its own chat URL, Venice's system prompt off.
  REPLY = () => ({ ok: true, headers: new Map(), json: async () => ({ choices: [{ message: { content: "{}" } }] }) });
  await SC({ model: "venice-uncensored", messages: [{ role: "user", content: "hi" }] }, "vk", "venice");
  req = SENT.at(-1);
  check("Venice chat: URL and system prompt off", req.url === "https://api.venice.ai/api/v1/chat/completions" && req.body.venice_parameters?.include_venice_system_prompt === false && req.body.stream === false, req.url);
  await SC({ model: "x", messages: [{ role: "user", content: "hi" }] }, "nk", "nanogpt");
  check("NanoGPT chat unchanged", /nano-gpt\.com/.test(SENT.at(-1).url) && !SENT.at(-1).body.venice_parameters);
  // Default provider: Venice, but SpicyAPI keeps working until a Venice key is saved.
  SETCONFIG({ imageProvider: "venice", spicyKey: "sk" });
  check("no Venice key yet → SpicyAPI", IP() === "spicyapi");
  SETCONFIG({ imageProvider: "venice", spicyKey: "sk", veniceKey: "vk" });
  check("Venice key saved → Venice", IP() === "venice");
  SETCONFIG({ spicyKey: "sk", veniceKey: "vk" });
  check("nothing chosen → Venice", IP() === "venice");
  SETCONFIG({ imageProvider: "runware", veniceKey: "vk" });
  check("a provider you chose is kept", IP() === "runware");
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("ERR " + e.stack); process.exit(1); });
