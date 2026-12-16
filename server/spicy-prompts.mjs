// Shared by the native worker and Marinara's single-script client.
// Run node scripts/sync-spicy-prompts.mjs after changing this module.
export function spicyEditProfile(model) {
  switch (model) {
    case "bytedance/seedream-5.0-pro/edit":
      return {kind:"pro", refs:10, limit:5000, label:"Seedream 5.0 Pro · source, target, edit and retained details",
        writer:"Locate the subject and describe the exact edit in ordinary sentences. For a local edit, name the item and its position. For a new setting, give one light direction and camera position. Omit identity descriptions and image numbers."};
    case "bytedance/seedream-5.5/edit":
      return {kind:"five", refs:10, limit:5000, label:"Seedream 5.5 · requested result with separate reference roles",
        writer:"Lead with the requested result. Name each person with their own action and clothing. For two people give distinct positions. Describe the shared setting, light and framing once. Omit identity descriptions and image numbers."};
    case "alibaba/qwen-image-spicy-edit/edit":
      // Local brevity target, not a published API limit.
      return {kind:"qwen", refs:1, limit:800, label:"Qwen Image Edit Spicy · one source, change then preserve",
        writer:"Use one concise edit instruction for one person. Put the main change first, including the visible clothing details when relevant. Only describe pose, framing, background or light if changing them. Omit reference numbers and camera boilerplate."};
    default: return null;
  }
}

export function spicyLocalEdit(scene) {
  return /^(?:please )?(?:change|replace|remove|add|recolor|adjust|swap|make|turn|move|update|switch)\b/i.test(String(scene).trim());
}

export function spicyWardrobeChange(scene) {
  // Look at the object of the edit. A lighting change followed by "keep
  // the blue coat" should retain the approved coat and its reference.
  const garment=/\b(?:wardrobe|outfit|dress|shirt|jacket|coat|raincoat|pants|sweater|jeans|skirt|boots|shoes|clothes|clothing|uniform|hat|scarf|trousers|blouse|suit|hoodie|sneakers|belt|cardigan|shorts|blazer)\b/i;
  return String(scene||"").split(/[.!?;\n]/).some(clause=>{
    const edit=clause.match(/\b(?:change|replace|remove|add|recolor|adjust|swap|make|turn|move|update|switch|put on|wear|dress (?=the subject|him|her|them|\w+ in))\b/i);
    if(!edit||/\b(?:do not|don't|never)\s*$/i.test(clause.slice(0,edit.index)))return false;
    const target=clause.slice(edit.index).split(/\b(?:keep|keeping|retain|retaining|preserve|preserving|leave|leaving|without changing)\b/i)[0];
    return garment.test(target)&&!/^wear (?:the |their |his |her )?same\b/i.test(target);
  });
}

export function spicyEditPrompt({model,scene,people,angles=0,garments=[],continuing=false,local=false,anchor="",limit=Infinity}) {
  const spec=spicyEditProfile(model);
  local=local||spicyLocalEdit(scene);
  if(!spec)throw Error("Unknown SpicyAPI editor.");
  const qwen=spec.kind==="qwen",pair=people.length===2;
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
    for(let i=0;i<angles;i++)roles.push("Image "+(people.length+i+1)+" is another angle of the same person in Image 1.");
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
  const keep=qwen?"Preserve identity. Keep face, hair, build, pose, framing, setting and light except for the requested change.":
    (pair?"Keep both identities distinct, each with their own face, hair and build.":
     local?"Preserve the subject's identity.":"Keep the same face, hair, build and identifying marks.")+
    (continuing?" Continue Image 1's moment, setting, light and clothing except where changed.":
     local&&!pair?" Preserve all other details of Image 1.":
     " Use the requested pose, framing and setting. Match perspective and lighting across the whole frame.");
  const task=continuing?"Continue the same moment. ":qwen||local&&!pair?"":
    pair?"Place both people together in one photograph. ":"Photograph the same person in this scene. ";
  const render=(body,notes)=>{
    const change=task+body+(/[^.!?]$/.test(body)?".":"");
    const sources=roles.join(" ");
    return [spec.kind==="pro"?sources:change,spec.kind==="pro"?change:sources,camera,
      ...notes,keep,anchor].filter(Boolean).join(qwen?" ":"\n");
  };
  const budget=Math.floor(Math.min(spec.limit,limit));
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
