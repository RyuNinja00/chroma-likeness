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
catalog.schemas.set("three", { properties: { prompt: { type: "string" }, image_urls: { type: "array", maxItems: 3 } } });
const env = `
const adultAnchor="All people shown are adults.";
function modelMeta(m){return catalog.meta.get(m)} function savedModel(){return "seedream"} function imageKey(){return "k"} function wantsTags(){return false}
function withoutSelfieNote(x){return x} function logStep(){} function negativePrompt(){return "extra limbs"}
function vals(x){if(Array.isArray(x))return x;for(const k of ["values","options","enum","allowed"])if(Array.isArray(x?.[k]))return x[k];return []}
function fitRatio(w,a){return !a?.length||a.includes(w)?w:a[0]}
async function modelSchema(){}
function markerStart(){return 0} function markerUpdate(){} function markerEnd(){} const marinara={setTimeout(){}};
function imageProvider(){return globalThis.PROV||"spicyapi"}
async function runwareImage(...a){globalThis.RUNWARE_CALLS=(globalThis.RUNWARE_CALLS||0)+1;return spicyImage(...a)}
async function spicyImage(prompt,model,ratio,w,h,refs){sent={prompt,refs};return {blob:new Blob([new Uint8Array([137,80,78,71,0,0,0,0,0,0,0,0])],{type:"image/png"}),cost:0}}
`;
const span = (a, b) => s.slice(s.indexOf(a), s.indexOf(b));
eval(env + span("const runwareKnown", "// Writing and vision can run on NanoGPT") + line("const hairWear") + line("const identityWords") + grab("function referenceEditPrompt") + grab("function refCapacity") + grab("function soloPlan") + line("const restyleStrength") + grab("function restyleField") + grab("function capacityText") + grab("function buildInput") + line("const anatomyHint") + ";globalThis.B=buildInput;" +
  grab("async function render(") + grab("async function renderPicture(") + grab("async function outfitReference") + ";globalThis.R=render;globalThis.E=referenceEditPrompt;globalThis.O=outfitReference;globalThis.C=capacityText;globalThis.K=refCapacity;");
const RW = { meta: (m) => eval("runwareCatalog").meta.get(m) };
const pic = (t) => new Blob([t]);
const tag = (b) => b && b.size ? b.text() : "";
(async () => {
  // Hair accessories survive, hair colour and haircut words do not.
  const e = E("She wears a red silk gown, a gold clip in her blonde hair, a wolf cut, green eyes, a ribbon in her hair", "");
  check("hair accessories kept", e.includes("gold clip in her hair") && e.includes("ribbon in her hair") && !/blonde|wolf cut|green eyes/.test(e.slice(e.indexOf("Scene changes"))));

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
  check("qwen edit spicy gets the edit instructions and one picture", sent.refs.length === 1 && /Edit the supplied reference photo/.test(sent.prompt), sent.prompt.slice(0, 120));
  // Z-Image restyle: strength set, prompt describes the photo instead of edit instructions.
  const z = B("zrestyle", catalog.schemas.get("zrestyle"), { prompt: "p", refs: ["spicy://a"], ratio: "3:4" });
  check("restyle strength sent", z.strength === 0.75 && !("loras" in z) && !("width" in z), JSON.stringify(z));
  await R("Alex in a hotel bed at night", pic("main"), "3:4", undefined, "zrestyle", "blonde hair, green eyes", null, false, "", outfit, [pic("x1")]);
  check("restyle prompt describes the photo", sent.refs.length === 1 && !/Edit the supplied/.test(sent.prompt) && /The person: blonde hair/.test(sent.prompt) && /Photo: Alex in a hotel bed/.test(sent.prompt), sent.prompt);
  check("restyle note under the model", /repaints the main heart/.test(C("zrestyle")), C("zrestyle"));
  // A single-picture model never gets more than the main heart, and two-person pictures are refused.
  await R("Alex at the gala", pic("main"), "3:4", undefined, "single", "", null, false, "", outfit, [pic("x1"), pic("x2")]);
  check("single-picture model sends only the main heart", sent.refs.length === 1 && !sent.prompt.includes("Image 2"));
  let refused = "";
  try { await R("Alex and Sam", pic("a"), "4:3", undefined, "single", "", { first: "Alex", second: "Sam", blob: pic("b"), traits: "" }); } catch (err) { refused = err.message; }
  check("two people refused on a single-picture model", /only one reference picture/.test(refused), refused);

  // Two people on a 3-picture model: both hearts, one outfit picture.
  await R("Alex and Sam at the gala", pic("a"), "4:3", undefined, "three", "", { first: "Alex", second: "Sam", blob: pic("b"), traits: "", outfits: [{ blob: pic("o1"), title: "Gown" }, { blob: pic("o2"), title: "Tux" }] });
  check("pair on 3-picture model", JSON.stringify(await Promise.all(sent.refs.map(tag))) === JSON.stringify(["a", "b", "o1"]));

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
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  process.exit(fails ? 1 : 0);
})().catch((err) => { console.log("ERR", err); process.exit(1); });
