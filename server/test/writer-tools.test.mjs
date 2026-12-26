import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {runInNewContext} from "node:vm";
import {Worker,manualRequest} from "../worker.mjs";
import {Ledger} from "../ledger.mjs";
import {plan,profile} from "../providers.mjs";

const draft={picture:true,characterId:"p",prompt:"Pat at a garden gate",outfits:{p:"New coat"}};
const request=kind=>({id:"q",revision:"r",at:Date.now(),kind,textOnly:true,characterIds:kind==="preview"?[]:["p"]});
async function fixture(kind,fn){
 const dir=await mkdtemp(join(tmpdir(),"chroma-tools-"));
 try{
  const ledger=new Ledger(dir);await ledger.init();
  const chat={id:"a",mode:"conversation",characterIds:["p","b"]};
  const state={location:"Pier",outfits:{p:"Original coat"}};
  const shared={config:{initiative:"off"},serverRuntime:{enabled:true,protocol:"native-v1",revision:"r",scope:"all",enabledAt:Date.now()},
    "state/a":structuredClone(state),"serverManual/a":request(kind)};
  const turns=[{id:"h",role:"user",content:"SECRET",extra:{hiddenFromAI:true}},
   {id:"u",role:"user",content:"Send me a photo"},
   {id:"a",role:"assistant",characterId:"p",content:'I am at the gate <handy img="SECRET"/>'}];
  const api={extension:async()=>({id:"ext"}),storage:async()=>structuredClone(shared),patch:async(_,p)=>Object.assign(shared,p),
    chats:async()=>[chat],chat:async()=>chat,character:async id=>({id,data:{name:id==="p"?"Pat":"Ren"}}),turns:async()=>turns};
  const calls=[],ctx={shared,ledger,turns,chat,calls,decision:draft,result:()=>shared["serverManualResult/a"]};
  const providers={profile,validate:()=>({provider:"redpill",writer:"writer",textKey:"docker-only",imageProvider:"venice",shared:true}),
    plan:(...args)=>{args[5]=async(_,opts)=>{
      calls.push(JSON.parse(opts.body).messages);
      ctx.during?.();
      return Response.json({choices:[{message:{content:JSON.stringify(ctx.decision)}}]});
    };return plan(...args);},
    image:async()=>{calls.push("image");throw Error("No render");}};
  const worker=new Worker(api,ledger,providers);
  worker.providerLimits={text:3,image:0};
  ctx.tick=()=>worker.tick();
  await fn({...ctx,worker,req:shared["serverManual/a"],setDecision:v=>ctx.decision=v,during:f=>ctx.during=f});
  assert.deepEqual(shared["state/a"],state);
  assert.deepEqual(ledger.state.cursors,{});
  assert.equal(ledger.usage().image,0);
  assert.equal(shared["photos/p"],undefined);
  assert.equal(shared["nativeFrame/a"],undefined);
  assert.doesNotMatch(JSON.stringify(ledger.state),/garden gate|Original coat|SECRET|docker-only/);
 }finally{await rm(dir,{recursive:true,force:true});}
}
for(const kind of ["draft","preview","outfit"]){
 test(kind+" uses the server writer once, without an image allowance or shared media",()=>fixture(kind,async ctx=>{
  if(kind==="outfit")ctx.setDecision({outfit:"Blue cotton sweater"});
  await ctx.tick();
  assert.equal(ctx.result()?.status,"ready");
  const result=ctx.result().writer;
  assert.equal(result.kind,kind);
  assert.equal(result.characterIds[0],"p");
  assert.match(result.text,kind==="outfit"?/sweater/:/garden gate/);
  assert.equal(ctx.calls.length,1);
  assert.doesNotMatch(JSON.stringify(ctx.calls),/SECRET|docker-only/);
  assert.match(ctx.calls[0][1].content,/Original coat/);
  assert.match(ctx.calls[0][0].content,kind==="outfit"?/wearable outfit/:kind==="draft"?/editable photo/:/Treat the exchange as dialogue/);
  assert.equal(ctx.shared.serverWorkerStatus.writerTools,1);
  assert.deepEqual(ctx.ledger.usage(),{claims:1,text:1,image:0});
  ctx.shared["serverManual/a"]=ctx.req;delete ctx.shared["serverManualResult/a"];
  ctx.worker.manualLast=false;
  await ctx.tick();
  assert.equal(ctx.calls.length,1);
 }));
}
test("preview gives the worker's decline without the paid retry",()=>fixture("preview",async ctx=>{
 ctx.setDecision({picture:false,reason:"declined"});
 await ctx.tick();
 assert.equal(ctx.calls.length,1);assert.equal(ctx.result().status,"writer declined requested photo");
 assert.equal(ctx.result().writer,undefined);
}));
test("preview applies cadence, duplicate and story restrictions without charging",async()=>{
 for(const change of [c=>c.turns[1].content="Hello",c=>c.turns[2].extra={attachments:[{type:"image"}]},
   c=>{c.chat.mode="game";c.shared.config.story="off";}]){
  await fixture("preview",async ctx=>{change(ctx);await ctx.tick();assert.equal(ctx.calls.length,0);assert.ok(ctx.result());});
 }
});
test("two-person draft uses both selected cards, current story and tracker",()=>fixture("draft",async ctx=>{
 ctx.req.characterIds=["p","b"];ctx.chat.mode="roleplay";
 ctx.worker.api.request=async()=>({messageId:"a",location:"Library"});
 ctx.setDecision({...draft,characterIds:["p","b"]});
 await ctx.tick();
 assert.deepEqual(ctx.result().writer.names,["Pat","Ren"]);
 const input=JSON.parse(ctx.calls[0][1].content);
 assert.equal(input.tracker.location,"Library");
 assert.deepEqual(input.requestedCast,["p","b"]);
}));
test("invalid cast, cancellation, expiry and exhausted text allowance make no calls",async()=>{
 for(const change of [ctx=>ctx.req.characterIds=["outside"],ctx=>ctx.shared["serverManualCancel/a"]={id:"q"},
  ctx=>ctx.req.at-=2000000,ctx=>ctx.worker.providerLimits.text=0]){
  await fixture("draft",async ctx=>{change(ctx);await ctx.tick();assert.ok(ctx.result());assert.equal(ctx.calls.length,0);});
 }
});
test("a paused worker and out-of-scope tools stay idle until explicitly allowed",()=>fixture("draft",async ctx=>{
 const c=ctx.shared.serverRuntime;c.scope="selected";c.chatIds=[];
 await ctx.tick();assert.equal(ctx.calls.length,0);
 ctx.req.once=true;c.paused=true;await ctx.tick();assert.equal(ctx.calls.length,0);
 c.paused=false;await ctx.tick();assert.equal(ctx.calls.length,1);assert.deepEqual(c.chatIds,[]);
}));
test("tool requests reject missing consent, duplicates and unexpected cast",()=>{
 for(const bad of [{textOnly:false},{characterIds:[]},{characterIds:["p","p"]},{kind:"preview"},{kind:"outfit",characterIds:["p","b"]}]){
  assert.equal(manualRequest({"serverManual/a":{...request("draft"),...bad}},[{id:"a"}],"r"),null);
 }
});
test("a result cannot replace a cancelled, superseded or paused request",async()=>{
 for(const change of [s=>s["serverManualCancel/a"]={id:"q"},s=>s["serverManual/a"].id="new",s=>s.serverRuntime.paused=true]){
  await fixture("draft",async ctx=>{ctx.during(()=>change(ctx.shared));await ctx.tick();assert.equal(ctx.result()?.writer,undefined);});
 }
});
test("invalid outfits and rejected drafts never surface as usable results",async()=>{
 for(const [kind,value] of [["outfit",{outfit:"x".repeat(301)}],["draft",{...draft,prompt:"A child at a gate"}]]){
  await fixture(kind,async ctx=>{ctx.setDecision(value);await ctx.tick();assert.equal(ctx.result().writer,undefined);});
 }
});

const source=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
const block=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));
function panel(){
 const shared={serverRuntime:{enabled:true,protocol:"native-v1",revision:"r",scope:"all"},serverWorkerStatus:{writerTools:1,pictureActions:1}};
 const actions={},calls=[];
 const node=()=>({append(){},after(){},replaceChildren(){}});
 const env={smart:node(),create:node(),closetControls:node(),node,characterSelect:{value:"p"},companion:{value:""},chatId:"a",uid:()=>"q",
  serverStore:{get:async()=>shared,patch:async p=>Object.assign(shared,p)},serverData:shared,window:{confirm:()=>true},note(){},
  button:(_,name,fn)=>{actions[name]=fn;return {};},prompt:{value:"old scene"},addToCloset:async()=>{calls.push("saved");return "o1";},
  wearOutfit:async(...args)=>calls.push(args),paintCloset:async()=>{}};
 runInNewContext(block("function picturePermission","function checkPhotoReply")+block("const writerBoxes=",'button(create, "Draft from recent')+
  "this.queue=queueWriterTool;this.paint=showWriterTool;",env);
 return {shared,actions,calls,env};
}
test("client queues on Docker, retains edited scene and protects selection changes",async()=>{
 const {shared,actions,env}=panel();
 assert.equal(await env.queue("draft",["p"]),true);
 assert.ok(shared["serverManual/a"].textOnly);
 assert.equal(shared["serverManual/a"].scene,undefined);
 await assert.rejects(env.queue("preview"),/already queued/);
 shared["serverManualResult/a"]={id:"q",at:42,writer:{kind:"draft",text:"New scene",characterIds:["p"]}};
 env.paint(shared);
 const apply=actions["Use draft in scene box"];
 assert.equal(env.prompt.value,"old scene");
 env.chatId="other";await assert.rejects(apply(),/original chat/);
 env.chatId="a";env.window.confirm=()=>false;await apply();assert.equal(env.prompt.value,"old scene");
 env.window.confirm=()=>true;await apply();assert.equal(env.prompt.value,"New scene");
});
test("outfit suggestion requires confirmation and explicit acceptance",async()=>{
 const {shared,actions,calls,env}=panel();
 env.window.confirm=()=>false;await env.queue("outfit",["p"]);assert.equal(shared["serverManual/a"],undefined);
 env.window.confirm=()=>true;await env.queue("outfit",["p"]);
 shared["serverManualResult/a"]={id:"q",at:42,writer:{kind:"outfit",text:"Blue sweater",characterIds:["p"]}};
 env.paint(shared);assert.deepEqual(calls,[]);
 await actions["Save and wear outfit"]();assert.deepEqual(calls,["saved",["p","Blue sweater","o1"]]);
});
test("a text-only marker cannot fall through to a scene render",()=>{
 const req={...request("draft"),kind:"scene",scene:"At the library"};
 assert.equal(manualRequest({"serverManual/a":req},[{id:"a"}],"r"),null);
});
