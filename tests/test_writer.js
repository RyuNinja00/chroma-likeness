// What the writing model is told, without a browser: the picture model brief (one per prompt style, first in every
// writer request), the newest message winning over stored outfits, and message text keeping its start.
// Run: node tests/test_writer.js "extension/Chroma Likeness/extension.js"
const fs = require("fs");
const s = fs.readFileSync(process.argv[2], "utf8");
const grab = (n) => { const i = s.indexOf(n); if (i < 0) throw Error("missing " + n); const j = s.indexOf("\n}\n", i); return s.slice(i, j + 3); };
const line = (n) => { const i = s.indexOf(n); if (i < 0) throw Error("missing " + n); return s.slice(i, s.indexOf("\n", i) + 1); };
let fails = 0;
const check = (name, ok, extra = "") => { console.log((ok ? "✓ " : "✗ FAIL ") + name + (extra ? " | " + String(extra).slice(0, 300) : "")); if (!ok) fails++; };
let negModels = new Set(["sdxl-with-negative"]);
const sent = [];
eval("function takesNegative(m){return negModels.has(m)}" + "function imageProvider(){return globalThis.PROV||'spicyapi'}" + line("const anatomyBrief") + grab("function spicyEditProfile") + "function logStep(){}" + "function shapeRequest(b){return b}" + "async function sendChat(b){sent.push(b);return {choices:[{message:{content:'{}'}}]}}" + "function sleep(){}"
  + line("const hangingWord") + grab("function clipWords(") + grab("function familyWriterHint") + line("const briefFormats") + s.slice(s.indexOf("const briefFormats"), s.indexOf("function modelBrief")).split("\n").slice(1).join("\n")
  + grab("function modelBrief") + line("const changeStop") + grab("function changeWords") + grab("function coverChanges") + line("const clothesChangeWords") + grab("function outfitChangedNow") + grab("function clothesChanged") + grab("function headTail")
  + grab("async function chatCompletion")
  + "globalThis.W = { modelBrief, coverChanges, clothesChanged, outfitChangedNow, headTail, chatCompletion };");

// 1. One brief per prompt style
const ctx = (family, extra = {}) => ({ family, model: family + "-model", maxScene: 750, ...extra });
const z = W.modelBrief(ctx("zimage"));
check("brief names the model, the length and that it reads first", /^PICTURE MODEL BRIEF/.test(z) && /zimage-model/.test(z) && /at most 750 characters/.test(z), z);
check("Z-Image brief: no negatives, never write what to leave out", /no negative prompt/.test(z) && /never write what to leave out/.test(z));
const t = W.modelBrief(ctx("natural", { tags: true, model: "sdxl-with-negative" }));
check("tag model brief: comma-separated tags, separate negative prompt", /Comma-separated booru-style tags/.test(t) && /separate negative prompt/.test(t) && !/no negative prompt/.test(t), t);
const sd = W.modelBrief(ctx("seedream", { hearted: true }));
check("hearted edit brief: identity from the reference, no face or hair, Seedream order and eye-level camera", /edits a reference photo/.test(sd) && /never describe face or hair/.test(sd) && /light source with its direction/.test(sd) && /near eye level/.test(sd), sd);
const nat = W.modelBrief(ctx("natural"));
check("text-only brief says the model invents what is left out", /draws from your text alone/.test(nat) && /Plain descriptive sentences/.test(nat));
check("every brief bans weight syntax and quality tags, asks for people count", ["zimage", "seedream", "qwen", "restyle", "instruct", "minimax", "natural"].every((f) => { const b = W.modelBrief(ctx(f)); return /\(word:1\.3\)/.test(b) && /masterpiece/.test(b) && /how many people/.test(b); }));
check("each style gets its own way of writing", new Set(["zimage", "seedream", "qwen", "restyle", "instruct", "minimax", "natural"].map((f) => W.modelBrief(ctx(f)).split("\n")[3])).size === 7);

// 2. The brief is the first thing in the writer request, before the chat
(async () => {
  await W.chatCompletion({ brief: "BRIEF", model: "w", messages: [{ role: "system", content: "rules" }, { role: "user", content: "{conversation}" }] }, "k", "nanogpt");
  check("brief comes first in the system message, before rules and chat", sent[0].messages[0].content.startsWith("BRIEF\n\nrules") && sent[0].messages[1].content === "{conversation}" && !("brief" in sent[0]));
  await W.chatCompletion({ brief: "BRIEF", model: "w", messages: [{ role: "user", content: "hi" }] }, "k", "nanogpt");
  check("no system message: the brief becomes one, first", sent[1].messages[0].role === "system" && sent[1].messages[0].content === "BRIEF");
  await W.chatCompletion({ model: "w", messages: [{ role: "system", content: "rules" }] }, "k", "nanogpt");
  check("calls without a brief are unchanged", sent[2].messages[0].content === "rules");

  // 3. Every scene-writing call passes the brief
  const calls = s.match(/chatCompletion\(\{\s*brief:\s*modelBrief\(ctx\)/g) || [];
  check("brief passed on all scene-writing calls (planner, retry, Draft, daily, Another, sets)", calls.length >= 6, calls.length);
  check("style guide points at the brief instead of repeating the format", /exactly as the PICTURE MODEL BRIEF at the top says/.test(s));

  // 4. The newest message wins
  const scene = "Alex sits on the edge of the bed in the bedroom, soft lamp light.";
  const c1 = W.coverChanges(scene, ["she slips the red dress off her shoulders", "now in the bedroom"], 1000);
  check("a change the scene left out is added; one it covers is not", c1.added.length === 1 && /slips the red dress off her shoulders\.$/.test(c1.scene) && !/Now in the bedroom/.test(c1.scene), c1.scene);
  check("nothing changed → scene untouched", W.coverChanges(scene, [], 1000).scene === scene && W.coverChanges(scene, ["bedroom lamp light"], 1000).scene === scene);
  check("added changes respect the length limit", W.coverChanges(scene, ["x ".repeat(5) + "a very long change about the balcony railing and the city skyline at night"], scene.length + 10).added.length === 0);
  check("tag scenes get the change as a tag", W.coverChanges("1girl, solo, bedroom", ["Wrapped In A Towel"], 500, true).scene === "1girl, solo, bedroom, wrapped in a towel");
  check("clothes taken off or swapped are noticed", ["she pulls her top off", "slips into a black bikini", "now topless", "wrapped in a towel", "unzips the dress", "changes into pajamas", "in just her underwear"].every((x) => W.clothesChanged(x)));
  check("ordinary actions are not clothes changes", !["she walks to the window", "pours two glasses of wine", "red silk gown, gold heels", "takes a selfie", "puts her phone down"].some((x) => W.clothesChanged(x)));
  check("outfit picture skipped when her clothes change now", W.outfitChangedNow({ changes: ["she slips the dress off"], raw: {} }, { name: "Alex" }) && !W.outfitChangedNow({ changes: ["moves to the balcony"], raw: { outfits: { Alex: "red silk gown" } } }, { name: "Alex" }) && W.outfitChangedNow({ changes: [], raw: { outfits: { alex: "red gown, now unzipped and pulled down" } } }, { name: "Alex" }));
  check("absorbState stops treating a half-removed saved outfit as that outfit", /sameOutfit\(text, item\.outfit\) && !clothesChanged\(text\)/.test(s));
  check("planner asks for changes and the newest-message rule", /"changes":\["<each thing the newest messages change/.test(s) && /newestRule/.test(s) && /override currentOutfit, the wardrobe and any earlier picture/.test(s));

  // 5. Message text keeps its start
  const long = "She changes into a short black dress and heels. " + "They talk about the evening. ".repeat(120) + "She smiles at you.";
  const ht = W.headTail(long, 1600);
  check("long older messages keep the start and the end", ht.startsWith("She changes into a short black dress") && ht.endsWith("She smiles at you.") && ht.length <= 1620, ht.length);
  check("short messages are untouched", W.headTail("hello", 1600) === "hello");
  check("newest turns are sent whole (6000) and nothing uses slice(-1600/-1800) any more", /headTail\(m\.content,i>=turns\.length-2 \? 6000 : 1600\)/.test(s) && !/content\?\.slice\(-1600\)/.test(s) && !/\.slice\(-1800\)/.test(s));
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  process.exit(fails ? 1 : 0);
})();
