// Writes the ComfyUI workflows Likeness sends, built by the extension's own comfyGraph(), so the files always match.
// Run: node scripts/export-comfy-workflow.js
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const s = fs.readFileSync(path.join(root, "extension/Chroma Likeness/extension.js"), "utf8");
const grab = (n) => { const i = s.indexOf(n); const j = s.indexOf("\n}\n", i); return s.slice(i, j + 3); };
const line = (n) => { const i = s.indexOf(n); return s.slice(i, s.indexOf("\n", i) + 1); };
const span = (a, b) => s.slice(s.indexOf(a), s.indexOf(b));
const config = {};
eval(span("const kleinName", "function kleinSpeed") + grab("function kleinSpeed(") + grab("function kleinGraph(") + ";globalThis.KG=kleinGraph;" + line("const comfyFacePreset") + span("const comfySpeeds", "function comfyLikeness") + grab("function comfyGraph(") + ";globalThis.G=comfyGraph;globalThis.S=comfySpeeds;");
const out = path.join(root, "docs/comfyui");
fs.mkdirSync(out, { recursive: true });
const ckpt = "lustifySDXLNSFW_oltFIXEDTEXTURES.safetensors";
const positive = "All people shown are adults. Mirror selfie in a softly lit bedroom, white lace lingerie, phone visible in the reflection, real smartphone photo. Appearance: shoulder-length ash-brown wolf cut, round face, brown eyes, fair skin, slim build.";
const negative = "extra limbs, extra arms, extra hands, extra fingers, missing fingers, fused fingers, deformed hands, malformed anatomy, mutated body, duplicate person, cloned face, blurry, watermark, text, logo, child, underage";
const files = {
  "likeness-face-standard.json": { ckpt, faces: ["likeness/hearted.png"], speed: { kind: "standard", ...S.standard } },
  "likeness-face-dmd2.json": { ckpt: "lustifySDXLNSFW_endgameDMD2.safetensors", faces: ["likeness/hearted.png"], speed: { kind: "dmd", ...S.dmd } },
  "likeness-text-only.json": { ckpt, faces: [], speed: { kind: "standard", ...S.standard } },
};
// FLUX.2 Klein 9B (what Likeness and Handy Adaptive send by default): text-to-image, and from 2 reference pictures.
const kleinNeg = s.match(/const kleinNegativeDefault = "([^"]+)"/)[1];
const klein = { unet: "pornmaster_flux2_klein_9b_turbo_fp8.safetensors", encoder: "qwen_3_8b_fp8mixed.safetensors", vae: "flux2-vae.safetensors", width: 896, height: 1152, seed: 123456, output: "SaveImage" };
const kleinFiles = {
  "klein-text-to-image.json": { ...klein, positive: positive + " Each person has one head, one body, two arms, two legs and two hands with five fingers each, in natural proportions.", negative: kleinNeg, steps: 4, cfg: 1.3 },
  "klein-from-hearts.json": { ...klein, positive: "All people shown are adults. Image 2 shows the outfit (red satin slip dress): copy only its clothing onto the woman from image 1. Keep the person from image 1: same face, hair, eyes and body. New photo: mirror selfie in a hotel bathroom, phone visible, warm light.", steps: 4, cfg: 2, negative: kleinNeg, refs: ["likeness/hearted.png", "likeness/outfit.png"] },
};
for (const [name, o] of Object.entries(kleinFiles)) {
  const g = KG(o);
  fs.writeFileSync(path.join(out, name), JSON.stringify(g, null, 2) + "\n");
  console.log("wrote docs/comfyui/" + name + " · " + Object.keys(g).length + " nodes");
}
for (const [name, o] of Object.entries(files)) {
  const g = G({ positive, negative, width: 896, height: 1152, seed: 123456, likeness: 0.75, output: "SaveImage", ...o });
  fs.writeFileSync(path.join(out, name), JSON.stringify(g, null, 2) + "\n");
  console.log("wrote docs/comfyui/" + name + " · " + Object.keys(g).length + " nodes");
}
