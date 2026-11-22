// Builds ComfyUI *editor* workflows (the kind you open in ComfyUI and press Run) from the exact FLUX.2 Klein graph the
// extensions send (kleinGraph() in extension.js). Node layouts come from ComfyUI's official Klein 9B template.
// The test tool (setup/Test-Likeness-Pictures.bat) installs these into ComfyUI's Workflows panel with your file names.
// Run: node scripts/build-ui-workflows.js
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const s = fs.readFileSync(path.join(root, "extension/Chroma Likeness/extension.js"), "utf8");
const grab = (n) => { const i = s.indexOf(n); const j = s.indexOf("\n}\n", i); return s.slice(i, j + 3); };
const span = (a, b) => s.slice(s.indexOf(a), s.indexOf(b));
const config = {};
const kleinNeg = s.match(/const kleinNegativeDefault = "([^"]+)"/)[1], kleinAnat = s.match(/const kleinAnatomy = "([^"]+)"/)[1];
eval(span("const kleinName", "function kleinSpeed") + grab("function kleinSpeed(") + grab("function kleinGraph(") + ";globalThis.KG=kleinGraph;globalThis.KS=kleinSpeed;");

// Inputs/outputs as in ComfyUI's template, and which API inputs are widgets (in widgets_values order).
const SCHEMA = {
  UNETLoader: { in: [["unet_name", "COMBO", 1]], out: [["MODEL", "MODEL"]], w: ["unet_name", "weight_dtype"], size: [370, 110] },
  CLIPLoader: { in: [["clip_name", "COMBO", 1]], out: [["CLIP", "CLIP"]], w: ["clip_name", "type", "device"], size: [370, 150] },
  VAELoader: { in: [["vae_name", "COMBO", 1]], out: [["VAE", "VAE"]], w: ["vae_name"], size: [370, 110] },
  CLIPTextEncode: { in: [["clip", "CLIP"], ["text", "STRING", 1]], out: [["CONDITIONING", "CONDITIONING"]], w: ["text"], size: [450, 300] },
  ConditioningZeroOut: { in: [["conditioning", "CONDITIONING"]], out: [["CONDITIONING", "CONDITIONING"]], w: [], size: [230, 80] },
  LoadImage: { in: [], out: [["IMAGE", "IMAGE"], ["MASK", "MASK"]], w: ["image"], extra: ["image"], size: [320, 410] },
  ImageScaleToTotalPixels: { in: [["image", "IMAGE"]], out: [["IMAGE", "IMAGE"]], w: ["upscale_method", "megapixels", "resolution_steps"], size: [270, 140] },
  VAEEncode: { in: [["pixels", "IMAGE"], ["vae", "VAE"]], out: [["LATENT", "LATENT"]], w: [], size: [230, 100] },
  ReferenceLatent: { in: [["conditioning", "CONDITIONING"], ["latent", "LATENT", 0, 7]], out: [["CONDITIONING", "CONDITIONING"]], w: [], size: [230, 100] },
  EmptyFlux2LatentImage: { in: [["width", "INT", 1], ["height", "INT", 1]], out: [["LATENT", "LATENT"]], w: ["width", "height", "batch_size"], size: [270, 170] },
  Flux2Scheduler: { in: [["width", "INT", 1], ["height", "INT", 1]], out: [["SIGMAS", "SIGMAS"]], w: ["steps", "width", "height"], size: [270, 170] },
  KSamplerSelect: { in: [], out: [["SAMPLER", "SAMPLER"]], w: ["sampler_name"], size: [270, 110] },
  RandomNoise: { in: [["noise_seed", "INT", 1]], out: [["NOISE", "NOISE"]], w: ["noise_seed"], extra: ["randomize"], size: [270, 110] },
  CFGGuider: { in: [["model", "MODEL"], ["positive", "CONDITIONING"], ["negative", "CONDITIONING"]], out: [["GUIDER", "GUIDER"]], w: ["cfg"], size: [270, 160] },
  SamplerCustomAdvanced: { in: [["noise", "NOISE"], ["guider", "GUIDER"], ["sampler", "SAMPLER"], ["sigmas", "SIGMAS"], ["latent_image", "LATENT"]], out: [["output", "LATENT"], ["denoised_output", "LATENT"]], w: [], size: [230, 170] },
  VAEDecode: { in: [["samples", "LATENT"], ["vae", "VAE"]], out: [["IMAGE", "IMAGE"]], w: [], size: [230, 100] },
  SaveImage: { in: [["images", "IMAGE"]], out: [], w: ["filename_prefix"], size: [400, 450] },
  FluxKVCache: { in: [["model", "MODEL"]], out: [["MODEL", "MODEL"]], w: [], size: [230, 80] },
};

function toUI(api, note) {
  const ids = Object.keys(api), num = new Map(ids.map((id, i) => [id, i + 1]));
  // columns by longest path from a loader, so the graph reads left to right
  const depth = new Map();
  const d = (id) => {
    if (depth.has(id)) return depth.get(id);
    depth.set(id, 0);
    const srcs = Object.values(api[id].inputs).filter((v) => Array.isArray(v) && typeof v[0] === "string").map((v) => d(v[0]) + 1);
    const v = srcs.length ? Math.max(...srcs) : 0; depth.set(id, v); return v;
  };
  ids.forEach(d);
  const rows = new Map();
  const nodes = [], links = [];
  for (const id of ids) {
    const n = api[id], sc = SCHEMA[n.class_type];
    if (!sc) throw Error("no layout for " + n.class_type);
    const col = depth.get(id), row = rows.get(col) || 0;
    rows.set(col, row + sc.size[1] + 60);
    nodes.push({
      id: num.get(id), type: n.class_type, pos: [40 + col * 420, 40 + row], size: sc.size, flags: {}, order: 0, mode: 0,
      inputs: sc.in.map(([name, type, widget, shape]) => ({ name, type, ...(shape ? { shape } : {}), ...(widget ? { widget: { name } } : {}), link: null })),
      outputs: sc.out.map(([name, type]) => ({ name, type, links: [] })),
      properties: { "Node name for S&R": n.class_type, cnr_id: "comfy-core" },
      widgets_values: [...sc.w.map((w) => n.inputs[w]), ...(sc.extra || [])],
      ...(n._meta?.title ? { title: n._meta.title } : {}),
    });
  }
  const byId = new Map(nodes.map((x) => [x.id, x]));
  for (const id of ids) {
    for (const [name, v] of Object.entries(api[id].inputs)) {
      if (!(Array.isArray(v) && typeof v[0] === "string")) continue;
      const from = byId.get(num.get(v[0])), to = byId.get(num.get(id));
      const slot = to.inputs.findIndex((i) => i.name === name);
      if (slot < 0) throw Error(api[id].class_type + " has no input " + name);
      const lid = links.length + 1, type = from.outputs[v[1]].type;
      links.push([lid, from.id, v[1], to.id, slot, type]);
      to.inputs[slot].link = lid; from.outputs[v[1]].links.push(lid);
    }
  }
  // execution order: by column
  nodes.sort((a, b) => a.pos[0] - b.pos[0] || a.pos[1] - b.pos[1]).forEach((x, i) => (x.order = i));
  const noteNode = { id: nodes.length + 1, type: "Note", pos: [40, -260], size: [820, 220], flags: {}, order: nodes.length, mode: 0, inputs: [], outputs: [],
    properties: {}, widgets_values: [note], color: "#432", bgcolor: "#653" };
  return { id: "00000000-0000-4000-8000-" + String(nodes.length).padStart(12, "0"), revision: 0, last_node_id: noteNode.id, last_link_id: links.length,
    nodes: [...nodes, noteNode], links, groups: [], config: {}, extra: { ds: { scale: 0.65, offset: [80, 320] } }, version: 0.4 };
}

const files = { unet: "pornmaster_flux2_klein_9b_turbo_fp8.safetensors", encoder: "qwen_3_8b_fp8mixed.safetensors", vae: "flux2-vae.safetensors" };
const out = path.join(root, "docs/comfyui/ui");
fs.mkdirSync(out, { recursive: true });
const t2i = KG({ ...files, positive: "All people shown are adults. Photo of a 28-year-old woman with long wavy auburn hair and green eyes, sitting by a cafe window, soft daylight, realistic smartphone photo." + kleinAnat, negative: kleinNeg, width: 896, height: 1152, seed: 123456, steps: 4, cfg: 1.3, output: "SaveImage" });
const ref = KG({ ...files, positive: "All people shown are adults. Keep the person from image 1: same face, hair, eyes and body. New photo: she is laughing on a beach at sunset, wind in her hair, white linen shirt, realistic smartphone photo." + kleinAnat, negative: kleinNeg, width: 896, height: 1152, seed: 123456, steps: 4, cfg: 2, refs: ["example.png"], output: "SaveImage" });
const write = (name, g) => { fs.writeFileSync(path.join(out, name), JSON.stringify(g, null, 1) + "\n"); console.log("wrote docs/comfyui/ui/" + name + " · " + g.nodes.length + " nodes, " + g.links.length + " links"); };
write("Likeness test - new picture (FLUX.2 Klein).json", toUI(t2i,
  "LIKENESS TEST: NEW PICTURE\n\nThe same settings Chroma Likeness and Handy Adaptive use for a new picture (Klein Fast: 4 steps, CFG 1.3). The Negative prompt box lists what to avoid (extra heads, bodies, limbs, bad hands); it only counts while cfg is above 1.\n\n1. Change the text in the Prompt box.\n2. Press Run (or Ctrl+Enter). The picture appears in the Save Image box and is saved in ComfyUI\\output.\n\nDetailed quality: set steps to 8 in Flux2Scheduler and cfg to 1.5 in CFGGuider. Picture size: width/height in both EmptyFlux2LatentImage and Flux2Scheduler."));
write("Likeness test - same person from a picture (FLUX.2 Klein).json", toUI(ref,
  "LIKENESS TEST: SAME PERSON FROM A PICTURE (like a hearted picture)\n\nThe same settings the extensions use when they keep someone the same (Klein Fast from a reference: 4 steps, CFG 2, with the anatomy negative prompt).\n\n1. In \"Reference image 1\", click \"choose file to upload\" and pick a picture Klein made (for example one from the other test).\n2. Write the new scene in the Prompt box, keeping \"Keep the person from image 1 ...\".\n3. Press Run (or Ctrl+Enter)."));
