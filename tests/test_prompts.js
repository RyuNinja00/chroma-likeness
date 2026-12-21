// Prompt and reference-picture rules without a browser.
// Run: node tests/test_prompts.js "extension/Chroma Likeness/extension.js"
const fs = require("fs");
const s = fs.readFileSync(process.argv[2], "utf8");
const grab = (n) => { const i = s.indexOf(n); const j = s.indexOf("\n}\n", i); return s.slice(i, j + 3); };
const line = (n) => { const i = s.indexOf(n); return s.slice(i, s.indexOf("\n", i) + 1); };
let sent = null, fails = 0;
const check = (name, ok, extra = "") => { console.log((ok ? "✓ " : "✗ FAIL ") + name + (extra ? " | " + extra : "")); if (!ok) fails++; };
// Fake SpicyAPI catalogue: input rules for four kinds of editing model.
const catalog = { meta: new Map(), schemas: new Map() };
catalog.meta.set("seedream", { edit: true, maxInputs: 10, maxPrompt: 1500 });
catalog.schemas.set("seedream", { properties: { prompt: { type: "string", maxLength: 1500 }, image_urls: { type: "array", maxItems: 10 } } });
catalog.meta.set("single", { edit: true });
catalog.schemas.set("single", { properties: { prompt: { type: "string" }, image_url: { type: "string" } } });
catalog.meta.set("listnocap", { edit: true });
catalog.schemas.set("listnocap", { properties: { prompt: { type: "string" }, images: { type: "array" } } });
catalog.meta.set("unknown", { edit: true });
// Qwen Image Edit Spicy: one picture, a prompt and a seed. Z-Image LoRA editing: repaints the source with a strength.
catalog.meta.set("qwenspicy", { edit: true });
catalog.schemas.set("qwenspicy", { properties: { prompt: { type: "string" }, image_url: { type: "string" }, seed: { type: "integer", minimum: 0, maximum: 2147483647 } }, required: ["prompt", "image_url"] });
catalog.meta.set("zrestyle", { edit: true });
catalog.schemas.set("zrestyle", { properties: { prompt: { type: "string" }, image_url: { type: "string" }, resolution: { type: "string", enum: ["1k", "1.5k"], default: "1k" }, strength: { type: "number", minimum: 0, maximum: 1, default: 0.8 }, seed: { type: "integer" }, loras: { type: "array" } } });
catalog.meta.set("three", { edit: true });
catalog.live = new Set(); catalog.lists = { edit: [] };
catalog.schemas.set("three", { properties: { prompt: { type: "string" }, image_urls: { type: "array", maxItems: 3 } } });
const ouCatalog = { meta: new Map() };
const env = `
const adultAnchor="All people shown are adults.";
function modelMeta(m){return catalog.meta.get(m)} function savedModel(){return "seedream"} function imageKey(){return "k"} function wantsTags(){return false}
function withoutSelfieNote(x){return x} function logStep(){} function negativePrompt(){return "extra limbs"}
function vals(x){if(Array.isArray(x))return x;for(const k of ["values","options","enum","allowed"])if(Array.isArray(x?.[k]))return x[k];return []}
function fitRatio(w,a){return !a?.length||a.includes(w)?w:a[0]}
async function modelSchema(){}
const comfyCatalog={ready:true,meta:new Map([["klein-9b",{klein:true,edit:true,gen:true,maxInputs:4}]])};
async function adoptKlein(){} function kleinProblem(){return ""} const pickers={}; const imageRoles=new Set();
async function kleinImage(prompt){globalThis.KLEIN=prompt;sent={prompt,refs:[],model:"klein-9b"};return {blob:new Blob([new Uint8Array([137,80,78,71,0,0,0,0,0,0,0,0])],{type:"image/png"}),cost:0}}
function markerStart(){return 0} function markerUpdate(){} function markerEnd(){} const marinara={setTimeout(){}};
function imageProvider(){return globalThis.PROV||"spicyapi"}
async function setConfig(p){Object.assign(config,p)}
async function browserSpendGate(){}
async function runwareImage(...a){globalThis.RUNWARE_CALLS=(globalThis.RUNWARE_CALLS||0)+1;return spicyImage(...a)}
async function spicyImage(prompt,model,ratio,w,h,refs){(globalThis.CALLS||(globalThis.CALLS=[])).push(model);if(globalThis.REFUSE&&globalThis.REFUSE.has(model))throw Error("SpicyAPI task failed (CONTENT_POLICY): The request was flagged by the content moderation system.");if(globalThis.TOOLONG&&String(prompt).length>globalThis.TOOLONG){const e=Error("HTTP 400: Invalid input");e.body={detail:[{loc:["body","prompt"],msg:"String should have at most "+globalThis.TOOLONG+" characters"}]};throw e}sent={prompt,refs,model};return {blob:new Blob([new Uint8Array([137,80,78,71,0,0,0,0,0,0,0,0])],{type:"image/png"}),cost:0}}
`;
const span = (a, b) => s.slice(s.indexOf(a), s.indexOf(b));
eval(env + span("// BEGIN shared SpicyAPI prompts", "// END shared SpicyAPI prompts") + span("// Shorten at a whole word", "// NanoGPT") + span("const runwareKnown", "// Venice (venice.ai): the default picture provider") + line("const hairWear") + line("const identityWords") + line("const lookBeforeHair") + grab("function editScene") + grab("function promptFamily") + span("const promptFamilyNames", "// Whether the model has") + grab("function takesNegative") + line("const leaveOutLine") + line("const seedreamSkin") + line("const explicitWords") + grab("function explicitScene") + line("const h3Limits") + line("const followOnRefs") + grab("function followOn") + grab("function referenceEditPrompt") + grab("function restylePrompt") + grab("function familyWriterHint") + grab("function refCapacity") + grab("function soloPlan") + span("const restyleStrength", "function restyleField") + grab("function restyleField") + grab("function capacityText") + grab("function buildInput") + line("const anatomyHint") + line("const kleinPromptMax") + line("const kleinAnatomy") + grab("function kleinPositive") + ";globalThis.KP=kleinPositive;globalThis.KA=kleinAnatomy;globalThis.RWC=runwareCatalog;globalThis.B=buildInput;" +
  grab("function offered") + line("const qwenSpicyEdit") + grab("function handOffEditor") + line("const refusalWords") + grab("function isRefusal") + grab("function uncensoredModel") + grab("function fallbackModel") + grab("function filtersExplicit") + line("const adultCues") + span("const ageSwaps", "function adultWording") + grab("function resolvedAge") + grab("function ageHead") + grab("function ageTail") + line("const zimageSolo") + line("const zimagePair") + line("const zimageOpen") + grab("function soloScene") + grab("function ageGuard") + grab("function strengthenAge") + grab("function adultWording") + line("const plainWords") + line("const minorWords") + grab("function mentionsMinor") + grab("function refusesExplicit") + grab("async function noteExplicitRefusal") + "async function setConfig(p){Object.assign(config,p)}" + grab("async function render(") + grab("async function renderPictureOnce(") + grab("async function outfitReference") + "let config={pov:true};globalThis.CONFIG=config;" + grab("function povRule") + grab("function isPov") + grab("function styleSuffix") + line("const defaultModels") + grab("function seedreamVersion") + line("let seedreamNoted") + grab("function newerSeedream") + ";globalThis.SS=styleSuffix;globalThis.PR=povRule;globalThis.NS=newerSeedream;globalThis.RC=rememberChange;globalThis.PW=plainWords;globalThis.FO=followOn;globalThis.R=render;globalThis.HO=handOffEditor;globalThis.IR=isRefusal;globalThis.E=referenceEditPrompt;globalThis.F=promptFamily;globalThis.S=editScene;globalThis.H=familyWriterHint;globalThis.O=outfitReference;globalThis.C=capacityText;globalThis.K=refCapacity;");
const RW = { meta: (m) => eval("runwareCatalog").meta.get(m) };
const pic = (t) => new Blob([t]);
const tag = (b) => b && b.size ? b.text() : "";
(async () => {
  // Hair accessories survive, hair colour and haircut words do not.
  const e = E("She wears a red silk gown, a gold clip in her blonde hair, a wolf cut, green eyes, a ribbon in her hair", "");
  check("hair accessories kept", e.includes("gold clip in her hair") && e.includes("ribbon in her hair") && !/blonde|wolf cut|green eyes/.test(e.slice(e.indexOf("Scene:"), e.indexOf("Keep from"))), e);
  // Regression: a clause that only mentions the hair used to be dropped whole, losing the pose.
  const pose = S("Mia sits on the edge of the bed, running her fingers through her long ash-brown hair, wearing a red silk slip dress with lace trim, warm lamp light from the left");
  check("pose that touches the hair is kept", /running her fingers through her hair/.test(pose) && !/ash-brown|long/.test(pose), pose);
  check("scene keeps its commas, not fragments", /edge of the bed, running/.test(pose) && /slip dress with lace trim, warm lamp/.test(pose), pose);
  check("colour of a hair accessory kept", /a black hair tie/.test(S("She wears a black hair tie and long red hair")) && !/red hair/.test(S("She wears a black hair tie and long red hair")), S("She wears a black hair tie and long red hair"));
  check("no stray full stop after …", !/…\./.test(S("She walks along the beach…")), S("She walks along the beach…"));
  check("colour-only clause dropped", S("A red dress, grey eyes, soft light") === "A red dress, soft light.", S("A red dress, grey eyes, soft light"));
  // Prompt style follows the chosen model.
  catalog.meta.set("bytedance/seedream-5.5/edit", { edit: true, maxInputs: 10, name: "Seedream 5.5 Edit" });
  catalog.meta.set("alibaba/z-image-spicy-pro/text-to-image", { gen: true });
  check("styles by model", F("bytedance/seedream-5.5/edit", true) === "seedream" && F("qwenspicy", true) === "qwen" && F("zrestyle", true) === "restyle" && F("single", true) === "instruct" && F("alibaba/z-image-spicy-pro/text-to-image", false) === "zimage",
    [F("bytedance/seedream-5.5/edit", true), F("qwenspicy", true), F("zrestyle", true), F("single", true), F("alibaba/z-image-spicy-pro/text-to-image", false)].join());
  check("writer told how each model reads", /light source with its direction/.test(H("seedream")) && !/uncovered/.test(H("seedream")) && /name what is different/.test(H("qwen")) && /near eye level/.test(H("seedream", true)) && !/near eye level/.test(H("seedream")) && /repaints/.test(H("restyle")) && H("natural") === "");

  // Model limits, as shown in Settings.
  check("seedream limit", K("seedream").max === 10 && K("seedream").stated, C("seedream"));
  check("single-picture model", K("single").max === 1, C("single"));
  check("list without a stated limit plays safe", K("listnocap").max === 2 && !K("listnocap").stated, C("listnocap"));
  check("rules not loaded plays safe", K("unknown").max === 1 && !K("unknown").stated, C("unknown"));

  // One person: main heart + 2 extra hearts + outfit fit a 10-picture model, in a fixed order.
  const outfit = { blob: pic("outfit"), title: "Red silk gown", notes: ["slit on the left leg"] };
  let r = await R("Alex at the gala", pic("main"), "3:4", undefined, "seedream", "", null, false, "", outfit, [pic("x1"), pic("x2")]);
  const order = await Promise.all(sent.refs.map(tag));
  check("10-picture model sends main, extra, extra, outfit", JSON.stringify(order) === JSON.stringify(["main", "x1", "x2", "outfit"]) && r.refsSent === 4, order.join(","));
  check("prompt names the extra hearts and the outfit image", sent.prompt.includes("Images 1 to 3 all show the same person") && sent.prompt.includes("Image 4 shows the outfit"));
  const p = sent.prompt;
  check("seedream: task first, then image jobs, scene, keep list, leave-out", /^All people shown are adults \(18 or older\)\. Image 1 shows the person to picture\./.test(p) && p.indexOf("Images 1 to 3") < p.indexOf("Using Image 1, create a new photo") && p.indexOf("Image 4 shows") < p.indexOf("Scene: Alex at the gala") && p.indexOf("Scene:") < p.indexOf("Keep the person exactly as in Image 1") && /visible pores/.test(p) && p.indexOf("Do not copy Image 1") < p.indexOf("Leave out:"), p);

  // A 3-picture model: main + 1 extra + outfit (2nd extra skipped).
  await R("Alex at the gala", pic("main"), "3:4", undefined, "three", "", null, false, "", outfit, [pic("x1"), pic("x2")]);
  check("3-picture model sends main, extra, outfit", JSON.stringify(await Promise.all(sent.refs.map(tag))) === JSON.stringify(["main", "x1", "outfit"]) && sent.prompt.includes("Image 3 shows the outfit"));

  // A list model with no stated limit: 2 pictures, main + 1 extra.
  await R("Alex at the gala", pic("main"), "3:4", undefined, "listnocap", "", null, false, "", outfit, [pic("x1"), pic("x2")]);
  check("unstated list limit sends 2", sent.refs.length === 2 && !sent.prompt.includes("shows the outfit"));

  // Qwen Image Edit Spicy: only its own fields, no negative prompt field, a fresh seed, one picture.
  const q = B("qwenspicy", catalog.schemas.get("qwenspicy"), { prompt: "p", refs: ["spicy://a"], ratio: "3:4", width: 896, height: 1152 });
  check("qwen edit spicy gets only prompt, image and seed", Object.keys(q).sort().join() === "image_url,prompt,seed" && typeof q.seed === "number", JSON.stringify(q));
  const q2 = B("qwenspicy", catalog.schemas.get("qwenspicy"), { prompt: "p", refs: ["spicy://a"], ratio: "3:4" });
  check("seed changes between pictures", q.seed !== q2.seed);
  await R("Alex in a hotel bed at night, lying on her side", pic("main"), "3:4", undefined, "qwenspicy", "blonde hair, green eyes", null, false, "", outfit, [pic("x1")]);
  check("qwen scene edit places the same person and preserves identity", sent.refs.length === 1 && /^All people shown are adults \(18 or older\)\. Edit image 1 to place the same person in this scene: Alex in a hotel bed/.test(sent.prompt) && /Keep the face, eyes, hair colour, haircut and body of the person in image 1 unchanged\.\s+Appearance to match: blonde hair, green eyes/.test(sent.prompt), sent.prompt);
  await R("Change the jacket to blue", pic("main"), "3:4", undefined, "qwenspicy", "", null, false, "", null, []);
  check("qwen local edit preserves unmentioned details", sent.refs.length === 1 && /Edit image 1: Change the jacket to blue/.test(sent.prompt) && /all unmentioned details of image 1 unchanged/.test(sent.prompt), sent.prompt);
  // Z-Image restyle: strength set, prompt describes the photo instead of edit instructions.
  const z = B("zrestyle", catalog.schemas.get("zrestyle"), { prompt: "p", refs: ["spicy://a"], ratio: "3:4" });
  check("restyle strength sent", z.strength === 0.6 && !("loras" in z) && !("width" in z), JSON.stringify(z));
  await R("Alex in a hotel bed at night", pic("main"), "3:4", undefined, "zrestyle", "blonde hair, green eyes", null, false, "", outfit, [pic("x1")]);
  check("restyle prompt describes the photo", sent.refs.length === 1 && !/Create a new photo|Keep from/.test(sent.prompt) && /same person as in the source picture, blonde hair, green eyes\. Alex in a hotel bed at night\./.test(sent.prompt) && /no text, watermark/.test(sent.prompt), sent.prompt);
  check("restyle note under the model", /repaints the main heart/.test(C("zrestyle")), C("zrestyle"));
  // A model with a negative prompt input gets no leave-out line; a Seedream generation without one does.
  catalog.schemas.set("negmodel", { properties: { prompt: { type: "string" }, negative_prompt: { type: "string" }, image_url: { type: "string" } } });
  catalog.meta.set("negmodel", { edit: true });
  await R("Alex at the gala", pic("main"), "3:4", undefined, "negmodel", "", null, false, "", null, []);
  check("negative-prompt model: no leave-out line", !/Leave out:/.test(sent.prompt) && /Create a new photo of the person in image 1/.test(sent.prompt), sent.prompt);
  catalog.meta.set("bytedance/seedream-5.0-pro/text-to-image", { gen: true });
  await R("Alex at the gala", null, "3:4", undefined, "bytedance/seedream-5.0-pro/text-to-image", "", null, false, "", null, []);
  check("seedream generation gets skin and leave-out lines", /Alex at the gala\. Skin shows natural texture: visible pores.*Leave out: text/.test(sent.prompt), sent.prompt);
  // A single-picture model never gets more than the main heart, and two-person pictures are refused.
  await R("Alex at the gala", pic("main"), "3:4", undefined, "single", "", null, false, "", outfit, [pic("x1"), pic("x2")]);
  check("single-picture model sends only the main heart", sent.refs.length === 1 && !sent.prompt.includes("Image 2"));
  let refused = "";
  try { await R("Alex and Sam", pic("a"), "4:3", undefined, "single", "", { first: "Alex", second: "Sam", blob: pic("b"), traits: "" }); } catch (err) { refused = err.message; }
  check("two people refused on a single-picture model", /only one reference picture/.test(refused), refused);

  // Two people on a 3-picture model: both hearts, one outfit picture.
  await R("Alex and Sam at the gala", pic("a"), "4:3", undefined, "three", "", { first: "Alex", second: "Sam", blob: pic("b"), traits: "", outfits: [{ blob: pic("o1"), title: "Gown" }, { blob: pic("o2"), title: "Tux" }] });
  check("pair on 3-picture model", JSON.stringify(await Promise.all(sent.refs.map(tag))) === JSON.stringify(["a", "b", "o1"]));
  check("pair prompt: who is who first, outfit job, then scene and limits", sent.prompt.indexOf("Image 1 is Alex") < sent.prompt.indexOf("Image 3 shows the outfit") && /not from the reference pictures/.test(sent.prompt) && /Leave out:/.test(sent.prompt), sent.prompt);

  // Over the prompt limit: learned likeness details and outfit notes survive, the scene is shortened.
  const traits = "Long base appearance notes about her face and body. ".repeat(10) + "Match these details of the reference especially closely: hair: ash-brown wolf cut; eyes: brown";
  const longScene = "Alex in a floor-length red silk gown with a deep V neckline, thigh-high slit, open back, gold heels, ".repeat(14);
  await R(longScene, pic("main"), "3:4", undefined, "seedream", traits, null, false, "", outfit, [pic("x1")]);
  check("shortening keeps what matters", sent.prompt.length <= 1500 && ["Match these details", "ash-brown wolf cut", "shows the outfit", "slit on the left leg", "same person"].every((k) => sent.prompt.includes(k)), "length " + sent.prompt.length);

  // Outfit reference choice.
  globalThis.writeCloset = async () => {}; globalThis.cardReference = async () => null;
  const likes = { "/p/a": { direction: "down" }, "/p/b": { direction: "up" } };
  check("outfit reference avoids likeness 👎, prefers 👍", (await O("ch1", { key: "k", picture: "/p/a", pictures: ["/p/c", "/p/b", "/p/a"] }, likes)) === "/p/b");
  check("outfit reference skips outfit 👎", (await O("ch1", { key: "k", picture: "/p/c", pictures: ["/p/c", "/p/d"], votes: { "/p/c": "down" } }, {})) === "/p/d");
  check("outfit reference chosen with ♡ stays", (await O("ch1", { key: "k", picture: "/p/a", pictureChosen: true, pictures: ["/p/a", "/p/b"] }, likes)) === "/p/a");
  // Runware: limits come from Likeness’s list of Runware models; unknown ids get 1 to be safe.
  globalThis.PROV = "runware";
  check("runware seedream 5.5 listed", K("bytedance:seedream@5.5").max === 10 && K("bytedance:seedream@5.5").stated);
  check("runware seedream 5.0 pro limit", K("bytedance:seedream@5.0-pro").max === 10 && K("bytedance:seedream@5.0-pro").stated);
  check("runware qwen edit takes 1", K("runware:108@20").max === 1);
  check("runware text-only model takes none", K("runware:101@1").max === 0, C("runware:101@1"));
  check("unknown runware id plays safe", K("civitai:1@1").max === 1 && !K("civitai:1@1").stated, C("civitai:1@1"));
  catalog.meta.set("bytedance:seedream@5.0-pro", { edit: true });
  await R("Alex at the gala", pic("main"), "3:4", undefined, "bytedance:seedream@5.0-pro", "", null, false, "", outfit, [pic("x1"), pic("x2")]);
  check("runware seedream sends main, 2 extras, outfit via Runware", sent.refs.length === 4 && globalThis.RUNWARE_CALLS === 1);
  await R("Alex at the gala", pic("main"), "3:4", undefined, "runware:108@20", "", null, false, "", outfit, [pic("x1"), pic("x2")]);
  check("runware qwen edit sends only the main heart", sent.refs.length === 1);
  let rwRefused = "";
  try { await R("Alex", pic("main"), "3:4", undefined, "runware:101@1", "", null, false, "", null, []); } catch (err) { rwRefused = err.message; }
  check("runware text-only model refuses a reference", /does not take reference pictures/.test(rwRefused), rwRefused);
  globalThis.PROV = "spicyapi";

  // Repaint strength follows the writer's "change": big → 0.85, small → 0.6, unknown → 0.75.
  CONFIG.bigHandoff = "off";
  RC({ scene: "Alex on a rooftop bar at sunset", change: "big" });
  await R("Alex on a rooftop bar at sunset. Cinematic still.", pic("main"), "3:4", undefined, "zrestyle", "", null, false, "", null, []);
  check("big change repaints harder (no hand-off here)", B("zrestyle", catalog.schemas.get("zrestyle"), { prompt: sent.prompt, refs: ["spicy://a"], ratio: "3:4" }).strength === 0.65);
  CONFIG.bigHandoff = undefined;
  RC({ scene: "Alex on the sofa again, smiling", change: "small" });
  await R("Alex on the sofa again, smiling", pic("main"), "3:4", undefined, "zrestyle", "", null, false, "", null, []);
  check("small change repaints gently", B("zrestyle", catalog.schemas.get("zrestyle"), { prompt: sent.prompt, refs: ["spicy://a"], ratio: "3:4" }).strength === 0.5);
  check("unknown change keeps 0.6", B("zrestyle", catalog.schemas.get("zrestyle"), { prompt: "something else", refs: ["spicy://a"], ratio: "3:4" }).strength === 0.6);

  // Shortened Seedream prompt keeps its shape; a POV camera note at the end survives shortening.
  const povScene = "Alex kneels on the rug in front of you in a black lace bodysuit and sheer stockings, ".repeat(16) + "first-person POV, looking down at her kneeling in front of you. First-person point-of-view photo through the viewer’s own eyes.";
  await R(povScene, pic("main"), "3:4", undefined, "seedream", traits, null, false, "", outfit, [pic("x1")]);
  check("shortened seedream prompt keeps its shape", sent.prompt.length <= 1500 && ["Using Image 1, create a new photo", "Keep the person exactly as in Image 1", "background, framing and lighting entirely from the scene.", "Leave out:", "ash-brown wolf cut", "shows the outfit"].every((k) => sent.prompt.includes(k)), "length " + sent.prompt.length + " " + sent.prompt.slice(0, 200));
  check("POV note survives shortening", /looking down at her kneeling in front of you\. First-person point-of-view photo/.test(sent.prompt), sent.prompt.slice(sent.prompt.indexOf("Scene:"), sent.prompt.indexOf("Keep from")).slice(-220));

  // Continuing from an earlier picture keeps its place, light and outfit instead of discarding them.
  await R("Alex leans closer on the same sofa, smiling", FO(pic("previous")), "3:4", undefined, "seedream", "", null, false, "", null, []);
  check("follow-on picture keeps place, light and outfit", /next photo of the same moment as Image 1/.test(sent.prompt) && /keep Image 1’s place, lighting and outfit/.test(sent.prompt) && !/Do not copy/.test(sent.prompt), sent.prompt);
  await R("Alex at the gala", pic("main"), "3:4", undefined, "seedream", "", null, false, "", null, [pic("x1")]);
  check("heart picture takes the setting from the requested scene", /background, framing and lighting entirely from the scene/.test(sent.prompt) && /Images 1 and 2 all show/.test(sent.prompt), sent.prompt.slice(0, 200));
  // MiniMax H3 Image (and its LoRA versions): own prompt style for new pictures and edits.
  for (const id of ["minimax/h3-image/text-to-image", "minimax/h3-image-lora/text-to-image", "minimax/h3-image/edit"]) catalog.meta.set(id, { gen: !id.endsWith("edit"), edit: id.endsWith("edit"), maxInputs: 9 });
  check("H3 models get the MiniMax style", F("minimax/h3-image/text-to-image", false) === "minimax" && F("minimax/h3-image-lora/text-to-image", false) === "minimax" && F("minimax/h3-image/edit", true) === "minimax" && F("bytedance/seedream-5.5/edit", true) === "seedream");
  await R("Alex sits at a candlelit bar in a black lace dress. Camera at seated eye height, slightly to her left.", null, "3:4", undefined, "minimax/h3-image-lora/text-to-image", "", null, false, "", null, []);
  check("H3 new picture: scene first, limits list at the end", /^All people shown are adults \(18 or older\)\. Alex sits at a candlelit bar/.test(sent.prompt) && /five fingers on each visible hand\. No text, captions, logos, readable signs/.test(sent.prompt) && !/Leave out:/.test(sent.prompt), sent.prompt);
  check("no second anatomy line for H3", B("minimax/h3-image-lora/text-to-image", { properties: { prompt: { type: "string" } } }, { prompt: sent.prompt, refs: [], ratio: "3:4" }).prompt === sent.prompt);
  await R("Alex at the gala", pic("main"), "3:4", undefined, "minimax/h3-image/edit", traits, null, false, "", null, []);
  check("H3 edit: task, keep the face unchanged, keep list, limits", /Create a new photo of the person in image 1/.test(sent.prompt) && sent.prompt.indexOf("Keep the person’s face unchanged.") < sent.prompt.indexOf("Keep from image 1 only") && /five fingers on each visible hand/.test(sent.prompt) && !/Leave out:/.test(sent.prompt), sent.prompt);
  check("writer told the H3 order", /foreground, midground and background/.test(H("minimax")));
  // Z-Image (repaint) loses the face on big changes: those go to a face-keeping editor; small ones stay, gently.
  CONFIG.bigHandoff = "auto";
  catalog.live = new Set(["bytedance/seedream-5.0-pro/edit", "alibaba/qwen-image-spicy-edit/edit", "zrestyle", "alibaba/z-image-spicy-pro/text-to-image", "single"]);
  catalog.lists.edit = [["bytedance/seedream-5.0-pro/edit"], ["alibaba/qwen-image-spicy-edit/edit"], ["zrestyle"]];
  catalog.meta.set("bytedance/seedream-5.0-pro/edit", { edit: true, maxInputs: 10, name: "Seedream 5.0 Pro Edit" });
  catalog.meta.set("alibaba/qwen-image-spicy-edit/edit", { edit: true, name: "Qwen Image Edit Spicy" });
  check("hand-off editor: Seedream first, Qwen when asked, none when off", HO("zrestyle") === "bytedance/seedream-5.0-pro/edit" && (CONFIG.bigHandoff = "qwen", HO("zrestyle")) === "alibaba/qwen-image-spicy-edit/edit" && (CONFIG.bigHandoff = "off", HO("zrestyle")) === "");
  CONFIG.bigHandoff = "auto";
  RC({ scene: "Alex on a moonlit beach in a white bikini", change: "big" });
  await R("Alex on a moonlit beach in a white bikini, waves behind her", pic("main"), "3:4", undefined, "zrestyle", traits, null, false, "", null, []);
  check("big change on Z-Image goes to Seedream with edit instructions", sent.model === "bytedance/seedream-5.0-pro/edit" && /Photograph the same person in this scene/.test(sent.prompt), sent.model);
  RC({ scene: "Alex on the sofa, now smiling", change: "small" });
  await R("Alex on the sofa, now smiling", pic("main"), "3:4", undefined, "zrestyle", "", null, false, "", null, []);
  check("small change stays on Z-Image at 0.5", sent.model === "zrestyle" && B("zrestyle", catalog.schemas.get("zrestyle"), { prompt: sent.prompt, refs: ["spicy://a"], ratio: "3:4" }).strength === 0.5, sent.model);
  // A content refusal is retried once on another uncensored model; other errors are not.
  check("refusal recognised, network trouble not", IR(Error("SpicyAPI task failed (CONTENT_POLICY): flagged by the content moderation system.")) && !IR(Error("Could not reach api.spicyapi.ai")) && !IR(Error("HTTP 401: bad API key")));
  globalThis.REFUSE = new Set(["bytedance/seedream-5.0-pro/edit"]); globalThis.CALLS = [];
  await R("Alex at the gala", pic("main"), "3:4", undefined, "bytedance/seedream-5.0-pro/edit", "", null, false, "", null, []);
  check("edit refused by Seedream → tried on Qwen Edit Spicy", JSON.stringify(CALLS) === JSON.stringify(["bytedance/seedream-5.0-pro/edit", "alibaba/qwen-image-spicy-edit/edit"]) && sent.model === "alibaba/qwen-image-spicy-edit/edit", JSON.stringify(CALLS));
  globalThis.CALLS = [];
  await R("Alex and Sam at the gala", pic("a"), "4:3", undefined, "bytedance/seedream-5.0-pro/edit", "round glasses", { first: "Alex", second: "Sam", blob: pic("b"), traits: "short curls" });
  check("pair fallback keeps both written identities when only one reference fits",
    JSON.stringify(CALLS) === JSON.stringify(["bytedance/seedream-5.0-pro/edit", "alibaba/z-image-spicy-pro/text-to-image"]) &&
    sent.refs.length === 0 && /Exactly two people in the picture: Alex and Sam/.test(sent.prompt) &&
    !/Exactly one person|The person shown is an adult/.test(sent.prompt) && sent.prompt.includes("Alex: round glasses") && sent.prompt.includes("Sam: short curls"), sent.prompt);
  globalThis.REFUSE = new Set(["bytedance/seedream-5.0-pro/text-to-image"]); globalThis.CALLS = [];
  await R("Alex at the gala", null, "3:4", undefined, "bytedance/seedream-5.0-pro/text-to-image", "", null, false, "", null, []);
  check("new picture refused → Z-Image Spicy Pro", sent.model === "alibaba/z-image-spicy-pro/text-to-image", JSON.stringify(CALLS));
  globalThis.REFUSE = new Set(["bytedance/seedream-5.0-pro/edit", "alibaba/qwen-image-spicy-edit/edit"]); let refusedTwice = "";
  try { await R("Alex at the gala", pic("main"), "3:4", undefined, "bytedance/seedream-5.0-pro/edit", "", null, false, "", null, []); } catch (e) { refusedTwice = e.message; }
  check("only one retry, then the refusal is reported", /content moderation/.test(refusedTwice));
  globalThis.REFUSE = null;
  // Prompt limits: read from the provider’s error, remembered per model, and the picture made again shorter.
  const LL = (m, body) => { const e = Error(m); if (body) e.body = body; return lengthLimitFrom(e); };
  check("limit read from Venice’s wording", LL("HTTP 400", { issues: [{ path: ["prompt"], message: "String must contain at most 1500 character(s)" }] })?.limit === 1500);
  check("limit read from plain wording", LL("HTTP 422: Prompt length must be below 1500 characters")?.limit === 1500 && LL("prompt exceeds maximum length of 2000")?.limit === 2000);
  check("negative prompt limit kept apart", LL("HTTP 400: negative_prompt must be at most 500 characters")?.kind === "negative");
  check("sizes, pixels and picture counts are not prompt limits", !LL("HTTP 400: width must be at most 1280") && !LL("Image must be at most 33177600 pixels") && !LL("HTTP 400: Bad request") && !LL("Content policy: rejected, retry after 1500 ms"));
  check("Qwen editors without a published limit kept to 800; a published limit wins", promptLimit("alibaba/qwen-image-spicy-edit/edit", undefined) === 800 && promptLimit("bytedance/seedream-5.0-pro/edit", undefined) === 0 && promptLimit("qwen-edit-uncensored", 1500) === 1500);
  check("clipWords ends on a whole word", clipWords("The quick brown fox jumps over the lazy dog", 22) === "The quick brown fox…" && clipWords("short", 22) === "short" && clipWords("alpha beta gamma", 12, "") === "alpha beta");
  globalThis.CALLS = [];
  const qwenLong = "Alex leans against the balcony rail at dusk in a sheer white linen sundress with thin straps, barefoot, a glass of red wine in one hand, the city lights coming on far below, warm orange sky behind her, soft wind in the curtains, candles on a small table, ".repeat(4);
  const qr = await R(qwenLong, pic("main"), "3:4", undefined, "alibaba/qwen-image-spicy-edit/edit", "Keep her grey-green eyes and the small mole above her lip.", null, false, "", null, []);
  check("Qwen Spicy Edit prompt fits 800 at a whole word, adults line and likeness kept", sent.prompt.length <= 800 && /(?:\w|[.…])$/.test(sent.prompt) && /adult/i.test(sent.prompt) && /mole above her lip/.test(sent.prompt) && CALLS.length === 1, sent.prompt.length + " chars · ends “" + sent.prompt.slice(-30) + "”");
  check("picture caption ends at a whole word", qr.caption.length <= 400 && /…$/.test(qr.caption) && !/\s…$/.test(qr.caption) && qwenLong.includes(qr.caption.slice(0, -1)), qr.caption.slice(-30));
  globalThis.TOOLONG = 900; globalThis.CALLS = [];
  const tooLongScene = "Alex at the gala in a floor-length emerald silk gown with a high slit, gold heels, a thin gold chain, standing on a marble staircase under crystal chandeliers, warm candlelight, guests in black tie blurred behind her, ".repeat(5);
  await R(tooLongScene, pic("main"), "3:4", undefined, "bytedance/seedream-5.0-pro/edit", "", null, false, "", null, []);
  const learned = CONFIG.promptLimits?.["spicyapi|bytedance/seedream-5.0-pro/edit"]?.prompt;
  check("too long → limit learned and made again, shorter", CALLS.length === 2 && sent.prompt.length <= 900 && learned > 800 && learned < 900 && /Adults only|adult/i.test(sent.prompt), CALLS.length + " calls, " + sent.prompt.length + " chars, learned " + learned);
  globalThis.CALLS = [];
  await R(tooLongScene, pic("main"), "3:4", undefined, "bytedance/seedream-5.0-pro/edit", "", null, false, "", null, []);
  check("next time it fits first try", CALLS.length === 1, CALLS.length + " calls");
  globalThis.TOOLONG = 0; CONFIG.promptLimits = {};
  // Seedream 5.5: nude scenes state what she wears; 1.5K when offered; models that refuse explicit scenes are skipped next time.
  CONFIG.explicitRoute = "chosen";
  await R("Alex lies on the bed, nude, propped on one elbow, warm lamp light from the left", pic("main"), "3:4", undefined, "bytedance/seedream-5.0-pro/edit", "", null, false, "", null, []);
  check("seedream nude scene: no extra explicit sentence (4.0.1)", !/uncovered|wears only what/.test(sent.prompt) && !/remove/i.test(sent.prompt), sent.prompt);
  await R("Alex at the gala in a red silk gown", pic("main"), "3:4", undefined, "bytedance/seedream-5.0-pro/edit", "", null, false, "", null, []);
  check("clothed scene: no nudity sentence", !/wears only what the scene describes/.test(sent.prompt));
  check("writer: adult wording only, no anatomical push", /never as a girl, a boy/.test(PW) && !/anatomical/.test(PW), PW);
  check("1.5K for Seedream 5.5 only", B("bytedance/seedream-5.5/edit", { properties: { prompt: { type: "string" }, image_urls: { type: "array", maxItems: 10 }, resolution: { type: "string", enum: ["1K", "1.5K", "2K"] } } }, { prompt: "x", refs: ["spicy://a"], ratio: "3:4" }).resolution === "1.5K" && B("bytedance/seedream-5.0-pro/edit", { properties: { prompt: { type: "string" }, image_urls: { type: "array", maxItems: 10 }, resolution: { type: "string", enum: ["1K", "2K"] } } }, { prompt: "x", refs: ["spicy://a"], ratio: "3:4" }).resolution === "1K");
  CONFIG.refusesExplicit = []; globalThis.REFUSE = new Set(["bytedance/seedream-5.0-pro/edit"]); globalThis.CALLS = [];
  await R("Alex naked in the shower, water on her skin", pic("main"), "3:4", undefined, "bytedance/seedream-5.0-pro/edit", "", null, false, "", null, []);
  globalThis.CALLS = [];
  await R("Alex topless by the pool, sunlight from above", pic("main"), "3:4", undefined, "bytedance/seedream-5.0-pro/edit", "", null, false, "", null, []);
  check("after one explicit refusal, explicit scenes skip that model", JSON.stringify(CALLS) === JSON.stringify(["alibaba/qwen-image-spicy-edit/edit"]) && CONFIG.refusesExplicit.includes("bytedance/seedream-5.0-pro/edit"), JSON.stringify(CALLS));
  globalThis.REFUSE = null; globalThis.CALLS = [];
  await R("Alex at the gala in a red silk gown", pic("main"), "3:4", undefined, "bytedance/seedream-5.0-pro/edit", "", null, false, "", null, []);
  check("clothed scenes still use that model", JSON.stringify(CALLS) === JSON.stringify(["bytedance/seedream-5.0-pro/edit"]));
  CONFIG.refusesExplicit = []; CONFIG.explicitRoute = undefined;
  // 4.0.1: explicit scenes go straight to the uncensored editor; a refused filtered model never falls back to another
  // filtered one; "girl" becomes "woman"; an explicit scene that mentions a minor is never made.
  globalThis.CALLS = [];
  await R("Alex naked on the bed, lamp light from the left", pic("main"), "3:4", undefined, "bytedance/seedream-5.0-pro/edit", "", null, false, "", null, []);
  check("explicit scene goes straight to Qwen Edit Spicy", JSON.stringify(CALLS) === JSON.stringify(["alibaba/qwen-image-spicy-edit/edit"]), JSON.stringify(CALLS));
  globalThis.CALLS = [];
  await R("Alex at the gala in a red silk gown", pic("main"), "3:4", undefined, "bytedance/seedream-5.0-pro/edit", "", null, false, "", null, []);
  check("clothed scene stays on Seedream", JSON.stringify(CALLS) === JSON.stringify(["bytedance/seedream-5.0-pro/edit"]));
  catalog.live.add("bytedance/seedream-5.5/edit"); catalog.lists.edit.push(["bytedance/seedream-5.5/edit"]);
  globalThis.REFUSE = new Set(["bytedance/seedream-5.5/edit"]); globalThis.CALLS = [];
  await R("Alex at the gala in a red silk gown", pic("main"), "3:4", undefined, "bytedance/seedream-5.5/edit", "", null, false, "", null, []);
  check("refused Seedream 5.5 falls back to Qwen, not Seedream 5.0", JSON.stringify(CALLS) === JSON.stringify(["bytedance/seedream-5.5/edit", "alibaba/qwen-image-spicy-edit/edit"]), JSON.stringify(CALLS));
  globalThis.REFUSE = null;
  await R("The girl smiles at the bar", null, "3:4", undefined, "alibaba/z-image-spicy-pro/text-to-image", "", null, false, "", null, []);
  check("girl → woman in picture prompts", /The woman smiles at the bar/.test(sent.prompt) && !/girl/.test(sent.prompt), sent.prompt);
  let blocked = ""; globalThis.CALLS = [];
  await R("A nude teen on the bed", pic("main"), "3:4", undefined, "alibaba/qwen-image-spicy-edit/edit", "", null, false, "", null, []);
  check("explicit scene with a minor is made, with age anchors", CALLS.length === 1 && /young adult/.test(sent.prompt) && /years old, fully grown/.test(sent.prompt), sent.prompt);
  await R("Alex walks past kids playing in the park", null, "3:4", undefined, "alibaba/z-image-spicy-pro/text-to-image", "", null, false, "", null, []);
  check("non-explicit scene with children is rewritten", /walks past adult playing/.test(sent.prompt), sent.prompt);
  // Z-Image draws what it reads: a solo picture gets a singular anchor and a positive one-person line, nothing about limbs.
  await R("Alex leans on the balcony rail at dusk in a red silk gown", null, "3:4", undefined, "alibaba/z-image-spicy-pro/text-to-image", "", null, false, "", null, []);
  const zs = sent.prompt;
  check("Z-Image solo: singular adults anchor at both ends", /^The person shown is an adult \(\d+ or older\)\./.test(zs) && /A fully grown adult with adult proportions\.$/.test(zs) && !/All people shown|Fully grown adults/.test(zs), zs);
  check("Z-Image solo: one-person line, no “leave out”, no limbs or counted hands", /Exactly one person in the picture/.test(zs) && !/Leave out|extra fingers|limbs|anyone not described|two arms|two hands|five fingers/.test(zs), zs);
  await R("Alex laughs with friends at a crowded bar", null, "3:4", undefined, "alibaba/z-image-spicy-pro/text-to-image", "", null, false, "", null, []);
  check("Z-Image with other people in the scene: plural anchor, no one-person line", /^All people shown are adults/.test(sent.prompt) && !/Exactly one person/.test(sent.prompt) && /Natural anatomy and proportions/.test(sent.prompt) && !/Leave out|limbs/.test(sent.prompt), sent.prompt);
  check("Z-Image writer hint says not to write what to leave out", /never write what to leave out/.test(H("zimage")));
  // My point of view.
  check("POV writer rule only when on", /first-person POV/.test(PR({ arena: "roleplay" })) && /in person/.test(PR({ arena: "conversation" })));
  const pv = SS("first-person POV, looking down at her kneeling in front of you", { style: "scene" });
  check("POV shot gets the first-person camera line", /First-person point-of-view photo through the viewer’s own eyes/.test(pv) && !/third-person/.test(pv), pv);
  check("selfie stays a selfie with POV on", /smartphone|Real smartphone photo/i.test(SS("mirror selfie", { style: "phone" })) && !/point-of-view/.test(SS("mirror selfie", { style: "phone" })));
  check("POV forced in Roleplay when the writer left it out", /^first-person POV, low angle\. First-person point-of-view/.test(SS("low angle", { style: "scene", arena: "roleplay" })), SS("low angle", { style: "scene", arena: "roleplay" }));
  check("third-person shot is respected", !/point-of-view/.test(SS("third-person, she walks away down the hall", { style: "scene", arena: "roleplay" })));
  check("Conversation needs the writer to mark POV", !/point-of-view/.test(SS("candid", { style: "candid", arena: "conversation" })));
  check("POV tags for tag models", /pov, first-person view/.test(SS("first-person POV, from above", { style: "scene", tags: true })));
  CONFIG.pov = false;
  check("POV off: rule and camera line gone", PR({ arena: "roleplay" }) === "" && !/point-of-view/.test(SS("first-person POV, from above", { style: "scene" })));

  // Newest Seedream replaces only the old default, only when SpicyAPI lists a newer one.
  catalog.live = new Set(["bytedance/seedream-5.0-pro/edit", "bytedance/seedream-5.5/edit", "bytedance/seedream-6.0-lite/edit"]);
  catalog.lists.edit = [["bytedance/seedream-5.0-pro/edit"], ["bytedance/seedream-5.5/edit"], ["bytedance/seedream-6.0-lite/edit"]];
  check("old default upgraded to newest Seedream (lite skipped)", NS("bytedance/seedream-5.0-pro/edit", "edit") === "bytedance/seedream-5.5/edit", NS("bytedance/seedream-5.0-pro/edit", "edit"));
  check("a model you picked is kept", NS("alibaba/qwen-image-spicy-edit/edit", "edit") === "alibaba/qwen-image-spicy-edit/edit");
  catalog.live = new Set(["bytedance/seedream-5.0-pro/edit"]);
  check("no newer Seedream: default kept", NS("bytedance/seedream-5.0-pro/edit", "edit") === "bytedance/seedream-5.0-pro/edit");

  // ---- 4.2.1: prompts are never cut off mid-word, and the adults-only line at the end is never what gets cut ----
  check("clipWords prefers the end of a sentence (no mark: the text is complete)", clipWords("She sits at the bar with a glass of wine. She orders another and looks over with a warm smile", 60, "") === "She sits at the bar with a glass of wine.", clipWords("She sits at the bar with a glass of wine. She orders another and looks over with a warm smile", 60, ""));
  check("clipWords never leaves a connecting word hanging", clipWords("She wears a red dress and black heels with gold buckles", 28, "") === "She wears a red dress", clipWords("She wears a red dress and black heels with gold buckles", 28, ""));
  check("clipWords still marks a cut inside a sentence", /…$/.test(clipWords("She wears a long red dress, black heels, gold buckles, a silver ring and a thin gold chain", 50)));
  // Runware reads 3000 characters: the prompt is composed to 2900 so the provider never has to cut the end off.
  globalThis.PROV = "runware";
  const barScene = Array(60).fill("Alex leans on the bar with a glass of wine in her hand while the room glows amber.").join(" ");
  check("every known Runware model carries the 2900-character prompt limit", ["runware:101@1", "bytedance:seedream@5.5", "runware:108@22"].every((m) => RWC.meta.get(m).maxPrompt === 2900));
  catalog.meta.set("runware:101@1", RWC.meta.get("runware:101@1"));
  await R(barScene, null, "3:4", undefined, "runware:101@1", "", null, false, "", null, []);
  check("Runware: prompt composed to 2900, adults-only line still last", sent.prompt.length <= 2900 && sent.prompt.endsWith("Fully grown adults, adult proportions.") && /^All people shown are adults/.test(sent.prompt), sent.prompt.length + " …" + sent.prompt.slice(-60));
  globalThis.PROV = "";
  // FLUX.2 Klein reads 512 tokens and drops the rest: prompt plus its anatomy sentence fit 1900 characters, whole words, adults line kept.
  globalThis.PROV = "comfyui"; catalog.meta.set("klein-9b", { klein: true, edit: true, gen: true, maxInputs: 4, maxPrompt: 1900 });
  await R(barScene, pic("main"), "3:4", undefined, "klein-9b", "Long base appearance notes about her face and body. ".repeat(6), null, false, "", null, []);
  const kp = KP(KLEIN);
  // A Runware model Likeness does not list (typed in by hand) still gets the 2900 limit, so the provider never cuts the end off.
  globalThis.PROV = "runware";
  await R(barScene, null, "3:4", undefined, "someone:custom@1", "", null, false, "", null, []);
  check("unlisted Runware model: composed to 2900, adults-only line last", sent.prompt.length <= 2900 && sent.prompt.endsWith("Fully grown adults, adult proportions."), sent.prompt.length);
  globalThis.PROV = "";
  // clipWords edge cases found by fuzzing: never longer than asked, and a long unbroken word is the only mid-word cut.
  check("clipWords never exceeds the room (mark included, no spaces, tiny sizes)", clipWords("a".repeat(500), 50, "").length === 50 && clipWords("short words here", 3).length <= 3 && clipWords("x ".repeat(30), 0, "") === "");
  check("clipWords strips a run of connecting words", clipWords("glass of wine to the in a the with her bar and more", 33, "") === "glass of wine", clipWords("glass of wine to the in a the with her bar and more", 33, ""));
  check("Klein: whole prompt incl. anatomy sentence ≤ 1900, nothing cut after composing", kp.length <= 1900 && kp === KLEIN + KA && kp.endsWith(KA), KLEIN.length + " + " + KA.length);
  check("Klein: adults-only line survives, just before the anatomy sentence", KLEIN.endsWith("Fully grown adults, adult proportions.") && /^All people shown are adults/.test(KLEIN));
  check("Klein: a long prompt handed straight to Klein is cut at a whole word", KP("word ".repeat(600)).length <= 1900 && /five fingers each, in natural proportions\.$/.test(KP("word ".repeat(600))) && !/wor\s?d?\. Each/.test(KP("word ".repeat(600)).slice(-160, -118)));
  check("Klein's catalogue limit is the 1900 constant", /maxPrompt: kleinPromptMax, local: true, klein: true/.test(s) && /const kleinPromptMax = 1900;/.test(s));
  globalThis.PROV = "";
  // Scenes the writer returns are cut at a sentence or word, never mid-word; the writer gets room to finish its JSON.
  check("no hard slice of the writer's scene", !/scene:\s*(?:plan\.scene|x\.scene)\.trim\(\)\.slice\(/.test(s) && !/\.slice\(0,\s*\(?plan\.ctx\?\.maxScene/.test(s));
  check("planner has room for scene, outfits, mood and captions", /max_tokens:photosSeen>1 \? 3200 : 1800/.test(s) && /finish_reason === "length"/.test(s));
  check("writer is told how instruct editors (FLUX, Klein) read", /front-load the pose and the outfit/.test(H("instruct")) && H("natural") === "");
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  process.exit(fails ? 1 : 0);
})().catch((err) => { console.log("ERR", err); process.exit(1); });
