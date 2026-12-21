// Shared by the native worker and Marinara's single-script client.
// Run node scripts/sync-spicy-prompts.mjs after changing this module.
// Per-model limits and budgets. limit: SpicyAPI's hard prompt limit. budget: how long the
// whole prompt should be (ByteDance recommends Seedream prompts under 600 English words,
// past which "the model drops detail"; BFL calls 80–300+ words "long" for FLUX.2 and says
// it weighs earlier words more). scene: how long the writer's scene may be.
// The writer hints ask for the concrete things that keep anatomy right in an edit: where
// each hand is and what it touches, which limbs are visible, body orientation, framing,
// camera height and distance, and the light. Vague quality words give these models nothing to draw.
const anatomyBrief="State body orientation, which limbs are visible and where each hand is and what it touches; give the shot size (close-up, waist-up, full body), camera height and distance, and one named light source with its direction; name each garment's fabric and colour.";
export function spicyEditProfile(model) {
  switch (model) {
    case "bytedance/seedream-5.0-pro/edit":
      return {kind:"pro", refs:10, limit:5000, budget:3300, scene:1400, label:"Seedream 5.0 Pro · source, target, edit and retained details, then look and limits",
        writer:"Locate the subject and describe the exact edit in short, concrete sentences. For a local edit, name the item and its position. For a new setting or pose, describe the finished photo: "+anatomyBrief+" Omit identity descriptions and image numbers."};
    case "bytedance/seedream-5.5/edit":
      return {kind:"five", refs:10, limit:5000, budget:3300, scene:1400, label:"Seedream 5.5 · requested result with separate reference roles, then look and limits",
        writer:"Lead with the requested result in short, concrete sentences. Name each person with their own action and clothing; for two people give distinct positions and keep their limbs apart. "+anatomyBrief+" Describe the shared setting once. Omit identity descriptions and image numbers."};
    case "black-forest-labs/flux-2-pro/edit":
    case "black-forest-labs/flux-2-dev/edit":
      // SpicyAPI: three source images, 5,000 characters, no negative prompt.
      // Tighter budget (1800) keeps subject and action inside FLUX.2's high-weight early token window.
      return {kind:"flux", refs:3, limit:5000, budget:1800, scene:1200, label:"FLUX.2 · subject and action first, then setting, camera and look, all in positive terms",
        writer:"Write natural sentences, most important first: who is shown and what they are doing, then the outfit, the place, the light and the camera. "+anatomyBrief+" Describe only what should be visible: this model has no negative prompt, so say \"sharp focus\" rather than \"no blur\". Omit identity descriptions and image numbers."};
    case "alibaba/qwen-image-spicy-edit/edit":
      // Local brevity target, not a published API limit.
      return {kind:"qwen", refs:1, limit:800, budget:800, scene:450, label:"Qwen Image Edit Spicy · one source, change then preserve",
        writer:"Use one concise edit instruction for one person. Put the main change first, including the visible clothing details when relevant. Only describe pose, framing, background or light if changing them. Omit reference numbers and camera boilerplate."};
    default: return null;
  }
}

// What a finished photo should look like, written as things a camera sees, and the limits
// these models need written in (none of them has a negative-prompt input). Seedream reads a
// leave-out list; FLUX.2 asks for positive wording only. Pairs name both people's anatomy.
export function spicyQuality(kind,count=1,scene=""){
  // Qwen reads about 800 characters: its room goes to the change and the keep list.
  if(kind==="qwen")return {look:"",limits:""};
  const people=count===2?"exactly two people, each with":"exactly one person with";
  const look="Photorealistic photograph: natural skin texture with visible pores and soft natural shadows, individual hair strands, real fabric weave and folds"+
    (/\b(?:\d{2,3} ?mm|lens|f\/\d|shot on|camera|selfie|phone|close-up|waist-up|full[- ]body|wide shot)\b/i.test(scene)?"":", eye-level natural perspective")+", sharp focus on the face.";
  const limits=kind==="flux"
    ?"Natural, correct anatomy: "+people+" one head, two arms, two legs and five separate fingers on each visible hand; hands rest naturally against clearly separate objects. A clean photograph showing only the people described."
    :"Correct anatomy: "+people+" one head, two arms, two legs and five fingers on each visible hand; hands rest naturally and never merge with objects or clothing. Leave out text, captions, watermarks, logos, borders, extra limbs, duplicated body parts and anyone not described.";
  return {look,limits};
}

export function spicyLocalEdit(scene) {
  return /^(?:please )?(?:change|replace|remove|add|recolor|adjust|swap|make|turn|move|update|switch)\b/i.test(String(scene).trim());
}

export function spicyWardrobeChange(scene) {
  // Look at the object of the edit. A lighting change followed by "keep
  // the blue coat" should retain the approved coat and its reference.
  const garment=/\b(?:wardrobe|outfit|dress|shirt|t-?shirt|tee|jacket|coat|raincoat|pants|sweater|jeans|skirt|boots|shoes|heels|sandals|clothes|clothing|uniform|hat|scarf|trousers|blouse|suit|hoodie|sneakers|belt|cardigan|shorts|blazer|lingerie|bikini|swimsuit|tank top|crop top|bodysuit|robe|pajamas|leggings|stockings|tights|bra|panties)\b/i;
  return String(scene||"").split(/[.!?;\n]/).some(clause=>{
    const edit=clause.match(/\b(?:change|replace|remove|add|recolor|adjust|swap|make|turn|move|update|switch|put on|wear|dress (?=the subject|him|her|them|\w+ in))\b/i);
    if(!edit||/\b(?:do not|don't|never)\s*$/i.test(clause.slice(0,edit.index)))return false;
    const target=clause.slice(edit.index).split(/\b(?:keep|keeping|retain|retaining|preserve|preserving|leave|leaving|without changing)\b/i)[0];
    return garment.test(target)&&!/^wear (?:the |their |his |her )?same\b/i.test(target);
  });
}

// follow: the last angle image is an earlier photo to continue from ("Another 📸"), not a
// view for identity.
export function spicyEditPrompt({model,scene,people,angles=0,garments=[],continuing=false,local=false,follow=false,anchor="",limit=Infinity}) {
  const spec=spicyEditProfile(model);
  local=local||spicyLocalEdit(scene);
  if(!spec)throw Error("Unknown SpicyAPI editor.");
  const qwen=spec.kind==="qwen",flux=spec.kind==="flux",seedream=spec.kind==="pro"||spec.kind==="five",pair=people.length===2;
  const images=people.length+angles+garments.filter(g=>g.photo).length;
  if(![1,2].includes(people.length)||images>spec.refs||angles<0||pair&&angles)
    throw Error("Reference layout does not fit this editor.");
  const compact=text=>String(text||"").replace(/\s+/g," ").trim();
  const cut=(text,n)=>{
    const s=compact(text);
    if(s.length<=n)return s;
    const head=s.slice(0,n).replace(/[\uD800-\uDBFF]$/,"");
    const words=head.replace(/\s+\S*$/,"").replace(/[\s,;:.-]+$/,"");
    return words.length>=n/2?words:head;
  };
  const names=people.map((p,i)=>cut(p.name,48)||"person "+(i+1));
  if(pair&&names[0]===names[1])names.forEach((n,i)=>names[i]=n+" ("+(i+1)+")");
  const roles=[],details=[],focus=[];
  if(!qwen){
    people.forEach((p,i)=>roles.push("Image "+(i+1)+" supplies "+(pair?names[i]+"'s":"the subject's")+" identity."));
    for(let i=0;i<angles;i++)roles.push(follow&&i===angles-1
      ?"Image "+(people.length+i+1)+" is the previous photo: continue its place, light and outfit; identity comes from Image 1."
      :"Image "+(people.length+i+1)+" is another angle of the same person in Image 1.");
  }
  let ref=people.length+angles;
  for(const g of garments){
    if(!people[g.index])throw Error("Missing outfit owner.");
    const owner=pair?names[g.index]:"the subject";
    if(g.photo)roles.push("Image "+(++ref)+" supplies only "+owner+"'s garments and accessories. Match their cut, material and colors.");
    const corrections=(g.corrections||[]).slice(0,3).map(compact).filter(Boolean);
    if(corrections.length)focus.push([pair?owner+" — Preserve ":"Preserve ",corrections.join(", ")]);
    const clothing=[g.description,...(corrections.length?[]:(g.notes||[]).slice(0,3))].map(compact).filter(s=>s&&!compact(scene).toLowerCase().includes(s.toLowerCase()));
    if(clothing.length)details.push([pair?"Match "+owner+"'s outfit — ":"Match the outfit — ",clothing.join(", ")]);
  }
  for(const [i,p] of people.entries()){
    const [base,learned]=compact(p.traits).split(/Match (?:these details of the reference especially closely|reference details):\s*/i);
    const prefix=pair?names[i]+" — ":"";
    const emphasis=compact(learned||p.focus?.join(", ")).replace(/[.]+$/,"");
    if(emphasis)focus.push([prefix+"Match ",emphasis]);
    if(base.trim()&&!compact(scene).toLowerCase().includes(base.toLowerCase()))details.push([prefix+"Retain ",base.trim()]);
  }
  const target=compact(scene);
  if(!target)throw Error("Enter a visible change for the edit.");
  const pov=target.search(/\bfirst-person (?:pov|point-of-view)\b/i);
  const main=pov>0?target.slice(0,pov).trim():target;
  const camera=pov>0?cut(target.slice(pov),100):"";
  const wardrobeSwap=seedream&&!garments.length&&!continuing&&spicyWardrobeChange(main);
  let keep=qwen?"Preserve identity. Keep face, hair, build, pose, framing, setting and light except for the requested change.":
    (pair?"Keep both identities distinct, each with their own face, hair and build.":
     local?"Preserve the subject's identity.":"Keep the same face, hair, build and identifying marks.")+
    (continuing?" Continue Image 1's moment, setting, light and clothing except where changed.":
     local&&!pair?" Preserve all other details of Image 1.":
     flux?" Render the requested pose, outfit, framing, setting and lighting from the scene description. Match perspective and lighting across the whole frame.":
     " Use the requested pose, framing and setting. Match perspective and lighting across the whole frame.");
  const task=continuing?"Continue the same moment. ":qwen||local&&!pair?"":
    pair?"Place both people together in one photograph. ":
    wardrobeSwap?"Photograph the same person wearing the new outfit described below, replacing the clothing from Image 1. ":
    "Photograph the same person in this scene. ";
  // Order follows the guides: the change (sources first on Seedream 5.0 Pro), the camera,
  // how the photo looks, notes, what to keep, then limits and the adult anchor last.
  const quality=spicyQuality(spec.kind,people.length,target);
  let look=quality.look,limits=quality.limits;
  const render=(body,notes)=>{
    const change=task+body+(/[^.!?]$/.test(body)?".":"");
    const sources=roles.join(" ");
    return [spec.kind==="pro"?sources:change,spec.kind==="pro"?change:sources,camera,
      look,...notes,keep,limits,anchor].filter(Boolean).join(qwen?" ":"\n");
  };
  const budget=Math.floor(Math.min(spec.limit,spec.budget||Infinity,limit));
  // Under a tight limit, drop look, then limits, then compact keep before failing.
  // The change and the reference map never go.
  const shortKeep=pair?"Keep both identities distinct.":"Preserve identity.";
  for(const step of ["look","limits","keep"]){
    if(budget-render("",[]).length-1>=Math.min(main.length,48)+40)break;
    if(step==="look")look="";
    else if(step==="limits")limits="";
    else if(budget>=120&&keep.length>shortKeep.length)keep=shortKeep;
  }
  const space=budget-render("",[]).length-1;
  const minScene=Math.min(main.length,Math.max(48,Math.floor(space*0.53)));
  if(space<minScene)throw Error("Prompt limit too short for this edit and its reference roles.");
  // Preserve the change and the complete reference map. Share room across
  // both people's feedback before spending spare space on descriptive prose.
  let room=space-minScene;
  const notes=[];
  function allocate(items,cap){
    for(const [i,[prefix,value]] of items.entries()){
      const n=Math.min(cap,Math.floor(room/(items.length-i))-prefix.length-2);
      if(n<Math.min(value.length,12))continue;
      const note=prefix+cut(value,n).replace(/[.\s]+$/,"")+".";
      room-=note.length+1;
      notes.push(note);
    }
  }
  allocate(focus,qwen?95:240);
  allocate(details,qwen?135:500);
  const result=render(cut(main,minScene+room),notes);
  if(result.length>budget)throw Error("Edit prompt exceeds the model limit.");
  return result;
}
