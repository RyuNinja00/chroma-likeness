import test from "node:test";
import assert from "node:assert/strict";
import {plan,profile} from "../providers.mjs";
import {sceneState,tracker,discover,wardrobeCommand,applyCommand,prepareLooks,rememberLooks} from "../context.mjs";
import {Worker} from "../worker.mjs";
import {Ledger} from "../ledger.mjs";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

const person={id:"p",name:"Ren",closet:[{key:"o1",title:"Rain",outfit:"Blue coat"}]};
const reply={id:"a",characterId:"p",role:"assistant",content:"Hello",createdAt:new Date(2000).toISOString()};
const user=content=>({role:"user",content,id:"u",createdAt:new Date(1500).toISOString()});
const enabled=async()=>true;
test("writer sees both ends of long replies, speaker and matched tracker only",async()=>{
 const api={request:async()=>({data:{messageId:"a",location:"Pier",private:"hidden"}})};
 const world=await tracker(api,{mode:"game"},reply,{});
 assert.equal(await tracker(api,{mode:"game"},{id:"b"},{}),undefined);
 const result=await plan({provider:"nanogpt"},[{...user("secret"),extra:{hiddenFromAICharacterIds:["p"]}},
  {...reply,content:"Start"+"x".repeat(8000)+"Final correction"}],[person],"game",null,async(_,o)=>{
    const body=JSON.parse(JSON.parse(o.body).messages[1].content);
    assert.equal(body.recent.length,1);assert.equal(body.recent[0].speaker,"Ren");
    assert.match(body.recent[0].content,/^Start.*Final correction$/);assert.equal(body.tracker.location,"Pier");
    assert.doesNotMatch(JSON.stringify(body),/secret|hidden/);
    return Response.json({choices:[{message:{content:'{"picture":false,"mood":{"level":7}}'}}]});
 },{},false,null,{capture:true,tracker:world});
 assert.equal(result.updates.mood.level,7);
});
test("tracker, exact wardrobe recognition and partial changes preserve unrelated people",()=>{
 const st=sceneState({outfits:{q:"Hat"}},[person],{}, {presentCharacters:[{name:"Ren",outfit:"blue coat"}]});
 assert.equal(st.outfitKeys.p,"o1");
 const next=sceneState(st,[person],{mood:{level:18},outfits:{p:"Blue coat and red scarf",q:"Lost"}});
 assert.equal(next.outfitKeys.p,undefined);assert.equal(next.outfits.q,"Hat");assert.equal(next.mood.level,10);
});
test("explicit save and wear operate on one speaker and never replace an item",async()=>{
 const map={},api={character:async()=>({id:"p",data:{extensions:{chromaLikenessCloset:map}}}),request:async(_,m,b)=>Object.assign(map,b.data.extensions.chromaLikenessCloset)};
 const cmd=text=>wardrobeCommand([user(text),reply]);
 const before={outfits:{p:"Grey coat"}};
 await applyCommand(api,cmd("Save this outfit as Winter"),[person],before,enabled);
 await applyCommand(api,cmd("Save this outfit as Winter"),[person],{outfits:{p:"New coat"}},enabled);
 assert.equal((await applyCommand(api,cmd("Wear winter"),[person],{},enabled)).outfits.p,"Grey coat");
 assert.equal(cmd("Do not wear winter"),undefined);
 assert.equal(await applyCommand(api,{action:"wear",title:"Winter"},[person,{id:"q"}],before,enabled),before);
});
test("main's wardrobe phrases: untitled saves, “wear your”, “please”",async()=>{
 const map={},api={character:async()=>({id:"p",data:{extensions:{chromaLikenessCloset:map}}}),request:async(_,m,b)=>Object.assign(map,b.data.extensions.chromaLikenessCloset)};
 const cmd=text=>wardrobeCommand([user(text),reply]);
 for(const text of ["Add this to your wardrobe","add that outfit to your closet!","Save this outfit please","Keep this look"])assert.deepEqual(cmd(text),{action:"save",title:"",speaker:reply.characterId},text);
 assert.equal(cmd("Wear your Winter outfit").title,"Winter");
 assert.equal(cmd("Save it as Date night please").title,"Date night");
 assert.equal(cmd("I like what you're wearing"),undefined);
 const state=await applyCommand(api,cmd("Add this to your wardrobe"),[person],{outfits:{p:"Red silk dress, black heels"}},enabled);
 const [key,item]=Object.entries(map)[0];
 assert.equal(item.title,"Red silk dress");assert.equal(item.outfit,"Red silk dress, black heels");assert.equal(state.outfitKeys.p,key);
 const again=await applyCommand(api,cmd("Add this to your wardrobe"),[person],{outfits:{p:"Red silk dress, black heels"}},enabled);
 assert.equal(Object.keys(map).length,1,"the same outfit is not saved twice");assert.equal(again.outfitKeys.p,key);
});
test("discovery requires distinct visible speaker labels, a valid host and no suppression",async()=>{
 const ext={},api={character:async()=>({data:{extensions:ext}}),request:async(_,m,b)=>Object.assign(ext,b.data.extensions)};
 const add=(rows,config={})=>discover(api,config,{id:"chat"},[person],rows,[{host:"p",name:"Tess"}],enabled);
 const a={...reply,content:"Tess: Hey"},b={...a,id:"b"};
 await add([a,a,{...b,extra:{hiddenFromAI:true}}]);await add([a,b],{friendSkip:["p/tess"]});
 assert.deepEqual(ext,{});await add([a,b]);assert.equal(Object.values(ext.chromaLikenessFriends)[0].name,"Tess");
});
test("balanced appearance block and stable imagined look invalidate on card changes",()=>{
 const p=profile({id:"p",data:{name:"Ren",description:"Appearance(Green eyes (bright))\nBackstory"}});
 assert.equal(p.appearance,"Green eyes (bright)");
 const s={config:{appearanceMode:"guess"}},a={...p};prepareLooks([a],s);
 Object.assign(s,rememberLooks([a],{p:"Dark hair"},s));const b={...p};prepareLooks([b],s);
 assert.equal(b.appearance,"Dark hair");
 const c={...p,appearance:"Updated"};prepareLooks([c],s);assert.ok(c.extract);
});
export async function fixture(run){
 const dir=await mkdtemp(join(tmpdir(),"worker-context-"));
 try{
  const ledger=new Ledger(dir);await ledger.init();
  const chat={id:"chat",mode:"conversation",characterIds:["p"]};
  const s={config:{},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",enabledAt:1000,revision:"r"}};
  const rows=[user("hello"),reply],deliveries=[];
  const api={extension:async()=>({id:"e"}),storage:async()=>s,patch:async(_,patch)=>Object.assign(s,patch),
    chats:async()=>[chat],chat:async()=>chat,turns:async()=>rows,character:async()=>({id:"p",name:"Ren"}),
    upload:async()=>({id:"g",url:"/api/gallery/file/chat/g.png"}),deliver:async(...args)=>deliveries.push(args)};
  const providers={validate:()=>({}),profile:()=>({...person,refs:[]}),image:async()=>({blob:new Blob(["x"]),model:"mock"})};
  const worker=new Worker(api,ledger,providers);
  await run({s,rows,providers,worker,deliveries,ledger,api,chat});
 }finally{await rm(dir,{recursive:true,force:true});}
}
test("opt-in memory can never turn a non-photo turn into an image",()=>fixture(async({worker,s,deliveries,providers})=>{
 s.config.serverMemory="on";
 providers.plan=async()=>({characterId:"p",prompt:"garden",updates:{location:"Park",mood:{level:4}}});
 await worker.tick();assert.equal(s["state/chat"].location,"Park");assert.equal(deliveries.length,0);
}));

import {syncScene,request} from "../continuity.mjs";
test("explicit Conversation sets understand polite requests and standalone counts only with opt-in",()=>{
 for(const [content,n] of [
  ["Can you please send me three photos at the pier?",3],
  ["PLEASE, send me 3 different pictures",3],
  ["Could I get two selfies?",2],
  ["Would you take a set of four photographs?",4],
  ["Send me   3 separate pics of you",3],
  ["Three photos, please!",3],["4 photos",4],
 ]){
  const rows=[user(content),reply];
  assert.equal(request(rows,null,true).total,n,content);
  assert.equal(request(rows,null,false).total,1,content);
 }
 for(const content of ["I took three photos","Three photos arrived today","Can you send me five photos?",
    "Don't send three photos","Please dont send me 3 pics","Send 3 pics? No, just one.",
    "Send 3 pictures instead of four? Cancel that.","Send me one picture of three photos",
    "Send me a photo. Then send me three photos.","Someone said ‘send me three photos’"]){
  assert.ok(!(request([user(content),reply],null,true).total>1),content);
 }
 assert.equal(request([user("hi"),{...reply,content:"I'll send three photos"}],null,true).total,1);
});
test("explicit set persists across restarts, changes framing and stops at requested count",()=>fixture(async({worker,s,rows,providers,ledger,api,deliveries})=>{
 s.config.serverSets="on";
 rows[0]=user("Send me three photos at the pier");
 const options=[];
 providers.plan=async(...args)=>{options.push(args[9]);return {characterId:"p",prompt:"Pier "+options.length,text:"Hi"};};
 await worker.tick();
 assert.equal(deliveries.length,1);
 const restarted=new Ledger(ledger.dir);await restarted.init();
 const w=new Worker(api,restarted,providers);
 await w.tick();await w.tick();await w.tick();
 assert.deepEqual(options.map(o=>o.frame.index),[1,2,3]);
 assert.equal(options[1].previousPhoto.scene,"Pier 1");
 assert.equal(deliveries.length,3);assert.equal(new Set(deliveries.map(d=>d[5])).size,3);
 assert.equal(restarted.usage().image,3);
}));
test("only explicit opt-in permits a set, later messages cancel remaining frames",()=>fixture(async({worker,s,rows,providers,deliveries})=>{
 rows[0]=user("Send two photos");
 assert.equal(request(rows,null,false).total,1);
 assert.equal(request([user("Do not send two photos"),reply],null,true).total,undefined);
 s.config.serverSets="on";providers.plan=async()=>({characterId:"p",prompt:"Garden"});
 await worker.tick();rows.push({...user("stop"),id:"later",createdAt:new Date(4000).toISOString()});
 await worker.tick();assert.equal(deliveries.length,1);
}));
test("follow-up keeps cast, photo text respects switch, mismatched cast stops before rendering",()=>fixture(async({worker,s,rows,providers,deliveries})=>{
 s.config.photoText="off";s["nativeFrame/chat"]={cast:["p"],scene:"In the park"};
 rows[0]=user("Another one please");
 providers.plan=async(...args)=>({characterId:"p",prompt:args[9].previousPhoto.scene,text:"Hello"});
 await worker.tick();assert.equal(deliveries[0][4],"In the park");assert.equal(deliveries[0][7],"");
 rows.push({...user("Different angle"),id:"again",createdAt:new Date(3000).toISOString()},{...reply,id:"next",createdAt:new Date(4000).toISOString()});
 providers.plan=async()=>({characterId:"q",prompt:"Different person"});
 await worker.tick();assert.equal(deliveries.length,1);
}));
test("only reciprocal in-scope scenes carry shared state, preserve home edits and return one verified photo",()=>fixture(async({s,chat,api,ledger,deliveries})=>{
 chat.metadata={activeSceneChatId:"scene"};chat.characterIds.push("q");
 const scene={id:"scene",mode:"roleplay",characterIds:["p","q"],metadata:{sceneOriginChatId:"chat",sceneStatus:"active"}};
 s["state/chat"]={outfits:{p:"Red coat",q:"Hat",z:"Private"},mood:{level:1}};
 const sync=(chats=[chat,scene])=>syncScene(api,{},s,chats,scene,ledger,enabled);
 await sync([scene]);assert.equal(s["state/scene"],undefined);
 await sync();assert.deepEqual(s["state/scene"].outfits,{p:"Red coat",q:"Hat"});
 s["state/scene"].outfits={p:"Blue coat",q:"New hat"};s["state/scene"].mood={level:4};
 s["state/chat"].outfits.q="Home hat";
 s.config.serverReturn="on";s["nativeFrame/scene"]={job:"j",cast:["p"]};
 await ledger.claim("j",{chat:"scene",galleryUrl:"url",galleryId:"g"});await ledger.mark("j","done");
 api.findMessage=async(_,check)=>check({extra:{chromaServerJob:"j",attachments:[{url:"url",galleryId:"g"}]}});
 scene.metadata.sceneStatus="concluded";delete chat.metadata.activeSceneChatId;
 await sync();await sync();
 assert.equal(s["state/chat"].outfits.q,"Home hat");assert.equal(s["state/chat"].outfits.p,"Blue coat");
 assert.equal(s["state/chat"].mood.level,4);assert.equal(deliveries.length,1);
}));
test("follow-ups recognise four photos and main's “More!”",()=>{
  const t=u=>[{id:"u",role:"user",content:u},{id:"r",role:"assistant",content:"Here you go"}];
  assert.equal(request(t("send me four photos"),null,true).total,4);
  for(const u of ["More!","more please","one more","more pics"])assert.equal(request(t(u),{cast:["p"]},true).follow,true,u);
  assert.deepEqual(request(t("no more"),{cast:["p"]},true),{});
});
test("Regenerate imagined appearance in the extension reaches the worker",()=>{
  const p={id:"p",name:"Pat",appearance:"Card text"};
  const s={config:{appearanceMode:"guess"},"nativeLook/guess/p":{fingerprint:"stale",text:"Old worker look"}};
  const a={...p};prepareLooks([a],s);assert.ok(a.extract,"no shared look yet");
  s["appearanceGuess/p"]={fingerprint:"x",text:"Freshly imagined: copper hair, freckles",at:Date.now()};
  const b={...p};prepareLooks([b],s);assert.equal(b.appearance,"Freshly imagined: copper hair, freckles");assert.equal(b.extract,undefined);
  Object.assign(s,rememberLooks([{...p,extract:{key:"nativeLook/guess/p",fingerprint:"f"}}],{p:"Newer worker look"},s));
  s["nativeLook/guess/p"].at=Date.now()+1000;
  const c={...p};prepareLooks([c],s);
  assert.equal(c.appearance,"Freshly imagined: copper hair, freckles","a stale-fingerprint worker look never beats the shared one");
  const e={...p};prepareLooks([e],{config:{appearanceMode:"guess"},"appearanceGuess/p":{text:"Shared look",at:1},"nativeLook/guess/p":{fingerprint:e.extract?.fingerprint,text:"x"}});
  const valid={...p};prepareLooks([valid],{config:{appearanceMode:"guess"}});
  const newer={...p};prepareLooks([newer],{config:{appearanceMode:"guess"},"appearanceGuess/p":{text:"Shared look",at:1},"nativeLook/guess/p":{fingerprint:valid.extract.fingerprint,text:"Newer worker look",at:5}});
  assert.equal(newer.appearance,"Newer worker look","a newer, valid worker look wins");
});

function linkedFixture(home,api,s) {
  home.metadata={activeSceneChatId:"scene"};
  const scene={id:"scene",mode:"roleplay",characterIds:'["p","guest"]',
    metadata:{sceneOriginChatId:home.id,sceneStatus:"active"}};
  const chats=[home,scene];
  api.chats=async()=>chats;
  api.chat=async id=>chats.find(c=>c.id===id);
  api.storage=async()=>structuredClone(s);
  s["state/chat"]={location:"Station",weather:"Rain",date:"Friday",time:"Dusk",activity:"Buying a ticket",
    outfits:{p:"Blue coat",visitor:"Hoodie"},outfitKeys:{p:"o1"},mood:{level:3},private:"Not shared"};
  const end=()=>{scene.metadata.sceneStatus="concluded";home.metadata={};};
  return {scene,chats,end};
}
test("scene details fill only gaps and return per field without erasing newer home edits",()=>fixture(async({s,chat,api,ledger})=>{
  const {scene,chats,end}=linkedFixture(chat,api,s);
  s["state/scene"]={location:"Platform",outfits:{guest:"Green shirt"}};
  const sync=()=>syncScene(api,{},structuredClone(s),chats,scene,ledger,enabled);
  await sync();
  assert.deepEqual(s["state/scene"],{location:"Platform",weather:"Rain",date:"Friday",time:"Dusk",
    activity:"Buying a ticket",outfits:{p:"Blue coat",guest:"Green shirt"},outfitKeys:{p:"o1"},mood:{level:3}});
  const stale=structuredClone(s);
  Object.assign(s["state/scene"],{location:"Harbour",weather:"Sunny",date:"Saturday",activity:"",time:"Noon"});
  Object.assign(s["state/chat"],{location:"Cafe",time:"Evening"});
  end();
  await syncScene(api,{},stale,chats,scene,ledger,enabled);
  assert.deepEqual(s["state/chat"],{location:"Cafe",time:"Evening",weather:"Sunny",date:"Saturday",activity:"",
    outfits:{p:"Blue coat",visitor:"Hoodie"},outfitKeys:{p:"o1"},mood:{level:3},private:"Not shared"});
  s["state/scene"].date="Sunday";
  await sync();
  assert.equal(s["state/chat"].date,"Saturday");
}));
test("first manual scene picture and first home picture both see the correct setting",()=>fixture(async({worker,chat,s,api,providers,ledger})=>{
  const {scene,end}=linkedFixture(chat,api,s);
  const seen=[];
  providers.plan=async(...args)=>{seen.push(args[6]);return {picture:false};};
  s["serverManual/scene"]={id:"first",revision:"r",kind:"scene",replyId:reply.id,scene:"On the platform",at:Date.now(),characterIds:["p"]};
  await worker.tick();
  assert.equal(seen[0].location,"Station");
  assert.equal(seen[0].outfitKeys.p,"o1");
  assert.equal(seen[0].private,undefined);
  end();
  s["state/scene"].location="Terminal";
  s["serverManual/chat"]={id:"next",revision:"r",kind:"scene",scene:"At the gate",at:Date.now(),characterIds:["p"]};
  const restarted=new Worker(api,ledger,providers);
  await restarted.tick();
  assert.equal(seen[1].location,"Terminal");
  assert.ok(s["nativeLink/scene"].returned);
  assert.equal(ledger.usage().image,0);
}));
test("one-off manual requests outside scope do not transfer state",()=>fixture(async({worker,chat,s,api,providers})=>{
  linkedFixture(chat,api,s);
  Object.assign(s.serverRuntime,{scope:"selected",chatIds:["chat"]});
  s["serverManual/scene"]={id:"once",once:true,revision:"r",kind:"scene",replyId:reply.id,scene:"Portrait",at:Date.now(),characterIds:["p"]};
  let memory;
  providers.plan=async(...args)=>{memory=args[6];return {picture:false};};
  await worker.tick();
  assert.equal(memory.location,undefined);
  assert.equal(s["nativeLink/scene"],undefined);
}));
test("old links, unshared casts and nonreciprocal scenes never import stale surroundings",()=>fixture(async({s,chat,api,ledger})=>{
  const {scene,chats,end}=linkedFixture(chat,api,s);
  const sync=()=>syncScene(api,{},structuredClone(s),chats,scene,ledger,enabled);
  chat.metadata={};await sync();assert.equal(s["state/scene"],undefined);
  chat.metadata.activeSceneChatId="scene";scene.characterIds=["guest"];
  await sync();assert.equal(s["state/scene"],undefined);
  scene.characterIds=["p"];await sync();
  delete s["nativeLink/scene"].setting;
  s["state/scene"].location="Harbour";
  s["state/scene"].outfits.p="Green coat";
  end();await sync();
  assert.equal(s["state/chat"].location,"Station");
  assert.equal(s["state/chat"].outfits.p,"Green coat");
}));
test("a later scene supersedes a pending older return",()=>fixture(async({s,chat,api,ledger})=>{
  const {scene,chats,end}=linkedFixture(chat,api,s);
  const sync=()=>syncScene(api,{},structuredClone(s),chats,scene,ledger,enabled);
  await sync();end();
  s["state/scene"].location="Old scene";
  s["nativeLink/later"]={origin:"chat",at:s["nativeLink/scene"].at+1,returned:Date.now()};
  await sync();
  assert.equal(s["state/chat"].location,"Station");
  assert.ok(s["nativeLink/scene"].superseded);
}));
test("manual corrections made during a writer call win without dropping independent changes",()=>fixture(async({worker,api,s,providers})=>{
  s.config.serverMemory="on";
  api.storage=async()=>structuredClone(s);
  s["state/chat"]={location:"Station",weather:"Rain"};
  providers.plan=async()=>{
    s["state/chat"].location="Cafe";
    return {picture:false,updates:{location:"Harbour",weather:"Clear"}};
  };
  await worker.tick();
  assert.equal(s["state/chat"].location,"Cafe");
  assert.equal(s["state/chat"].weather,"Clear");
}));

import {rememberOutfits} from "../character-memory.mjs";
test("outfit history is distinct, bounded and stays with each chat",()=>{
  let state={outfits:{p:"First",q:"Coat"},outfitKeys:{q:"o7"}};
  for(let i=0;i<10;i++)state=rememberOutfits(state,{...state,outfits:{...state.outfits,p:"Suit "+i}});
  assert.deepEqual(state.outfitHistory.map(h=>h.outfit),["Suit 8","Suit 7","Suit 6","Suit 5","Suit 4"]);
  state=rememberOutfits(state,{...state,outfits:{...state.outfits,p:"Suit 7",q:"Parka"}});
  assert.deepEqual(state.outfitHistory.filter(h=>h.person==="p").map(h=>h.outfit),["Suit 9","Suit 8","Suit 6","Suit 5","Suit 4"]);
  assert.equal(state.outfitHistory[0].person,"q");
  for(let i=0;i<25;i++){
    const id="other"+i;
    state=rememberOutfits({...state,outfits:{[id]:"Coat"}},{...state,outfits:{[id]:"Dress"}});
  }
  assert.equal(state.outfitHistory.length,12);
});
test("linked outfit preference is independent for a friend, both ways, and read fresh",()=>fixture(async({s,api,chat,ledger})=>{
  const {scene,chats,end}=linkedFixture(chat,api,s);
  const friend="p~friend~f1";
  const stale=structuredClone(s);
  s["characterMemory/p"]={carryOutfit:false};
  s["state/chat"].outfits[friend]="Green jumper";
  s["state/chat"].outfitHistory=[{person:friend,outfit:"Private"}];
  await syncScene(api,{},stale,chats,scene,ledger,enabled);
  assert.deepEqual(s["state/scene"].outfits,{[friend]:"Green jumper"});
  assert.deepEqual(s["state/scene"].outfitKeys,{});
  assert.equal(s["state/scene"].outfitHistory,undefined);
  assert.equal(s["state/scene"].weather,"Rain");
  end();
  s["state/scene"].outfits={p:"New coat",[friend]:"Dress"};
  s["characterMemory/"+friend]={carryOutfit:false};
  await syncScene(api,{},structuredClone(s),chats,scene,ledger,enabled);
  assert.equal(s["state/chat"].outfits.p,"Blue coat");
  assert.equal(s["state/chat"].outfits[friend],"Green jumper");
}));
test("pinned text overrides cached descriptions but never a main reference or group",()=>{
  const s={config:{appearanceMode:"guess"},"characterMemory/p":{appearance:"Copper hair"},"appearanceGuess/p":{text:"Old text"}};
  const p={id:"p",name:"Ren",appearance:"Short hair",explicitLook:true};
  const people=[{...p},{...p,refs:["ref"]},{...p,group:true}];
  prepareLooks(people,s);
  assert.deepEqual(people.map(x=>x.appearance),["Copper hair","Short hair","Short hair"]);
  assert.equal(people[0].extract,undefined);
  s["characterMemory/p"].appearance="x".repeat(601);
  const other={...p};prepareLooks([other],s);assert.equal(other.appearance,"Old text");
});
test("a worker photo records the prior outfit once and exposes the manager capability",()=>fixture(async({worker,s,rows,providers,deliveries})=>{
  s["state/chat"]={outfits:{p:"Old coat"}};
  rows[0]=user("Send me a photo");
  providers.plan=async()=>({characterId:"p",prompt:"Walk",updates:{outfits:{p:"New coat"}},outfits:{p:"New coat"}});
  await worker.tick();
  assert.equal(deliveries.length,1);
  assert.equal(s.serverWorkerStatus.characterMemory,1);
  assert.deepEqual(s["state/chat"].outfitHistory.map(h=>h.outfit),["Old coat"]);
  assert.equal(s["state/chat"].outfits.p,"New coat");
}));
for(const stage of ["plan","image"])test("outfit restored during "+stage+" survives photo delivery",()=>fixture(async({worker,s,rows,api,providers,deliveries})=>{
  api.storage=async()=>structuredClone(s);
  s["state/chat"]={outfits:{p:"Old coat"}};
  const restore=()=>{s["state/chat"]={outfits:{p:"Restored dress"},outfitKeys:{p:"o2"}};};
  rows[0]=user("Send me a photo");
  providers.plan=async()=>{if(stage==="plan")restore();return {characterId:"p",prompt:"Walk",updates:{outfits:{p:"New coat"}},outfits:{p:"New coat"}};};
  providers.image=async()=>{if(stage==="image")restore();return {blob:new Blob(["x"]),model:"mock"};};
  await worker.tick();
  assert.equal(deliveries.length,1);
  assert.equal(s["state/chat"].outfits.p,"Restored dress");
  assert.equal(s["state/chat"].outfitKeys.p,"o2");
}));

test("a suggested prompt retry records the model and consumes a second image reservation",()=>fixture(async({worker,rows,providers,ledger,deliveries})=>{
  rows[0]=user("Send me a photo");
  providers.plan=async()=>({characterId:"p",prompt:"Walk"});
  providers.image=async cfg=>{
    assert.equal(await cfg.onImageRetry({reason:"suggested prompt",model:"suggested-editor"}),true);
    return {blob:new Blob(["x"]),model:"suggested-editor"};
  };
  await worker.tick();
  assert.equal(deliveries.length,1);
  assert.equal(ledger.usage().image,2);
  assert.equal(Object.values(ledger.state.jobs)[0].imageRecovery,"suggested prompt → suggested-editor");
}));

test("temporary collection is optional, reuses the memory check and never posts",async()=>{
 for(const on of [false,true]){
  await fixture(async({worker,s,api,deliveries,providers,ledger})=>{
    s.config.serverMemory="on";
    if(on)s.config.serverCollect="on";
    const map={};
    api.character=async()=>({id:"p",data:{extensions:{chromaLikenessCloset:map}}});
    api.request=async(_,method,body)=>{
      assert.equal(method,"PATCH");
      Object.assign(map,body.data.extensions.chromaLikenessCloset);
    };
    providers.plan=async()=>({picture:false,updates:{outfits:{p:"Green linen jacket"}}});
    await worker.tick();
    assert.equal(Object.keys(map).length,on?1:0);
    if(on)assert.equal(Object.values(map)[0].auto,true);
    assert.equal(deliveries.length,0);
    assert.deepEqual(ledger.usage(),{claims:1,text:1,image:0});
  });
 }
});

test("collecting an outfit preserves the closet and respects capacity, pause and validation",async()=>{
 const {collectOutfits}=await import("../context.mjs");
 const map={o1:{title:"Winter",outfit:"Wool coat",votes:{yes:1}}};
 const api={character:async()=>({id:"p",data:{extensions:{chromaLikenessCloset:map}}}),
   request:async(_,method,body)=>Object.assign(map,body.data.extensions.chromaLikenessCloset)};
 const add=(outfit,allowed=enabled)=>collectOutfits(api,[person],{},{outfits:{p:outfit}},{p:outfit},allowed);
 await add("wool  coat");await add("Unknown");await add("blue suit",async()=>false);
 assert.equal(Object.keys(map).length,1);
 for(let i=0;i<18;i++)await add("Coat number "+i);
 assert.equal(Object.keys(map).length,16);
 assert.equal(map.o1.votes.yes,1);
 assert.equal(Object.values(map)[1].outfit,"Coat number 0");
});

test("a polite wardrobe command promotes a temporary entry in place with its pictures and votes",async()=>{
 const map={o1:{auto:true,outfit:"Wool coat",pictures:["saved.png"],votes:{a:1}}};
 const api={character:async()=>({id:"p",data:{extensions:{chromaLikenessCloset:map}}}),
  request:async(_,method,body)=>Object.assign(map.o1,body.data.extensions.chromaLikenessCloset.o1)};
 const cmd=wardrobeCommand([user("Could you please save this outfit as Winter?"),reply]);
 const saved=await applyCommand(api,cmd,[person],{outfits:{p:"Wool coat"}},enabled);
 assert.equal(saved.outfitKeys.p,"o1");
 assert.deepEqual(map.o1,{title:"Winter",outfit:"Wool coat",auto:false,pictures:["saved.png"],votes:{a:1}});
 assert.equal(wardrobeCommand([user("Would you please wear your Winter outfit?"),reply]).title,"Winter");
 assert.equal(wardrobeCommand([user("Could you please not wear Winter?"),reply]),undefined);
});

test("automatic sets before the first heart use frame one, then More uses the last delivery",()=>fixture(async({worker,api,providers,rows,s,ledger})=>{
 rows[0]=user("Send me three photos");s.config.serverSets="on";
 let next=0;
 const reads=[],refs=[];
 api.upload=async()=>({id:"g",url:"/api/gallery/file/chat/"+(++next)+".png"});
 api.response=async path=>{reads.push(path);return new Response("photo",{headers:{"content-type":"image/png"}});};
 providers.validate=()=>({edit:"editor"});providers.plan=async()=>({characterId:"p",prompt:"Pier"});
 providers.image=async(_,p,person)=>{refs.push(person.refs.length);return {blob:new Blob(["image"]),model:"mock"};};
 await worker.tick();await worker.tick();await worker.tick();
 rows.push({...user("More!"),id:"u2",createdAt:new Date(3000).toISOString()},{...reply,id:"m2",createdAt:new Date(4000).toISOString()});
 await worker.tick();
 assert.deepEqual(refs,[0,1,1,1]);
 assert.deepEqual(reads,["1","1","3"].map(i=>"/api/gallery/file/chat/"+i+".png"));
 assert.deepEqual(ledger.usage(),{claims:4,text:4,image:4});
 assert.ok(Object.values(ledger.state.jobs).every(job=>!job.solo));
}));

test("follow-ups reject other chats, changed identities and incomplete deliveries as references",async()=>{
 for(const change of [{chat:"other"},{referencePerson:"other"},{status:"gallery-only"},{galleryUrl:"/api/gallery/file/other/1.png"}]){
  await fixture(async({worker,api,providers,rows,s,ledger})=>{
   s["nativeFrame/chat"]={job:"prior",cast:["p"],scene:"Pier"};
   ledger.state.jobs.prior={status:"done",chat:"chat",referencePerson:"p",galleryUrl:"/api/gallery/file/chat/1.png",...change};
   rows[0]=user("More!");
   let reads=0;
   api.response=async()=>{reads++;};
   providers.validate=()=>({edit:"editor"});providers.plan=async()=>({characterId:"p",prompt:"Pier"});
   await worker.tick();assert.equal(reads,0);
  });
 }
});

test("daily photo selects a hearted primary and runs only once in the morning slot",async t=>{
 t.mock.timers.enable({apis:["Date"],now:new Date(2026,11,26,8,45).getTime()});
 await fixture(async({worker,chat,s,rows,providers,deliveries})=>{
  rows.length=0;s.config.daily="on";chat.characterIds.push("q");
  worker.api.character=async id=>({id});
  providers.profile=card=>({id:card.id,name:"Pat",refs:card.id==="q"?["ref"]:[]});
  const selected=[];
  providers.plan=async(_,turns,people,mode,daily)=>{
    selected.push([people.map(p=>p.id),daily]);return {characterId:"q",prompt:"At breakfast"};
  };
  await worker.tick();await worker.tick();
  assert.deepEqual(selected,[[["q"],"2026-12-26/morning"]]);assert.equal(deliveries.length,1);
 });
});

test("sixteen visible turns retain the latest exchange within the old character budget",async()=>{
  const turns=Array.from({length:18},(_,i)=>({...reply,id:String(i),content:"start"+i+" "+"x".repeat(8000)+" end"+i}));
  turns.splice(12,0,{...reply,content:"hidden",extra:{hiddenFromAI:true}});
  let recent;
  await plan({provider:"nanogpt"},turns,[person],"conversation",null,async(_,o)=>{
    recent=JSON.parse(JSON.parse(o.body).messages[1].content).recent;
    return Response.json({choices:[{message:{content:'{"picture":false}'}}]});
  });
  assert.equal(recent.length,16);assert.match(recent[0].content,/^start2 .* end2$/);
  assert.ok(recent.reduce((n,m)=>n+m.content.length,0)<=21600);
  for(const row of recent.slice(-2))assert.equal(row.content.length,6000);
  assert.doesNotMatch(JSON.stringify(recent),/hidden/);
});
test("friends can recur in narration but never via hidden turns, user messages, skipped names or a duplicate",async()=>{
 const friends={},api={character:async()=>({data:{extensions:{chromaLikenessFriends:friends}}}),
    request:async(_,m,b)=>Object.assign(friends,b.data.extensions.chromaLikenessFriends)};
 const text="Tess and Nora greet June, Ren, Sam and Jordan at the park.";
 const turns=[{...reply,content:text},{...reply,id:"b",content:text+" May arrives."},
   {...reply,id:"c",content:"May",extra:{hiddenFromAI:true}},user("May")];
 const names=["Sam","Jordan","Ren Grey","May","Tess Green","Nora","June"];
 const add=(names,config={})=>discover(api,{friendSkip:["p/jordan"],...config},{id:"chat"},[person],turns,
   names.map(name=>({hostCard:"p",name})),enabled,"Sam Davis");
 await add(names,{autoFriends:"off"});assert.deepEqual(friends,{});
 await add(names);assert.deepEqual(Object.values(friends).map(x=>x.name),["Tess Green","Nora"]);
 await add(["Tess","Nora","June"]);assert.equal(Object.keys(friends).length,3);
 friends.fextra={name:"Taylor",auto:true};
 await add(["Jordan"],{friendSkip:[]});assert.equal(Object.keys(friends).length,4);
});

test("panel every-reply and memory use one writer check, and cue mode restores memory-only checks",()=>fixture(async({worker,s,rows,providers,ledger})=>{
 const checks=[];
 Object.assign(s.config,{serverChecks:"every-reply",serverMemory:"on"});
 providers.plan=async(...args)=>{checks.push(args[9]);return {picture:false};};
 await worker.tick();
 assert.equal(s.serverWorkerStatus.companion.photoChecks,"every eligible reply");
 assert.equal(checks.length,1);assert.equal(checks[0].policy.review,true);assert.equal(checks[0].stateOnly,false);
 s.config.serverChecks="cues";rows.push({...reply,id:"b",createdAt:new Date(3000).toISOString()});await worker.tick();
 assert.equal(checks.length,2);assert.equal(checks[1].stateOnly,true);assert.equal(ledger.usage().image,0);
}));

const duoReplies=["**Mia:** Hello!\nJess: Welcome.\nJess: Come in.\nScene: Cafe","Mia: Tea?\n*Jess*: Yes!"]
  .map((content,i)=>({...reply,id:"duo"+i,content,createdAt:new Date(2000+i*500).toISOString()}));
const ensemble={name:"Mia & Jess",id:"p",refs:[]};
const proposal={groupCard:"p",newPeople:[{name:"Mia",host:"p"},{name:"Jess",hostCard:"p"}]};
function duoApi(ext={}){
  const writes=[],card={...ensemble,data:{extensions:ext}};
  return {writes,character:async()=>structuredClone(card),request:async(path,method,b)=>{
    assert.equal(method,"PATCH");assert.equal(path,"/api/characters/p");assert.equal(b.skipVersionSnapshot,true);
    const change=b.data.extensions;writes.push(change);
    if(change.chromaLikenessFriends)Object.assign(ext.chromaLikenessFriends??={},change.chromaLikenessFriends);
    else Object.assign(ext,change);
  }};
}
test("writer receives distinct speaker counts per card and can flag a duo without requesting a picture",async()=>{
  for(const discover of [true,false]){
    const reply=await plan({provider:"nanogpt",writer:"writer"},[user("Mia: test"),...duoReplies],[ensemble],"conversation",null,async(_,o)=>{
      const [sys,details]=JSON.parse(o.body).messages,body=JSON.parse(details.content);
      assert.equal(sys.content.includes("groupCard"),discover);
      assert.deepEqual(body.speakerLabels,discover?[{host:"p",name:"Mia",replies:2},{host:"p",name:"Jess",replies:2}]:undefined);
      return Response.json({choices:[{message:{content:JSON.stringify({picture:false,...proposal})}}]});
    },{},false,null,{capture:true,stateOnly:true,discover});
    assert.equal(reply.picture,false);assert.deepEqual(reply.updates,proposal);
  }
});
test("worker confirms members first, keeps unrelated data, and never renders the newly classified host",()=>fixture(async({worker,rows,s,api,providers,ledger,deliveries})=>{
  const ext={custom:"untouched"},mock=duoApi(ext);
  Object.assign(api,mock);providers.profile=profile;rows.splice(0,rows.length,...duoReplies);s.serverRuntime.enabledAt=2250;s.config.serverChecks="every-reply";
  providers.plan=async()=>({characterId:"p",prompt:"At the cafe",updates:proposal});
  await worker.tick();
  assert.deepEqual(Object.values(ext.chromaLikenessFriends).map(v=>v.name),["Mia","Jess"]);
  assert.equal(ext.chromaLikenessGroup,true);assert.equal(ext.custom,"untouched");assert.equal(mock.writes.length,3);
  assert.equal(deliveries.length,0);assert.equal(ledger.usage().image,0);
  assert.equal(Object.values(ledger.state.jobs)[0].stage,"select a group member");
  rows.push({...reply,id:"next",content:"Jess: Here is my photo!",createdAt:new Date(4000).toISOString()});
  providers.plan=async(_,turns,people)=>{
    assert.equal(people[0].group,true);
    return {characterId:people.find(p=>p.name==="Jess").id,prompt:"At the cafe",updates:proposal};
  };
  await worker.tick();assert.equal(deliveries.length,1);assert.equal(mock.writes.length,3);
}));
test("group detection cannot combine speakers across unrelated, duplicated, hidden or player turns",async()=>{
 const [a,b]=duoReplies;
 for(const second of [a,{...b,role:"user"},{...b,extra:{hiddenFromAI:true}},{...b,extra:{hiddenFromAICharacterIds:["p"]}},
   {...b,extra:{chromaLikeness:true}},{...b,characterId:"q"},{...b,characterId:null},{...b,content:"Mia and Jess walk."},
   {...b,content:"Mia: Hi\nJess: "},{...b,content:"> Mia: Hi\n> Jess: Hi"}]){
    const api=duoApi({chromaLikenessFriends:{fa:{name:"Mia"},fb:{name:"Jess"}}});
    await discover(api,{}, {id:"chat",characterIds:["p","q"]},[{...ensemble},{id:"q",name:"Rae"}],[a,second],[],enabled,null,"p");
    assert.equal(api.writes.length,0,JSON.stringify(second));
 }
});
test("existing members enable classification, but solo overrides, hearts, skipped names, pauses and conflicting cards win",async()=>{
 for(const [extra,config,active,who,expected] of [[{},{},true,null,true],[{chromaLikenessGroup:false},{}],
   [{chromaLikenessProfile:{anchor:{}}},{}],[{chromaLikenessGroup:true},{}],[{},{autoFriends:"off"}],
   [{},{friendSkip:["p/jess"]}],[{},{},false],[{},{},true,"Mia"]]){
    const api=duoApi({...extra,chromaLikenessFriends:{fa:{name:"Mia"},fb:{name:"Jess"}}});
    const rows=duoReplies.map(t=>({...t,characterId:undefined}));
    await discover(api,config,{id:"chat"},[{...ensemble}],rows,undefined,async()=>active!==false,who,"p");
    assert.equal(api.writes.length,expected?1:0);
 }
});
test("an exact two-name title plus attributed members survives an omitted groupCard field",async()=>{
 const api=duoApi();
 assert.equal(await discover(api,{}, {id:"chat"},[{...ensemble}],duoReplies,proposal.newPeople,enabled),"p");
 const single=duoApi();
 assert.equal(await discover(single,{}, {id:"chat"},[{...ensemble,name:"Ren"}],duoReplies,proposal.newPeople,enabled),undefined);
 assert.ok(!single.writes.some(w=>w.chromaLikenessGroup));
});
test("a requested retry does not lose discovery from the first writer answer",async()=>{
 let calls=0;
 const result=await plan({provider:"nanogpt",writer:"writer"},duoReplies,[ensemble],"conversation",null,async()=>
   Response.json({choices:[{message:{content:JSON.stringify(calls++?{picture:false}:{picture:false,...proposal})}}]}),
   {},false,null,{discover:true,capture:true,asked:true,onRetry:async()=>true});
 assert.equal(calls,2);assert.deepEqual(result.updates,proposal);
});
const narrated=duoReplies.map((row,i)=>({...row,content:i?
  "“I brought tea,” said Mia. Jess smiled at the table.":"*Mia opens the door. Jess waves hello.*"}));
test("unlabeled actors in a named duo or confirmed ensemble become separate saved subjects",async()=>{
 for(const [name,groupCard,appearance] of [["Mia & Jess",undefined],["The Twins","p"],["Weekend at the lake","p","Mia and Jess share a lakeside cabin."]]){
   const ext={};const api=duoApi(ext);
   const found=await discover(api,{}, {id:"chat"},[{...ensemble,name,appearance}],narrated,proposal.newPeople,enabled,"Player",groupCard);
   assert.equal(found,"p",name);assert.equal(ext.chromaLikenessGroup,true);
   assert.deepEqual(Object.values(ext.chromaLikenessFriends).map(p=>p.name),["Mia","Jess"]);
 }
});
test("two guest mentions, a quoted message, cross-card speakers or a solo host cannot establish an ensemble",async()=>{
 const host={...ensemble,name:"The Twins"};
 for(const [people,rows] of [
   [[{...host,name:"Ren"}],narrated],
   [[host],narrated.map(m=>({...m,content:"We talked about Mia and Jess."}))],
   [[host],narrated.map(m=>({...m,content:"“Mia dances and Jess sings.”"}))],
   [[host],[narrated[0],narrated[0]]],
   [[host],[narrated[0],{...narrated[1],role:"user"}]],
   [[host],[narrated[0],{...narrated[1],extra:{hiddenFromAI:true}}]],
   [[host,{id:"q",name:"Ren"}],[narrated[0],{...narrated[1],characterId:"q"}]],
   [[host,{id:"q",name:"Ren"}],narrated.map(m=>({...m,characterId:undefined}))]
 ]){
   const api=duoApi({chromaLikenessFriends:{fa:{name:"Mia"},fb:{name:"Jess"}}});
   await discover(api,{}, {id:"chat"},people,rows,proposal.newPeople,enabled,null,"p");
   assert.equal(api.writes.length,0);
 }
});
test("writer sees recurring narrative actors per host, but never receives them when discovery is disabled",async()=>{
 for(const discover of [false,true]){
   await plan({provider:"nanogpt",writer:"w"},narrated,[ensemble],"conversation",null,async(_,o)=>{
     const body=JSON.parse(JSON.parse(o.body).messages[1].content);
     assert.deepEqual(body.recurringActors,discover?[{host:"p",name:"Mia",replies:2},{host:"p",name:"Jess",replies:2}]:undefined);
     return Response.json({choices:[{message:{content:'{"picture":false}'}}]});
   },{},false,null,{discover});
 }
});
