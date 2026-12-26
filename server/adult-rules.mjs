// Picture rules shared with the browser release on main (extension.js: adultAnchor,
// minorWords/mentionsMinor, ageSwaps/adultWording, heatRule, photoWords, photoActions/
// takesPhoto). Keep them in step.
// The writer pictures what the chat asks for at the user's chosen heat level; the
// one hard line is that nobody pictured is ever a minor.

export const adultAnchor="All people shown are adults.";

const minorWords=/\b(?:teen(?:age(?:d|r|rs)?|s)?|underage|under-age|preteen|pre-teen|pubescent|loli|shota|schoolgirls?|schoolboys?|child(?:ren|like|ish)?|kids?|middle[- ]school(?:er)?|high[- ]school(?:er)?|minors?)\b|\b(?:1[0-7]|[1-9])[- ]?(?:years?|yrs?)[- ]?old\b/i;
export const minorMatch=text=>String(text||"").match(minorWords)?.[0];
export const mentionsMinor=text=>Boolean(minorMatch(text));

const ageSwaps=[
  [/\bschool\s?girls?\b/gi,"adult woman"],[/\bschool\s?boys?\b/gi,"adult man"],
  [/\bmiddle[- ]school(?:ers?)?\b/gi,"adult"],[/\bhigh[- ]school(?:ers?)?\b/gi,"adult"],
  [/\bpre-?teens?\b/gi,"adult"],[/\bpubescent\b/gi,"adult"],
  [/\blolis?\b/gi,"adult woman"],[/\bshotas?\b/gi,"adult man"],
  [/\bunder-?age\b/gi,"adult"],
  [/\bteen(?:age(?:d|rs?)?|s)?\b/gi,"young adult"],
  [/\bchild(?:ren)?\b/gi,"adult"],[/\bchildlike\b|\bchildish\b/gi,"adult"],
  [/\bkid(?:s|do)?\b/gi,"adult"],[/\bminors?\b/gi,"adult"],
  [/\byoung\b(?! adult)/gi,"young adult"],
  [/\bgirls\b/gi,"women"],[/\bgirl\b/gi,"woman"],
  [/\bboys\b/gi,"men"],[/\bboy\b/gi,"man"],
];
export function adultWording(text){
  let out=String(text||"");
  for(const [re,to] of ageSwaps)out=out.replace(re,to);
  return out.replace(/\b(woman|man)\b(?:,?\s+\1\b)+/gi,"$1").replace(/\s{2,}/g," ").trim();
}

const heatRules={
  off:"Keep the picture non-sexual.",
  flirty:"Lean flirtatious and suggestive: confident poses, inviting looks, form-flattering outfits, but clothed.",
  spicy:"Make it sensual when the conversation supports it: lingerie, revealing outfits, intimate framing, partial nudity. Do not escalate past the chat.",
  explicit:"Explicit nudity and sexual content are allowed when the conversation clearly goes there; describe it plainly. Do not escalate past the chat.",
};
export const heatLevel=level=>Object.hasOwn(heatRules,level)?level:"flirty";
export function heatRule(level,mood){
  const moodText=mood&&typeof mood.level==="number"
    ?" Current mood: "+mood.level+"/10"+(mood.note?" ("+String(mood.note).slice(0,120)+")":"")+". Match the picture's intensity to that mood and let it build gradually; never go past the limit above."
    :"";
  return heatRules[heatLevel(level)]+moodText+" Every person pictured is an adult.";
}

// Did the user ask for a picture, or did anyone take one? Same tests as main's poll():
// photoWords on the user's last message (within the last three turns) and takesPhoto()
// on that message or the latest reply.
const photoWords=/\b(photo|picture|pic|pics|selfie|snap|snaps|snapped|shot|camera|film|filming|record|polaroid|nudes?)\b|📸|📷/i;
const photoActions=[
  /\b(?:take|takes|took|taking|taken|snap|snaps|snapped|snapping|grab|grabs|grabbed|capture|captures|captured|capturing|shoot|shoots|shot|film|films|filmed|filming|record|records|recorded|recording|get|gets|got|getting)\b[^.!?\n]{0,40}?\b(?:photos?|pictures?|pics?|selfies?|snapshots?|photographs?|videos?|clips?|polaroids?)\b/gi,
  /\b(?:photographs|photographed|photographing|snapshots? of)\b/gi,
  /\b(?:shutter|camera)\s+(?:clicks?|clicked|snaps?|snapped|fires?|fired|whirs?|flashes|flashed)\b/gi,
  /\bflash\s+(?:goes off|went off|fires|fired|pops|popped|bursts|burst)\b/gi,
  /\b(?:points?|pointed|raises?|raised|lifts?|lifted|aims?|aimed|holds? up|held up)\s+(?:his|her|my|their|the|a|your)\s+(?:phone|camera)\b/gi,
];
const photoNegation=/\b(?:don['’]?t|do not|doesn['’]?t|does not|didn['’]?t|did not|never|no|won['’]?t|will not|can['’]?t|cannot|stop|without|refuses? to|instead of)\b[^.!?\n]{0,25}$/i;
export function takesPhoto(text){
  const t=String(text||"");
  for(const re of photoActions){
    for(const m of t.matchAll(re))if(!photoNegation.test(t.slice(Math.max(0,m.index-40),m.index)))return true;
  }
  return false;
}
// Unlike main, "don't send a photo" does not count as asking.
function asksForPhoto(text){
  const t=String(text||"");
  for(const m of t.matchAll(new RegExp(photoWords.source,"gi")))if(!photoNegation.test(t.slice(Math.max(0,m.index-40),m.index)))return true;
  return false;
}
export function photoCue(turns){
  const rows=Array.isArray(turns)?turns:[];
  const latest=rows.at(-1);
  let at=-1;
  for(let i=rows.length-1;i>=0;i--)if(rows[i]?.role==="user"){at=i;break;}
  const user=at>=0&&at>=rows.length-3?String(rows[at].content||""):"";
  return {asked:asksForPhoto(user),taken:takesPhoto(latest?.role==="user"?"":latest?.content)||takesPhoto(user)};
}
