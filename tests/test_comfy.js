// ComfyUI graph, prompt and heart rules without a browser.
// Run: node tests/test_comfy.js "extension/Chroma Likeness/extension.js"
const fs = require("fs");
const s = fs.readFileSync(process.argv[2], "utf8");
const grab = (n) => { const i = s.indexOf(n); if (i < 0) throw Error("missing " + n); const j = s.indexOf("\n}\n", i); return s.slice(i, j + 3); };
const line = (n) => { const i = s.indexOf(n); return s.slice(i, s.indexOf("\n", i) + 1); };
let fails = 0;
const check = (name, ok, extra = "") => { console.log((ok ? "✓ " : "✗ FAIL ") + name + (extra ? " | " + extra : "")); if (!ok) fails++; };
const env = `let config = {}; const own = "chroma-likeness"; const adultAnchor = "All people shown are adults.";
function withoutSelfieNote(x){return x}`;
const span = (a, b) => s.slice(s.indexOf(a), s.indexOf(b));
eval(env + span("const kleinName", "function kleinSpeed") + grab("function kleinSpeed(") + grab("function kleinGraph(") + ";globalThis.KG=kleinGraph;globalThis.KS=kleinSpeed;" + line("const comfyFacePreset") + span("const comfySpeeds", "function comfyLikeness") + grab("function comfyGraph(") + line("const adultCues") + span("const ageSwaps", "function adultWording") + grab("function resolvedAge") + grab("function ageHead") + grab("function ageTail") + line("const hangingWord") + grab("function clipWords(") + grab("function comfyPrompt(") + grab("function madeByImageModel(") +
  ";globalThis.G=comfyGraph;globalThis.P=comfyPrompt;globalThis.S=comfySpeed;globalThis.M=madeByImageModel;globalThis.setCfg=(c)=>{config=c};");

const std = S("lustifySDXLNSFW_olt.safetensors"), dmd = S("lustify_endgameDMD2.safetensors"), light = S("x_lightning.safetensors");
check("sampler by checkpoint name", std.kind === "standard" && dmd.kind === "dmd" && light.kind === "lightning", [std.kind, dmd.kind, light.kind].join(","));
setCfg({ comfy: { speed: "dmd" } });
check("sampler setting overrides the name", S("lustify_olt.safetensors").kind === "dmd");
setCfg({});

const base = { ckpt: "l.safetensors", positive: "p", negative: "n", width: 896, height: 1152, seed: 1, speed: std };
const kinds = (g) => Object.values(g).map((n) => n.class_type);
const links = (g) => Object.entries(g).every(([, n]) => Object.values(n.inputs).every((v) => !(Array.isArray(v) && typeof v[0] === "string") || g[v[0]]));
let g = G(base);
check("text only: 7 core nodes, no IPAdapter", !kinds(g).some((k) => /IPAdapter/.test(k)) && kinds(g).length === 7 && links(g), kinds(g).join(","));
g = G({ ...base, faces: ["a.png", "b.png", "c.png"] });
check("three hearts: one adapter, two batches, model routed through it", kinds(g).filter((k) => k === "ImageBatch").length === 2 && g["5"].inputs.model[0] === "30" && links(g));
g = G({ ...base, pair: { left: ["a.png"], right: ["b.png"] } });
const masks = Object.values(g).filter((n) => n.class_type === "MaskComposite").map((n) => n.inputs.x);
check("two people: left and right masks, chained adapters", JSON.stringify(masks) === JSON.stringify([0, 448]) && g["31"].inputs.model[0] === "30" && g["30"].inputs.attn_mask[0] === "42" && g["31"].inputs.attn_mask[0] === "43" && g["5"].inputs.model[0] === "31" && links(g));
g = G({ ...base, detail: true, output: "SaveImage" });
check("detail pass and SaveImage", g["7"].inputs.denoise === 0.4 && g["8"].inputs.samples[0] === "7" && g["9"].class_type === "SaveImage" && g["9"].inputs.filename_prefix);

const long = "word ".repeat(600);
const p = P(long, "ash-brown wolf cut, round face, slim", null, false, 1500);
check("prompt fits 1500 and keeps anchor and appearance", p.length <= 1500 && p.startsWith("All people shown are adults (18 or older).") && p.includes("Appearance: ash-brown wolf cut"), p.length);
const pair = P("at a bar", "red bob", { first: "Alex", second: "Sam", traits: "black curls" }, false);
check("pair prompt places each person", pair.includes("On the left: Alex, red bob") && pair.includes("On the right: Sam, black curls"));
check("raw prompt has no anchor", !P("an apple", "", null, true).includes("adults"));

// FLUX.2 Klein
let kg = KG({ unet: "pm_klein_9b_turbo_fp8.safetensors", encoder: "qwen_3_8b_fp8mixed.safetensors", vae: "flux2-vae.safetensors", positive: "p", width: 896, height: 1152, seed: 1, steps: 4, cfg: 1 });
check("Klein text-to-image: no references, core nodes only", !kinds(kg).includes("ReferenceLatent") && kinds(kg).includes("SamplerCustomAdvanced") && kg["10"].inputs.positive[0] === "4" && links(kg));
kg = KG({ unet: "x.safetensors", encoder: "e", vae: "v", positive: "p", width: 896, height: 1152, seed: 1, steps: 4, cfg: 2, refs: ["a.png", "b.png", "c.png", "d.png"] });
const rl = Object.entries(kg).filter(([, n]) => n.class_type === "ReferenceLatent");
check("Klein with 4 references: chained in order on both sides", rl.length === 8 && kg["10"].inputs.positive[0] === "53" && kg["10"].inputs.negative[0] === "54" && kg["23"].inputs.conditioning[0] === "4" && kg["33"].inputs.conditioning[0] === "23" && links(kg));
kg = KG({ unet: "flux-2-klein-9b-kv-fp8.safetensors", encoder: "e", vae: "v", positive: "p", width: 896, height: 1152, seed: 1, steps: 4, cfg: 1 });
check("KV model gets the KV cache node", kg["15"]?.class_type === "FluxKVCache" && kg["10"].inputs.model[0] === "15" && links(kg));
check("Klein speeds: CFG above 1 everywhere (negatives count), two people 8 steps", KS("pm_turbo.safetensors", false).steps === 4 && KS("pm_turbo.safetensors", false).cfg === 1.3 && KS("pm_turbo.safetensors", true).cfg === 2 && KS("pm_turbo.safetensors", false, 2).steps === 8 && KS("pm_v4_base_fp8.safetensors", true).steps === 24);
kg = KG({ unet: "x.safetensors", encoder: "e", vae: "v", positive: "p", negative: "extra heads", width: 896, height: 1152, seed: 1, steps: 4, cfg: 1.3, refs: ["a.png"] });
check("CFG above 1: the negative prompt is encoded and gets the references too", kg["5"].class_type === "CLIPTextEncode" && kg["5"].inputs.text === "extra heads" && kg["24"].inputs.conditioning[0] === "5" && kg["10"].inputs.negative[0] === "24" && links(kg));
kg = KG({ unet: "x.safetensors", encoder: "e", vae: "v", positive: "p", negative: "extra heads", width: 896, height: 1152, seed: 1, steps: 4, cfg: 1 });
check("CFG 1: zero-out, as the negative would be ignored", kg["5"].class_type === "ConditioningZeroOut");
setCfg({ comfy: { klein: "detailed" } });
check("detailed Klein: 8 steps CFG 1.5", KS("pm_turbo.safetensors", true).steps === 8 && KS("pm_turbo.safetensors", true).cfg === 1.5);
setCfg({});
check("Likeness and Marinara pictures can be hearted", M({ provider: "chroma-likeness" }) && M({ provider: "image_generation", model: "x" }));
check("uploads can't be hearted", !M({ provider: "" }) && !M({}) && !M({ provider: "upload" }) && !M(null));
// 4.2.1: the SDXL prompt is cut at a sentence or word, with no “…” inside it, and leaves room for the anatomy line.
const sdxlScene = Array(40).fill("Alex leans on the bar with a glass of wine in her hand while the room glows amber.").join(" ");
const sdxl = P(sdxlScene, "dark hair, green eyes", null, false, 1500 - " Correct, natural anatomy: two arms, two hands with five fingers each.".length, "");
check("SDXL prompt: no “…”, ends at a sentence, fits the room kept for the anatomy line", !/…/.test(sdxl) && /[.]$/.test(sdxl) && sdxl.length <= 1500 - 68 && /^All people shown are adults/.test(sdxl), sdxl.length + " …" + sdxl.slice(-50));
// 4.2.3: no age on the card and none set → 18, never 24; an age that is stated is used as written.
setCfg({}); check("no age stated or set: adults (18 or older)", /adults \(18 or older\)/.test(ageHead("nobody")) && !/24/.test(ageHead("nobody")), ageHead("nobody"));
setCfg({ ages: { sam: 31 } }); check("an age that is set is used", /adults \(31 or older\)/.test(ageHead("sam")), ageHead("sam"));
setCfg({});
console.log(fails ? fails + " FAILED" : "ALL PASSED");
process.exit(fails ? 1 : 0);
