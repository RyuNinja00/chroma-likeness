// 0.10.0: heart descriptions and outfit learning run on the worker in server mode.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {runInNewContext} from "node:vm";
import {Ledger} from "../ledger.mjs";
import {processCardVision} from "../card-vision.mjs";

const png=n=>Buffer.from([137,80,78,71,13,10,26,10,n]);
const answer=obj=>Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify(obj)}}]});

async function fixture(fn,{friend=false,manual=false}={}){
  const dir=await mkdtemp(join(tmpdir(),"card-vision-"));
  try{
    const ledger=new Ledger(dir);await ledger.init();
    const person=friend?"owner~friend~f1":"owner";
    const profile={version:1,anchor:{revision:"v1",url:"/api/gallery/file/c/heart.png",mime:"image/png",bytes:png(1).toString("base64")},
      learning:{v1:{traits:manual?"My own notes":"",manual:manual||null,features:null}},ratings:{}};
    const closet={o1:{outfit:"A red dress",title:"Red",auto:false,picture:"/api/gallery/file/c/ref.png",votes:{"/api/gallery/file/c/new.png":"down"},at:1}};
    const extensions=friend?{chromaLikenessFriends:{f1:{name:"Friend",profile,closet}}}:{chromaLikenessProfile:profile,chromaLikenessCloset:closet};
    const card={id:"owner",data:{extensions}};
    const control={enabled:true,revision:"r",protocol:"native-v1",scope:"all"};
    const shared={serverRuntime:control};
    const calls=[],writes=[],frames=[];
    const merge=(t,p)=>{for(const [k,v] of Object.entries(p)){if(v&&typeof v==="object"&&!Array.isArray(v)&&t[k]&&typeof t[k]==="object")merge(t[k],v);else t[k]=v;}};
    const api={storage:async()=>structuredClone(shared),patch:async(e,p)=>Object.assign(shared,p),
      chat:async()=>({id:"c",characterIds:["owner"]}),character:async()=>structuredClone(card),
      request:async(url,method,body)=>{assert.equal(url,"/api/characters/owner");assert.equal(method,"PATCH");writes.push(body.data.extensions);merge(card.data.extensions,body.data.extensions);}};
    const worker={api,ledger,limit:10,providerLimits:{text:20,image:3},quiet:[],nativeBusy:async()=>false,
      control:async()=>structuredClone(shared),frameReference:async p=>{frames.push(p);return "data:image/png;base64,"+png(2).toString("base64");}};
    let reply=answer({approved:true,face:"oval face",eyes:"green eyes",hair:"ash-brown wolf cut",nose:"",skin:"fair",build:"slim"});
    const config={provider:"redpill",key:"k",vision:"qwen/qwen3-vl-30b-a3b-instruct"};
    const fetcher=async(url,init)=>{calls.push(JSON.parse(init.body));return typeof reply==="function"?reply():reply;};
    const run=()=>processCardVision(worker,"ext",structuredClone(shared),control,[{id:"c"}],config,fetcher);
    const queue=fields=>{shared["serverCardVision/c"]={id:"q"+Math.random(),at:Date.now(),revision:"r",person,confirm:true,visionProvider:"redpill",visionModel:config.vision,...fields};};
    const result=()=>shared["serverCardVisionResult/c"];
    await fn({run,queue,result,calls,writes,frames,card,profile,closet,ledger,shared,worker,setReply:r=>{reply=r;},extensions:()=>friend?card.data.extensions.chromaLikenessFriends.f1:card.data.extensions});
  }finally{await rm(dir,{recursive:true,force:true});}
}

test("a new heart is described on the worker: features and notes saved on the card",()=>fixture(async f=>{
  f.queue({kind:"heart",anchorRevision:"v1"});
  assert.equal(await f.run(),true);
  assert.equal(f.result().status,"saved");
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].store,false);assert.equal(f.calls[0].messages[1].content[0].type,"image_url");
  const learned=f.extensions().chromaLikenessProfile?.learning?.v1||f.extensions().profile.learning.v1;
  assert.deepEqual(learned.features,{face:"oval face",eyes:"green eyes",hair:"ash-brown wolf cut",skin:"fair",build:"slim"});
  assert.equal(learned.traits,"oval face. green eyes. ash-brown wolf cut. fair. slim");
  assert.equal(f.ledger.usage().text,1,"counted against the text allowance");
  // Done once: asking again changes nothing and costs nothing.
  f.queue({kind:"heart",anchorRevision:"v1"});await f.run();
  assert.equal(f.result().status,"already described");assert.equal(f.calls.length,1);
}));

test("notes the owner wrote by hand are kept; friends write to their own slot",()=>fixture(async f=>{
  f.queue({kind:"heart",anchorRevision:"v1"});await f.run();
  assert.equal(f.result().status,"saved");
  assert.ok(f.writes[0].chromaLikenessFriends.f1.profile.learning.v1.features);
  assert.equal(f.writes[0].chromaLikenessFriends.f1.profile.learning.v1.traits,undefined);
  assert.equal(f.extensions().profile.learning.v1.traits,"My own notes");
},{friend:true,manual:true}));

test("a heart that changes while Docker looks is left alone",()=>fixture(async f=>{
  f.queue({kind:"heart",anchorRevision:"v1"});
  f.setReply(()=>{f.profile.anchor.revision="v2";return answer({approved:true,face:"round"});});
  await f.run();
  assert.equal(f.result().status,"changed");assert.equal(f.writes.length,0);
}));

test("a declined or uncertain picture saves nothing",()=>fixture(async f=>{
  f.setReply(answer({approved:false}));
  f.queue({kind:"heart",anchorRevision:"v1"});await f.run();
  assert.equal(f.result().status,"declined");assert.equal(f.writes.length,0);
}));

test("an outfit rating rewrites the description from both pictures and keeps the note",()=>fixture(async f=>{
  f.shared["state/c"]={outfitKeys:{owner:"o1"},outfits:{owner:"A red dress"},weather:"sun"};
  f.setReply(answer({description:"A short red satin slip dress with thin straps and black heels",note:"Make the dress shorter"}));
  f.queue({kind:"outfit",key:"o1",path:"/api/gallery/file/c/new.png",direction:"down"});
  await f.run();
  assert.equal(f.result().status,"saved");assert.match(f.result().detail,/Description updated; learned: Make the dress shorter/);
  assert.deepEqual(f.frames,["/api/gallery/file/c/ref.png","/api/gallery/file/c/new.png"]);
  assert.equal(f.calls[0].messages[1].content.length,2);
  const item=f.extensions().chromaLikenessCloset.o1;
  assert.equal(item.outfit,"A short red satin slip dress with thin straps and black heels");
  assert.equal(item.nativeOutfitHistory[0].description,"A red dress");
  assert.equal(f.shared["state/c"].outfits.owner,item.outfit);assert.equal(f.shared["state/c"].weather,"sun");
  assert.equal(item.prevOutfit,"A red dress");assert.deepEqual(item.notes,["Make the dress shorter"]);
}));

test("an outfit vote that changed before Docker got to it costs nothing",()=>fixture(async f=>{
  f.queue({kind:"outfit",key:"o1",path:"/api/gallery/file/c/new.png",direction:"up"});
  await f.run();
  assert.equal(f.result().status,"rating changed");assert.equal(f.calls.length,0);
}));

test("the allowance, a pause, a missing vision model and a provider change all stop the call",()=>fixture(async f=>{
  f.worker.providerLimits.text=0;
  f.queue({kind:"heart",anchorRevision:"v1"});await f.run();
  assert.equal(f.result().status,"provider allowance reached");
  f.worker.providerLimits.text=20;f.shared.serverRuntime={...f.shared.serverRuntime,paused:true};
  f.queue({kind:"heart",anchorRevision:"v1"});
  assert.equal(await f.run(),false,"paused: left queued");
  f.shared.serverRuntime={...f.shared.serverRuntime,paused:false};
  f.shared["serverCardVision/c"].visionProvider="venice";await f.run();
  assert.equal(f.result().status,"vision provider changed");
  f.queue({kind:"outfit",key:"bad key!",path:"/x",direction:"up"});await f.run();
  assert.equal(f.result().status,"invalid outfit request");
  assert.equal(f.calls.length,0);
}));

test("the extension queues hearts and outfit ratings on Docker in server mode instead of asking to spend here",async()=>{
  const src=await readFile(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
  const body=name=>src.slice(src.indexOf(name),src.indexOf("\n}\n",src.indexOf(name))+3);
  const shared={serverRuntime:{enabled:true,revision:"r",scope:"all"},serverWorkerStatus:{cardVision:1,likenessLearning:true,visionProvider:"redpill",companion:{vision:{model:"qwen"}}}};
  const env={chatId:"c",serverStore:{get:async()=>shared,patch:async p=>Object.assign(shared,p)},uid:()=>"id",logStep(){}};
  runInNewContext(body("async function queueCardVision(")+"this.q=queueCardVision;",env);
  assert.equal(await env.q("p",{kind:"heart",anchorRevision:"v1"}),"queued");
  const req=shared["serverCardVision/c"];
  assert.equal(req.kind,"heart");assert.equal(req.visionProvider,"redpill");assert.equal(req.visionModel,"qwen");assert.equal(req.confirm,true);
  assert.equal(await env.q("p",{kind:"heart"}),"busy");
  shared.serverWorkerStatus.likenessLearning=false;delete shared["serverCardVision/c"];
  assert.equal(await env.q("p",{kind:"heart"}),"novision");
  shared.serverWorkerStatus={};assert.equal(await env.q("p",{kind:"heart"}),"update");
  shared.serverRuntime={enabled:false};assert.equal(await env.q("p",{kind:"heart"}),null,"browser mode does it in the browser");
  const heart=body("async function heart(");
  assert.ok(heart.indexOf("queueCardVision(id,{kind:\"heart\"")<heart.indexOf("describeReference("),"queued before any browser vision");
  const rate=body("async function rateOutfit(");
  assert.ok(rate.indexOf("queueCardVision(id, { kind: \"outfit\"")<rate.indexOf("inspectPhoto("));
});
