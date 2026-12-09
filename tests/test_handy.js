// Living next to Handy Adaptive (another Marinara extension), without a browser: its <handy …/> tags never reach the
// writer, and a reply whose picture Handy has drawn (or is drawing) is left alone, so a reply never gets two pictures.
// Run: node tests/test_handy.js "extension/Chroma Likeness/extension.js"
const fs = require("fs");
const s = fs.readFileSync(process.argv[2], "utf8");
const grab = (n) => { const i = s.indexOf(n); if (i < 0) throw Error("missing " + n); const j = s.indexOf("\n}\n", i); return s.slice(i, j + 3); };
const line = (n) => { const i = s.indexOf(n); if (i < 0) throw Error("missing " + n); return s.slice(i, s.indexOf("\n", i) + 1); };
const arrow = (n) => { const i = s.indexOf(n); if (i < 0) throw Error("missing " + n); const j = s.indexOf("\n};\n", i); return s.slice(i, j + 4); };
let fails = 0;
const check = (name, ok, extra = "") => { console.log((ok ? "✓ " : "✗ FAIL ") + name + (extra ? " | " + extra : "")); if (!ok) fails++; };
eval(arrow("const parse =") + line("const handyTagPattern") + line("const handyAsksPicture") + grab("function withoutHandyTags") + grab("function handyHold") + grab("function cleanTurn")
  + "globalThis.STRIP = withoutHandyTags; globalThis.HOLD = handyHold; globalThis.CLEAN = cleanTurn;");

const now = Date.parse("2026-12-08T12:00:00Z");
const at = (secondsAgo) => new Date(now - secondsAgo * 1000).toISOString();
const ask = '<handy act="handjob" her="Dana" img="bent over a desk"/>';

// the writer never sees the tags
check("tags are removed from what the writer reads", STRIP('She smiles. <handy act="handjob" intensity="0.4"/> Come here.') === "She smiles. Come here.", JSON.stringify(STRIP('She smiles. <handy act="handjob" intensity="0.4"/> Come here.')));
check("an open-and-close tag is removed whole", STRIP('Hi <handy act="x"></handy> there') === "Hi there", JSON.stringify(STRIP('Hi <handy act="x"></handy> there')));
check("text without tags is untouched", STRIP("Just a normal reply.") === "Just a normal reply.");
check("a reply that is only tags becomes empty (nothing to picture)", STRIP('<handy stop/>') === "");
const plain = { role: "assistant", content: "Hello", createdAt: at(1) };
check("a turn without tags is passed on as it was", CLEAN(plain) === plain);
const tagged = CLEAN({ role: "assistant", content: "She turns around. " + ask, createdAt: new Date(Date.now() - 2000).toISOString() });   // uses the real clock
check("a turn with tags is cleaned and carries Handy's hold", tagged.content === "She turns around." && tagged.hold === "wait", JSON.stringify([tagged.content, tagged.hold]));

// when to leave a reply alone
const withNote = (state, ago, text = "She turns. " + ask, made = 60) => ({ role: "assistant", content: text, createdAt: at(made), extra: JSON.stringify({ handyPicture: { state, at: now - ago * 1000 } }) });
check("Handy's picture is there: leave the reply", HOLD(withNote("done", 30), now) === "skip");
check("Handy is drawing it: leave the reply", HOLD(withNote("drawing", 20), now) === "skip");
check("the note can also arrive as an object, not a string", HOLD({ ...withNote("done", 5), extra: { handyPicture: { state: "done", at: now } } }, now) === "skip");
check("drawing for over ten minutes is forgotten", HOLD(withNote("drawing", 11 * 60), now) === "");
check("Handy failed: Likeness may picture the reply", HOLD(withNote("failed", 10), now) === "");
check("a fresh reply asking for a picture, Handy not started: wait", HOLD({ role: "assistant", content: "Look. " + ask, createdAt: at(4) }, now) === "wait");
check("…but not for long: after 25 s Likeness carries on", HOLD({ role: "assistant", content: "Look. " + ask, createdAt: at(26) }, now) === "");
check("a tag without a picture request does not hold", HOLD({ role: "assistant", content: 'Mm. <handy act="handjob"/>', createdAt: at(3) }, now) === "");
check("an empty img does not hold", HOLD({ role: "assistant", content: 'Mm. <handy her="Dana" img=""/>', createdAt: at(3) }, now) === "");
check("no creation time: never wait", HOLD({ role: "assistant", content: "Look. " + ask }, now) === "");
check("a plain reply: nothing to hold", HOLD({ role: "assistant", content: "Hi", createdAt: at(1), extra: "{}" }, now) === "" && HOLD({ role: "assistant", content: "Hi" }, now) === "");
check("an unreadable extra is ignored", HOLD({ role: "assistant", content: "Hi", createdAt: at(1), extra: "not json" }, now) === "");

console.log(fails ? "FAILED: " + fails : "all checks passed");
process.exit(fails ? 1 : 0);
