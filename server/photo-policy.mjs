import {parse,hasHandyTag} from "./api.mjs";
import {photoCue,mentionsMinor} from "./adult-rules.mjs";

const roles=new Set(["assistant","character","model","narrator","user"]);

// Like the browser client, keep device controls out of the story. Never edit
// the saved turn: delivery and multi-frame jobs compare the original text.
export function storyTurn(turn){
  if(!hasHandyTag(turn))return turn;
  const content=String(turn.content).replace(/<(?:handy\b|pics\s*=)(?:[^>"']|"[^"]*"|'[^']*')*>(?:\s*<\/handy>)?/gi,"")
    .replace(/[ \t]{2,}/g," ").trim();
  return content?{...turn,content}:null;
}

// Use the same boundaries for recognition, cadence and the writer. An earlier
// Chroma delivery ends a request. Only its presence and known cast are useful.
export function planningTurns(turns,includeReply){
  const rows=[];
  for(const turn of turns){
    const extra=parse(turn.extra)||{};
    if(!roles.has(turn.role)||extra.hiddenFromAI||extra.hiddenFromAICharacterIds?.length)continue;
    const hasPicture=Array.isArray(extra.attachments)&&extra.attachments.some(a=>a?.type==="image"||a?.type==="video");
    const marker=extra.chromaLikeness&&!(includeReply&&includeReply===turn.id);
    if(marker&&!hasPicture)continue;
    const clean=marker?{role:turn.role,content:""}:storyTurn(turn);
    if(!clean&&!hasPicture)continue;
    rows.push({role:turn.role,characterId:clean?.characterId,content:String(clean?.content||""),
      hasPicture:hasPicture||undefined,pictured:hasPicture&&!extra.likenessLocked&&Array.isArray(extra.likenessCast)?extra.likenessCast:undefined});
  }
  return rows;
}

export const pseudoSpeaker=/^(user|you|me|narrator|assistant|system|player|note|ooc|scene|setting|time|location|mood|outfit|status|image|photo|stranger|someone|man|woman|girl|boy|bartender|driver|guard|everyone|the|waiter|waitress)$/i;
// Count a speaker only once per reply. Keep card attribution, including when
// several independent cards are in the chat. Missing IDs are ambiguous then.
export function speakerEvidence(turns,roots){
  const counts=new Map(),seen=new Set();
  for(const turn of turns.slice(-16)){
    if(!turn.id||seen.has(turn.id)||turn.role==="user")continue;
    const [row]=planningTurns([turn]);
    const host=row?.characterId||(!turn.characterId&&roots.length===1?roots[0]:null);
    if(!row||!roots.includes(host))continue;
    seen.add(turn.id);
    const labels=new Set();
    for(const m of row.content.slice(0,6000).matchAll(/^[ \t*_]*(\p{Lu}[\p{L}’'-]+(?: \p{Lu}[\p{L}’'-]+)?)[*_]*[ \t]*:[*_ \t]*\S/gmu)){
      const name=m[1],key=name.split(" ")[0].toLowerCase();
      if(name.length>60||pseudoSpeaker.test(key)||labels.has(key))continue;
      labels.add(key);
      const id=JSON.stringify([host,key]);
      if(!counts.has(id)&&counts.size<32)counts.set(id,{host,name,replies:0});
      if(counts.has(id))counts.get(id).replies++;
    }
  }
  return [...counts.values()];
}

// A narration cue is a named actor doing or saying something. Merely
// appearing in a list, a quoted message, or someone's recollection is weak.
const actor="(\\p{Lu}[\\p{L}’'-]{1,39})";
const spoken=/(?:(?:ask|answer|whisper|call|shout|murmur|add|remark|exclaim|suggest)(?:s|ed)?|(?:say|tell|speak|agree|joke|reply)s?|said|repli(?:es|ed)|told|spoke|agreed|joked)/.source;
const movement=[
  /(?:laugh|lean|turn|walk|look|join|lift|offer|point|hand|open|pick|follow|enter|pull|push|help|snap|pour|wink|roll|tilt|greet|sigh)(?:s|ed|ing)?/,
  /(?:smil|wav|gestur|glanc|clos|arriv|rais|giggl|pos|danc|mov)(?:e|es|ed|ing)/,
  /(?:nod|grin|shrug|step|grab|hug)(?:s)?|nodded|grinned|shrugged|stepped|grabbed|hugged/,
  /(?:stand|sit|hold|run|bring|take|send|wear)s?|(?:reach|watch|brush)(?:es|ed|ing)?/
].map(re=>re.source).join("|");
const acting=new RegExp("(?<![\\p{L}\\p{N}])"+actor+"(?:[ \\t]+(?:and|&)[ \\t]+"+actor+")?[ \\t]+(?:(?:both|also|then|quietly|softly|slowly|quickly|just|is|are|was|were)[ \\t]+){0,2}(?:"+spoken+"|"+movement+"|sat|stood|took|held|ran|sent|brought)\\b","gu");
const attribution=new RegExp("\\b"+spoken+"[ \\t]+"+actor+"(?=[.,!?; \\n]|$)","gu");
export function narrativeEvidence(turns,roots){
  const counts=new Map(),seen=new Set();
  for(const turn of turns.slice(-16)){
    if(!turn.id||turn.role==="user"||seen.has(turn.id))continue;
    const [row]=planningTurns([turn]);
    const host=row?.characterId||(!turn.characterId&&roots.length===1?roots[0]:null);
    if(!row||!roots.includes(host))continue;
    seen.add(turn.id);
    const text=row.content.slice(0,6000).replace(/^[ \t]*>.*$/gm,"")
      .replace(/"[^"\n]*"|“[^”\n]*”/g," ").replace(/[*_]/g,"");
    if(mentionsMinor(text))continue;
    const names=new Set();
    for(const m of text.matchAll(acting)){
      names.add(m[1]);if(m[2])names.add(m[2]);
    }
    for(const m of text.matchAll(attribution))names.add(m[1]);
    for(const name of names){
      const key=name.toLowerCase();
      if(pseudoSpeaker.test(key)||/^(?:then|she|he|they|we|both|i|one|two|someone|her|him|it)$/.test(key))continue;
      const id=JSON.stringify([host,key]);
      if(!counts.has(id)&&counts.size<32)counts.set(id,{host,name,replies:0});
      if(counts.has(id))counts.get(id).replies++;
    }
  }
  return [...counts.values()].filter(x=>x.replies>=2);
}

const picture=/\b(?:photos?|pictures?|pics?|selfies?|snapshots?|photographs?|polaroids?|images?|nudes?)\b|📸|📷/i;
const send=/\b(?:send|sent|sends|sending|share|shares|shared|sharing|uploads?|uploaded|attache[sd]|attach|posting|posts?|posted)\b/i;
const visual=/\b(?:show me|let me see|(?:can|could|may) i see|(?:want|love|like) to see)\s+(?:(?:a |the |your |that |this |those |my |new |current |whole ){0,3}(?:outfit|look|dress|shirt|suit|costume|jacket|hair|haircut|face|smile|friend|roommate|you|both of you|two of you)|what (?:you|she|they)(?:['’]re|['’]s| are| is)? (?:wearing|look|looks)|how (?:it|that|this|you) looks?)\b/i;
const offer=/\b(?:want to see|wanna see|like to see|let me show you) (?:my|our|the|how|what)\b/i;
const appearance=/\b(?:what (?:do you|does (?:she|he)) look like|how (?:do you|does (?:she|he)) look in|show me (?:yourself|how you look))\b/i;
const impliedSend=/\b(?:sends?|texts?|shares?) (?:it to you|you (?:one|it))\b/i;
const receipt=/\b(?:(?:i|we|you) (?:already )?(?:got|received|saw|loved)|did you (?:get|receive|see)|have you (?:received|seen)) (?:my|the|your|that|those|these|our) (?:photos?|pictures?|pics?|selfies?)\b/i;
const tutorial=/\bhow (?:do|can|would) (?:i|you|we) (?:take|record|film|snap|send|share)\b/i;
const reaction=/\b(?:love[ds]?|like[ds]?|thanks? for|thank you for|nice|great|beautiful|cute|amazing)\s+(?:(?:the|that|those|your|these|this|last)\s+){0,2}(?:photos?|pictures?|pics?|selfies?|shots?)\b/i;
const negative=/\b(?:no(?! (?:problem|worries|trouble))|never|without|stop|cancel|not|don['’]?t|didn['’]?t|won['’]?t|can['’]?t(?! wait)|cannot(?! wait)|couldn['’]?t|refuses? to)\b[^.!?,\n]{0,45}\b(?:send|show|take|snap|share|pose|posing|photos?|pictures?|pics?|selfies?|images?|camera|shutter)\b/i;
const later=/\b(?:maybe later|not (?:now|yet|today)|another time|no thanks|no way)\b|\b(?:i['’]ll|will|can|let['’]s|maybe)\b[^.!?\n]{0,70}\b(?:later|tomorrow|next week|some day|someday)\b/i;
const decline=/^(?:sorry[,! ]+)?(?:no|nope|i (?:can['’]?t|won['’]?t|cannot)|not now|maybe later)[.! ]*$|\b(?:i['’]d rather not|i (?:can['’]?t|won['’]?t|cannot)(?: right now)?[.! ]*$)/i;
const action=/\b(?:pos(?:e|es|ing|ed)|smil(?:e|es|ing|ed))\b[^.!?\n]{0,36}\b(?:lens|camera|phone)\b|\*\s*(?:click|snap|flash|shutter click|ch-?click)\s*[!.]*\s*\*/i;
const accept=/^(?:yes|yeah|yep|sure|okay|ok|go (?:on|ahead)|please|do it|i['’]d love (?:one|to see (?:it|that)))(?:,? please)?[.!?]*$/i;
const follow=/^(?:(?:can|could|would) you |please )?(?:send me|show me|let me see|can i see)(?: (?:one|it|that|them|those))?(?: please)?[.!?]*$/i;
const pair=/^(?:both|the two) of you(?: (?:together|this time|please))?[.!?]*$/i;
const direct=/\b(?:send|show|give|take|make|share|let me see|i (?:want|need)|(?:can|could|may) i (?:get|have|see)|another|one more)\b[^.!?\n]{0,50}\b(?:photos?|pictures?|pics?|selfies?|snapshots?|photographs?|polaroids?|nudes?|snaps?)\b/i;
const standalone=/^(?:please )?(?:(?:\d|two|three|four|a|one) )?(?:photos?|pictures?|pics?|selfies?|nudes?)(?:,? please)?[.!?]*$/i;
const visualShot=/\b(?:snaps?|shots?|clips?|videos?) (?:of (?:me|you|us|her|him|them)|from (?:the|your|my))\b|\b(?:close|wide|full[ -]body|portrait|head|group) shots?\b/i;

// A cue can justify checking with the writer without treating it as a
// confirmed request. Only a clear request or camera action gets an insisting retry.
function evidence(rows,lastPicture){
  const latest=rows.at(-1);
  const answer=latest?.role==="user"?"":latest?.content.trim()||"";
  // A user's own attachment can accompany a fresh request. Only a
  // subsequent delivery closes that request.
  const start=Math.max(lastPicture+(rows[lastPicture]?.role==="user"?0:1),rows.length-3,0);
  const exchange=rows.slice(start);
  const index=rows.findLastIndex(t=>t.role==="user");
  const recent=index>=start;
  const line=recent?rows[index].content.trim():"";
  const prior=recent?rows[index-1]:null;
  const before=prior?.content||"";
  const cue=photoCue(exchange);
  const related=prior?.hasPicture||picture.test(before)||offer.test(before);
  const follows=related&&!negative.test(before)&&!later.test(before)&&
    (follow.test(line)||pair.test(line)||(!prior?.hasPicture&&accept.test(line)));
  const request=direct.test(line)||standalone.test(line);
  const implied=visual.test(line)||appearance.test(line)||follows||
    (impliedSend.test(answer)&&/\b(?:see|show|look|send|wearing|view)\b/i.test(line));
  if(negative.test(line)||negative.test(answer))return "declined";
  if((request||implied||cue.taken||picture.test(line)||picture.test(answer))&&
    (later.test(line)||later.test(answer)||decline.test(answer)))return "declined";
  if(receipt.test(line)||tutorial.test(line)){
    return picture.test(answer)||action.test(answer)?"context":"none";
  }
  if(cue.taken||request)return "requested";
  if(implied||action.test(answer)||action.test(line))return "context";
  if(send.test(answer)&&/\b(?:snaps?|shots?|clips?|videos?)\b/i.test(answer))return "context";
  if((picture.test(answer)&&!reaction.test(answer))||(picture.test(line)&&!reaction.test(line)))return "context";
  if(visualShot.test(line)||visualShot.test(answer)||(cue.asked&&/\b(?:snap|camera|polaroid)\b/i.test(line)))return "context";
  return "none";
}

export function photoPolicy(turns,mode,config,reviewAll=false){
  const story=mode!=="conversation";
  const level=story?(config.story||"moments"):(config.initiative||"off");
  const rows=planningTurns(turns);
  const last=rows.findLastIndex(t=>t.hasPicture);
  const cue=evidence(rows,last);
  const gap=story?({often:2,moments:3})[level]:({often:3,sometimes:6})[level];
  const due=Number.isInteger(gap)&&(last<0||rows.slice(last+1).filter(t=>t.role!=="user").length>=gap);
  const asked=cue==="requested", contextual=cue==="context";
  const enabled=!(story&&level==="off")&&cue!=="declined";
  const review=reviewAll&&enabled&&!asked&&!contextual&&!due;
  return {eligible:enabled&&(asked||contextual||due||review),review,asked:enabled&&asked,contextual:enabled&&contextual,
    initiative:enabled&&due?level:"off"};
}
export function photoRequested(turns){
  return photoPolicy(turns,"conversation",{}).eligible;
}
export function automaticEligible(turns,mode,config){
  return photoPolicy(turns,mode,config).eligible;
}

export function photoInstructions({initiative,contextual,review},mode){
  const story=mode!=="conversation";
  const opportunities=story?{
    moments:"Also illustrate a key story moment such as an arrival, outfit reveal, first kiss or dramatic turn.",
    often:"Also illustrate vivid story beats such as a new location, a change of appearance or a dramatic interaction."
  }:{
    sometimes:"An unsolicited photo can fit an especially flirtatious or emotionally charged exchange.",
    often:"An unsolicited photo can fit a natural opportunity to show off an outfit, a place or a playful moment."
  };
  return [
    story?"Judge the latest story beat, including narrator actions.":"Treat the exchange as dialogue.",
    "Use the last user turn and subsequent replies. Resolve pronouns and short answers from context. A reply with hasPicture already has an image or video. A user attachment can accompany a new request. Never repeat a fulfilled request.",
    "A request to see a friend shows the friend alone. Both of you refers to the two known people being discussed.",
    review?"Check the meaning of the exchange even without obvious photo words. If picture:true, also return photoEvent with exactly one value: requested, accepted, offered, taken or sent. Only count an actual current photo event. If unsure return picture:false.":"",
    contextual?"Check whether the exchange actually requests, accepts, takes, offers or sends a photo now. An implied request can count without the word photo. Decline ambiguous cues.":"",
    opportunities[initiative]||"Only picture a current request or a photo being offered, taken or sent now. No unsolicited picture.",
    "For picture:true include unprompted (boolean). Set it true only for an unsolicited picture. A requested, offered, taken or sent photo is not unsolicited."
  ].filter(Boolean).join(" ");
}
