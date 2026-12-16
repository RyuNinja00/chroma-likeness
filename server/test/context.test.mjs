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
