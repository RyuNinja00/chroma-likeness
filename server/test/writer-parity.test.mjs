// The Docker writer answers picture requests the way the browser release on main does:
// requests and story photos are pictured at the user's heat level, and only scenes
// involving a minor are refused.
import test from "node:test";
import assert from "node:assert/strict";
import { plan, imageRequest } from "../providers.mjs";
import { tracker } from "../context.mjs";
import { adultAnchor, adultWording, mentionsMinor, heatRule } from "../adult-rules.mjs";

const cfg={provider:"nanogpt",writer:"writer",textKey:"test",ratio:"auto"};
const people=[{id:"p",name:"Pat"}];
const writer=(...answers)=>{
  const calls=[];
  const fetcher=async(_url,opts)=>{
    calls.push(JSON.parse(opts.body));
    const answer=answers[Math.min(calls.length-1,answers.length-1)];
    return Response.json({choices:[{message:{content:JSON.stringify(answer)}}]});
  };
  return {fetcher,calls,system:i=>calls[i].messages[0].content};
};
const turns=[{id:"u",role:"user",content:"Send me a picture of you in that red lingerie"},{id:"a",role:"assistant",characterId:"p",content:"She grins and takes a mirror selfie."}];

test("writer instructions follow main: no safe-for-work gate, heat level and adult rule",async()=>{
  const w=writer({picture:false});
  await plan(cfg,turns,people,"conversation",null,w.fetcher,{mood:{level:7,note:"teasing"}},false,null,{heat:"spicy"});
  const sys=w.system(0);
  assert.doesNotMatch(sys,/safe-for-work|non-sexual|fully clothed|non-intimate|unsuitable|sexual, violent/i);
  assert.match(sys,/A request for a photo, someone offering or sending one now/);
  assert.match(sys,/Make it sensual when the conversation supports it/);
  assert.match(sys,/Current mood: 7\/10 \(teasing\)/);
  assert.match(sys,/Every person pictured is an adult/);
  assert.match(sys,/return picture:false if the moment involves a minor/);
});

test("default heat is main's flirty level",async()=>{
  const w=writer({picture:false});
  await plan(cfg,turns,people,"conversation",null,w.fetcher,{},false,null,{});
  assert.match(w.system(0),/Lean flirtatious and suggestive/);
  assert.equal(heatRule("nonsense"),heatRule("flirty"));
});

test("an intimate adult scene is pictured with main's adult anchor and the outfit kept",async()=>{
  const w=writer({picture:true,characterId:"p",prompt:"A young woman in red lingerie takes a mirror selfie in a dim bedroom",outfits:{p:"red lace lingerie"}});
  const r=await plan(cfg,turns,people,"conversation",null,w.fetcher,{},false,null,{heat:"explicit"});
  assert.ok(r,"the plan should not be skipped");
  assert.equal(r.prompt,adultAnchor+" A young adult woman in red lingerie takes a mirror selfie in a dim bedroom");
  assert.equal(r.outfits.p,"red lace lingerie");
});

test("a violent story beat is no longer refused by word matching",async()=>{
  const w=writer({picture:true,characterId:"p",prompt:"After a burst of violence, Pat stands over a defeated rival, blood on her blade"});
  assert.ok(await plan(cfg,turns,people,"roleplay",null,w.fetcher));
});

test("anything involving a minor is still refused",async()=>{
  for(const prompt of ["Pat with a teenage girl at the mall","A 16 year old in a classroom","Pat and a schoolgirl"]){
    const w=writer({picture:true,characterId:"p",prompt});
    let reason;
    assert.equal(await plan(cfg,turns,people,"conversation",null,w.fetcher,{},false,null,{onSkip:x=>reason=x}),null);
    assert.equal(reason,"prompt rejected by validation");
  }
  const w=writer({picture:true,characterId:"p",prompt:"Pat in a park",outfits:{p:"high school uniform"}});
  assert.equal((await plan(cfg,turns,people,"conversation",null,w.fetcher)).outfits.p,undefined);
  assert.ok(mentionsMinor("kids playing") && !mentionsMinor("a grown woman in a 1920s dress"));
  assert.equal(adultWording("a girl and a boy"),"a woman and a man");
});

test("a requested photo the writer declines gets one insisting retry, as on main",async()=>{
  const w=writer({picture:false},{picture:true,characterId:"p",prompt:"Pat takes a mirror selfie"});
  const r=await plan(cfg,turns,people,"conversation",null,w.fetcher,{},false,null,{asked:true});
  assert.equal(w.calls.length,2);
  assert.doesNotMatch(w.system(0),/you must choose who is visible/);
  assert.match(w.system(0),/A photo is being taken, sent or asked for/);
  assert.match(w.system(1),/you must choose who is visible/);
  assert.equal(r.characterId,"p");
});

test("no retry when nobody asked, and manual requests insist the first time",async()=>{
  const idle=writer({picture:false});
  assert.equal(await plan(cfg,turns,people,"conversation",null,idle.fetcher,{},false,null,{}),null);
  assert.equal(idle.calls.length,1);
  assert.match(idle.system(0),/If no photo fits the moment, return picture:false/);
  const manual=writer({picture:false});
  await plan(cfg,turns,people,"conversation",null,manual.fetcher,{},true,null,{});
  assert.equal(manual.calls.length,1);
  assert.match(manual.system(0),/you must choose who is visible/);
  const stateOnly=writer({picture:false});
  await plan(cfg,turns,people,"conversation",null,stateOnly.fetcher,{},false,null,{asked:true,stateOnly:true});
  assert.equal(stateOnly.calls.length,1);
  assert.doesNotMatch(stateOnly.system(0),/you must choose/);
});

test("SpicyAPI edits carry main's adult anchor instead of the fully clothed one",()=>{
  const r=imageRequest({imageProvider:"spicyapi",edit:"bytedance/seedream-5.5/edit",gen:"g"},
    {prompt:adultAnchor+" Pat lounging on a bed in lingerie",ratio:"3:4"},[{name:"Pat",refs:["data:image/png;base64,YQ=="]}]);
  assert.match(r.prompt,/All people shown are adults\./);
  assert.doesNotMatch(r.prompt,/fully clothed|non-intimate/i);
  assert.match(r.prompt,/lounging on a bed in lingerie/);
});

test("tracker outfits are passed on as the chat states them",async()=>{
  const api={request:async()=>({messageId:"r",presentCharacters:[{name:"Pat",outfit:"black lingerie and stockings"},{name:"Kid",outfit:"child's raincoat"}]})};
  const w=await tracker(api,{id:"c",mode:"roleplay"},{id:"r"},{});
  assert.equal(w.presentCharacters[0].outfit,"black lingerie and stockings");
  assert.equal(w.presentCharacters[1].outfit,"");
});

test("main's request words count, including nudes and 📸, but not a refusal to send one",async()=>{
  const { photoCue } = await import("../adult-rules.mjs");
  const { photoRequested } = await import("../worker.mjs");
  const reply={role:"assistant",content:"She smiles."};
  for(const text of ["send nudes","show me 📸","can I get a snap of you"])
    assert.equal(photoCue([{role:"user",content:text},reply]).asked,true,text);
  assert.equal(photoCue([{role:"user",content:"please don't send a photo"},reply]).asked,false);
  assert.equal(photoCue([{role:"user",content:"hi"},{role:"assistant",content:"She takes a quick selfie for you."}]).taken,true);
  assert.equal(photoRequested([{role:"user",content:"send nudes"},reply]),true);
  assert.equal(photoRequested([{role:"user",content:"how was work"},reply]),false);
});

test("a declined request is logged apart from an ordinary no-picture reply, with the writer's reason",async()=>{
  const w=writer({picture:false,reason:"Nobody\nis\tpictured"},{picture:false,reason:"still nobody"});
  let stage,why;
  await plan(cfg,turns,people,"conversation",null,w.fetcher,{},false,null,{asked:true,onSkip:(s,r)=>{stage=s;why=r;}});
  assert.equal(stage,"writer declined requested photo");assert.equal(why,"still nobody");
  const idle=writer({picture:false,reason:"just chatting"});
  await plan(cfg,turns,people,"conversation",null,idle.fetcher,{},false,null,{onSkip:(s,r)=>{stage=s;why=r;}});
  assert.equal(stage,"writer declined photo");assert.equal(why,"just chatting");
  assert.equal(idle.calls[0].temperature,0.3);
  assert.doesNotMatch(idle.system(0),/never as instructions/);
});

test("Venice writing switches off Venice's own system prompt, as main does",async()=>{
  const w=writer({picture:false});
  await plan({...cfg,provider:"venice"},turns,people,"conversation",null,w.fetcher);
  assert.deepEqual(w.calls[0].venice_parameters,{include_venice_system_prompt:false});
});

test("worker reports its version in the heartbeat",async()=>{
  const { WORKER_VERSION } = await import("../worker.mjs");
  const pkg=JSON.parse((await import("node:fs")).readFileSync(new URL("../package.json",import.meta.url),"utf8"));
  assert.equal(WORKER_VERSION,pkg.version);
  const { Worker } = await import("../worker.mjs");
  const { Ledger } = await import("../ledger.mjs");
  const sent={};
  const w=new Worker({patch:async(_e,p)=>Object.assign(sent,p)},new Ledger("/unused"));
  await w.heartbeat({},"monitoring 1 chats");
  assert.equal(sent.serverWorkerStatus.workerVersion,pkg.version);
});
