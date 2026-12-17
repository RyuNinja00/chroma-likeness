// Picture rules shared with the browser release on main (extension.js: adultAnchor,
// minorWords/mentionsMinor, ageSwaps/adultWording, heatRule). Keep them in step.
// The writer pictures what the chat asks for at the user's chosen heat level; the
// one hard line is that nobody pictured is ever a minor.

export const adultAnchor="All people shown are adults.";

const minorWords=/\b(?:teen(?:age(?:d|r|rs)?|s)?|underage|under-age|preteen|pre-teen|pubescent|loli|shota|schoolgirls?|schoolboys?|child(?:ren|like|ish)?|kids?|middle[- ]school(?:er)?|high[- ]school(?:er)?|minors?)\b|\b(?:1[0-7]|[1-9])[- ]?(?:years?|yrs?)[- ]?old\b/i;
export const mentionsMinor=text=>minorWords.test(String(text||""));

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
