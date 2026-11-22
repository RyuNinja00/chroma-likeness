// Writes the ComfyUI workflows Likeness sends, built by the extension's own comfyGraph(), so the files always match.
// Run: node scripts/export-comfy-workflow.js
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const s = fs.readFileSync(path.join(root, "extension/Chroma Likeness/extension.js"), "utf8");
const grab = (n) => { const i = s.indexOf(n); const j = s.indexOf("\n}\n", i); return s.slice(i, j + 3); };
const line = (n) => { const i = s.indexOf(n); return s.slice(i, s.indexOf("\n", i) + 1); };
const span = (a, b) => s.slice(s.indexOf(a), s.indexOf(b));
const config = {};
eval(line("const comfyFacePreset") + span("const comfySpeeds", "function comfyLikeness") + grab("function comfyGraph(") + ";globalThis.G=comfyGraph;globalThis.S=comfySpeeds;");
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
for (const [name, o] of Object.entries(files)) {
  const g = G({ positive, negative, width: 896, height: 1152, seed: 123456, likeness: 0.75, output: "SaveImage", ...o });
  fs.writeFileSync(path.join(out, name), JSON.stringify(g, null, 2) + "\n");
  console.log("wrote docs/comfyui/" + name + " · " + Object.keys(g).length + " nodes");
}
