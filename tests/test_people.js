// Finding other characters in a chat, without a browser: speaker labels, which names the writer may add,
// and that a group card is never pictured as one person.
// Run: node tests/test_people.js "extension/Chroma Likeness/extension.js"
const fs = require("fs");
const s = fs.readFileSync(process.argv[2], "utf8");
const grab = (n) => { const i = s.indexOf(n); if (i < 0) throw Error("missing " + n); const j = s.indexOf("\n}\n", i); return s.slice(i, j + 3); };
const line = (n) => { const i = s.indexOf(n); if (i < 0) throw Error("missing " + n); return s.slice(i, s.indexOf("\n", i) + 1); };
let fails = 0;
const check = (name, ok, extra = "") => { console.log((ok ? "✓ " : "✗ FAIL ") + name + (extra ? " | " + extra : "")); if (!ok) fails++; };
eval(grab("function isReply") + line("const maxAutoFriends") + grab("function speakerLabels") + grab("function sameName") + grab("function acceptedNewPeople") + grab("function whoIsPictured") + line("const hangingWord") + grab("function clipWords(")
  + "globalThis.SL = speakerLabels; globalThis.AN = acceptedNewPeople; globalThis.SN = sameName; globalThis.WP = whoIsPictured;");

const turns = [
  { role: "user", content: "Who’s your roommate?" },
  { role: "assistant", content: "**Jess:** Hi! I’m Jess.\nAlex: She never knocks.\nNote: none" },
  { role: "user", content: "Nice to meet you, Jess. Kim said hi." },
  { role: "assistant", content: "Jess: Likewise!\n*Jess flops onto the sofa next to Alex. The bartender waves.*" },
];
const labels = SL(turns);
check("speaker labels counted (bold too), notes ignored", labels.Jess === 2 && labels.Alex === 1 && !labels.Note, JSON.stringify(labels));
const cast = [{ id: "ch1", name: "Alex Rivera" }];
const raw = { newPeople: [
  { name: "Jess", appearance: "short copper-red hair", hostCard: "ch1" },
  { name: "Kim", hostCard: "ch1" },          // named once only
  { name: "bartender", hostCard: "ch1" },    // an extra
  { name: "Alex", hostCard: "ch1" },         // already in the cast (first name)
  { name: "Sam", hostCard: "ch1" },          // the user's own character
  { name: "<script>", hostCard: "ch1" },     // not a name
] };
const accepted = AN(raw, turns.concat([{ role: "user", content: "Sam waves. Sam laughs." }]), cast, "Sam");
check("only Jess is accepted", JSON.stringify(accepted.map((p) => p.name)) === JSON.stringify(["Jess"]), JSON.stringify(accepted));
check("appearance kept", accepted[0]?.appearance === "short copper-red hair");
check("at most two new people per reply", AN({ newPeople: [{ name: "Ana" }, { name: "Bea" }, { name: "Cat" }] }, [{ content: "Ana Bea Cat" }, { content: "Ana Bea Cat" }], [], "").length === 2);
check("same first name counts as the same person", SN("Alex Rivera", "alex") && !SN("Jess", "Jessica"));
check("no newPeople → nothing", AN({}, turns, cast).length === 0 && AN(null, turns, cast).length === 0);
// A group card is never pictured as one person (planPicture filters it).
// Who the writer pictured: ids, names, first names and the only character in the chat.
const roster = [{ id: "ch1", name: "Alex Rivera" }, { id: "ch1~friend~jess", name: "Jess", owner: "ch1", auto: true }, { id: "grp", name: "The Girls", group: true }];
const names = (r) => r.people.map((c) => c.id).join(",");
check("roster id is used as given", names(WP(["ch1"], roster)) === "ch1" && !WP(["ch1"], roster).note);
check("a name instead of an id is matched", names(WP(["Alex Rivera"], roster)) === "ch1" && /instead of roster ids/.test(WP(["Alex Rivera"], roster).note));
check("first name, case and quotes don’t matter", names(WP(["alex"], roster)) === "ch1" && names(WP(["“Alex”"], roster)) === "ch1");
check("“Name (id)” and objects are matched", names(WP(["Alex (ch1)"], roster)) === "ch1" && names(WP([{ id: "ch1" }], roster)) === "ch1" && names(WP([{ name: "Jess" }], roster)) === "ch1~friend~jess");
check("two people, duplicates once", names(WP(["ch1", "Jess", "Alex"], roster)) === "ch1,ch1~friend~jess");
check("a group card is never pictured as one person", names(WP(["grp"], roster)) === "" && names(WP(["The Girls"], roster)) === "");
check("an unknown name matches nobody", names(WP(["Marco"], roster)) === "");
check("photo taken, nobody named, one main character → that character", names(WP([], roster, true)) === "ch1" && /only character/.test(WP([], roster, true).note));
check("nobody named and no photo taken → no picture", names(WP([], roster, false)) === "");
check("nobody named with two main characters → no guess", names(WP([], roster.concat({ id: "ch2", name: "Mia" }), true)) === "");
check("planner uses whoIsPictured", /whoIsPictured\(plan\.pictured, cast, photoTaken \|\| force\)/.test(s));
console.log(fails ? fails + " FAILED" : "ALL PASSED");
process.exit(fails ? 1 : 0);
