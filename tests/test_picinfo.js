// Picture info: tags, the details list, and writing the info into PNG and JPEG files.
// Run: node tests/test_picinfo.js "extension/Chroma Likeness/extension.js"
const fs = require("fs");
const s = fs.readFileSync(process.argv[2], "utf8");
const grab = (n) => { const i = s.indexOf(n); if (i < 0) throw Error("missing " + n); const j = s.indexOf("\n}\n", i); return s.slice(i, j + 3); };
const line = (n) => { const i = s.indexOf(n); if (i < 0) throw Error("missing " + n); return s.slice(i, s.indexOf("\n", i) + 1); };
let fails = 0;
const check = (name, ok, extra = "") => { console.log((ok ? "✓ " : "✗ FAIL ") + name + (extra ? " | " + extra : "")); if (!ok) fails++; };
const crcStart = s.indexOf("const crcTable"), crcEnd = s.indexOf("function crc32");
eval(line("const hangingWord") + grab("function clipWords(")
  + "function imgPath(v){return String(v||'');} function parse(v,d){try{return typeof v==='string'?JSON.parse(v):v??d}catch{return d}}"
  + grab("function cleanCaption") + grab("function picKey") + grab("function parseTags") + grab("function suggestTags") + grab("function picFacts")
  + s.slice(crcStart, s.indexOf("function xmlText")) + grab("function xmlText") + grab("function xmpPacket") + grab("function metaEntries") + grab("function pngWithInfo") + grab("function aiProvenance") + grab("function jpegWithInfo")
  + "globalThis.P = { picKey, parseTags, suggestTags, picFacts, crc32, xmpPacket, metaEntries, pngWithInfo, jpegWithInfo, aiProvenance };");

// tags
check("tags: trimmed, # removed, duplicates dropped, order kept", JSON.stringify(P.parseTags("balcony, #dusk ,  # red silk gown, Balcony;\nnight")) === JSON.stringify(["balcony", "dusk", "red silk gown", "night"]), JSON.stringify(P.parseTags("balcony, #dusk ,  # red silk gown, Balcony;\nnight")));
check("tags: long tag cut at 60, at most 60 tags", P.parseTags("x".repeat(100))[0].length === 60 && P.parseTags(Array.from({ length: 90 }, (_, i) => "t" + i).join(",")).length === 60);
check("suggested tags from a tag-style prompt", JSON.stringify(P.suggestTags("1girl, red dress, balcony, golden hour, a very long sentence that is not a tag at all really")) === JSON.stringify(["1girl", "red dress", "balcony", "golden hour"]), JSON.stringify(P.suggestTags("1girl, red dress, balcony, golden hour, a very long sentence that is not a tag at all really")));
check("picKey is file safe", P.picKey({ id: "g1/2 x" }) === "g1_2_x" && P.picKey({ url: "/api/gallery/file/c1/a.png" }).endsWith("a.png"));

// details list: every field is there, objects and the generation JSON are flattened
const row = { id: "g1", url: "/api/gallery/file/c1/g1.png", chatId: "c1", provider: "chroma-likeness", model: "m", prompt: "Scene: x", width: 832, height: 1216, createdAt: "2026-12-06", generation: JSON.stringify({ seed: 7, references: ["a", "b"] }) };
const facts = Object.fromEntries(P.picFacts(row));
check("every row field and generation field listed", ["id", "url", "chatId", "provider", "model", "prompt", "width", "height", "createdAt", "generation.seed", "generation.references"].every((k) => k in facts), Object.keys(facts).join(","));
check("no detail is locked: id, url, chat and date are editable too", !/picLocked|readOnly = locked/.test(s) && /String\(v\) !== \(original\.get\(k\) \?\? ""\)/.test(s));

// PNG
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const mk = (type, data) => { const t = [...type].map((c) => c.charCodeAt(0)); const body = Uint8Array.from([...t, ...data]); return Uint8Array.from([...u32(data.length), ...body, ...u32(P.crc32(body))]); };
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const sig = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
const ihdr = mk("IHDR", [...u32(1), ...u32(1), 8, 2, 0, 0, 0]);
const idat = mk("IDAT", [120, 156, 99, 248, 207, 192, 0, 0, 3, 1, 1, 0]);
const png = cat(sig, ihdr, mk("tEXt", [...Buffer.from("parameters\0old prompt")]), idat, mk("IEND", []));
const meta = { title: "Balcony at dusk", caption: "Alex on the balcony — “golden hour” & <wind>", tags: ["balcony", "red silk gown"], notes: "keep", prompt: "Scene: x", model: "m", provider: "chroma-likeness", created: "2026-12-06", fields: { Location: "Lake house" } };
const out = P.pngWithInfo(png, meta);
const walk = (b) => { const list = []; let at = 8; while (at < b.length) { const len = new DataView(b.buffer, b.byteOffset + at, 4).getUint32(0); const type = String.fromCharCode(...b.subarray(at + 4, at + 8)); const body = b.subarray(at + 4, at + 8 + len); const crc = new DataView(b.buffer, b.byteOffset + at + 8 + len, 4).getUint32(0); list.push({ type, data: b.subarray(at + 8, at + 8 + len), ok: P.crc32(body) === crc }); at += 12 + len; } return list; };
const ch = walk(out);
check("PNG: every chunk has a valid checksum", ch.every((c) => c.ok), ch.map((c) => c.type + (c.ok ? "" : "!")).join(" "));
check("PNG: signature, header, picture data and the old text kept, IEND last", out.slice(0, 8).every((b, i) => b === sig[i]) && ch[0].type === "IHDR" && ch.some((c) => c.type === "IDAT") && ch.some((c) => c.type === "tEXt") && ch.at(-1).type === "IEND");
const texts = ch.filter((c) => c.type === "iTXt").map((c) => { const z = c.data.indexOf(0); return [new TextDecoder().decode(c.data.subarray(0, z)), new TextDecoder().decode(c.data.subarray(z + 5))]; });
const byKey = Object.fromEntries(texts);
check("PNG: title, description, keywords, prompt and added field are inside", byKey.Title === "Balcony at dusk" && /golden hour/.test(byKey.Description) && byKey.Keywords === "balcony, red silk gown" && byKey["Likeness Prompt"] === "Scene: x" && byKey["Likeness Location"] === "Lake house", JSON.stringify(Object.keys(byKey)));
check("PNG: XMP carries the tags and escapes the caption", /<rdf:li>red silk gown<\/rdf:li>/.test(byKey["XML:com.adobe.xmp"]) && /&amp;/.test(byKey["XML:com.adobe.xmp"]) && /&lt;wind&gt;/.test(byKey["XML:com.adobe.xmp"]));
const again = walk(P.pngWithInfo(out, { ...meta, title: "New title" }));
const titles = again.filter((c) => c.type === "iTXt" && new TextDecoder().decode(c.data.subarray(0, 5)) === "Title");
check("PNG: saving again replaces the info instead of repeating it", titles.length === 1 && again.every((c) => c.ok), "titles: " + titles.length);
let bad = ""; try { P.pngWithInfo(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]), meta); } catch (e) { bad = e.message; }
check("PNG: a file that is not a PNG is refused", /Not a PNG/.test(bad), bad);
let cut = ""; try { P.pngWithInfo(png.slice(0, png.length - 14), meta); } catch (e) { cut = e.message; }
check("PNG: a cut-short file is refused", /cut short|no end/.test(cut), cut);

// JPEG
const jfif = Uint8Array.from([0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const jpg = cat(Uint8Array.from([0xff, 0xd8]), jfif, Uint8Array.from([0xff, 0xdb, 0, 4, 1, 2, 0xff, 0xd9]));
const j = P.jpegWithInfo(jpg, meta);
const segs = []; for (let at = 2; at < j.length && j[at] === 0xff && j[at + 1] !== 0xda && j[at + 1] !== 0xd9;) { const len = (j[at + 2] << 8) | j[at + 3]; segs.push({ m: j[at + 1], body: j.subarray(at + 4, at + 2 + len) }); at += 2 + len; }
check("JPEG: JFIF header stays first, then XMP, then comment, then the picture", segs[0].m === 0xe0 && segs[1].m === 0xe1 && segs[2].m === 0xfe && segs[3].m === 0xdb, segs.map((x) => x.m.toString(16)).join(" "));
check("JPEG: XMP and comment hold the tags and prompt", /dc:subject/.test(new TextDecoder().decode(segs[1].body)) && /Likeness Prompt: Scene: x/.test(new TextDecoder().decode(segs[2].body)));
check("JPEG: file still ends as it did", j.slice(-2).every((b, i) => b === [0xff, 0xd9][i]) && j[0] === 0xff && j[1] === 0xd8);
let notJpg = ""; try { P.jpegWithInfo(png, meta); } catch (e) { notJpg = e.message; }
check("JPEG: a PNG is refused", /Not a JPEG/.test(notJpg));

// Uploads: an AI-made file can say so inside itself
const tx = (k, v) => mk("tEXt", [...Buffer.from(k + "\0" + v, "latin1")]);
const withChunks = (...c) => cat(sig, ihdr, ...c, idat, mk("IEND", []));
const itx = (k, v) => mk("iTXt", [...Buffer.from(k), 0, 0, 0, 0, 0, ...Buffer.from(v)]);
check("upload: plain PNG has no generator details", P.aiProvenance(png) === "");
check("upload: Automatic1111 settings", P.aiProvenance(withChunks(tx("parameters", "a woman\nNegative prompt: x\nSteps: 28, Sampler: Euler a, CFG scale: 6"))) === "Stable Diffusion settings");
check("upload: ComfyUI workflow", P.aiProvenance(withChunks(tx("prompt", '{"3":{"class_type":"KSampler","inputs":{}}}'))) === "ComfyUI workflow");
check("upload: NovelAI", P.aiProvenance(withChunks(tx("Software", "NovelAI"))) === "NovelAI" && P.aiProvenance(withChunks(tx("Comment", '{"steps":28,"uc":"x"}'))) === "NovelAI settings");
check("upload: AI-generated label in XMP (iTXt)", P.aiProvenance(withChunks(itx("XML:com.adobe.xmp", "<x:xmpmeta>Iptc4xmpExt:DigitalSourceType trainedAlgorithmicMedia</x:xmpmeta>"))) === "AI-generated label");
check("upload: ordinary text chunks and look-alike words do not count", P.aiProvenance(withChunks(tx("Comment", "Steps: made of stone"), tx("parameters", "just a title"), tx("prompt", "a poem"))) === "");
check("upload: a file Likeness wrote its own info into is not taken as AI-made", P.aiProvenance(P.pngWithInfo(png, meta)) === "");
const jx = cat(Uint8Array.from([0xff, 0xd8]), Buffer.from("....trainedAlgorithmicMedia...."), Uint8Array.from([0xff, 0xd9]));
check("upload: JPEG with the AI label", P.aiProvenance(jx) === "AI-generated label" && P.aiProvenance(jpg) === "");
check("upload: cut-short or empty files do not crash", P.aiProvenance(new Uint8Array(0)) === "" && P.aiProvenance(png.slice(0, 40)) === "");
console.log(fails ? fails + " FAILED" : "ALL PASSED");
process.exit(fails ? 1 : 0);
