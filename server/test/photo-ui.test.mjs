import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {plan} from "../providers.mjs";
const ui=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
test("Docker marker follows only this chat, clears on failure and toasts delivery once",()=>{
 const notices=[];let marker="";
 const show=runInNewContext(ui.slice(ui.indexOf("let dockerMarker="),ui.indexOf("const markerJobs ="))+"showPhotoActivity",{
  alive:true,currentChat:()=>"a",marinara:{setTimeout:()=>1,clearTimeout(){}},panel:{open:false},
  markerStart:t=>{marker=t;return 1},markerUpdate:(_,t)=>marker=t,markerEnd:()=>marker="",toastResult:t=>notices.push(t)
 });
 const a={chat:"a",revision:"r",at:Date.now(),id:"one",phase:"generating"};
 const refresh=()=>show({serverRuntime:{enabled:true,revision:"r"},serverWorkerStatus:{runtime:"node",photoActivity:a}});
 refresh();assert.match(marker,/Taking/);
 a.chat="b";refresh();assert.equal(marker,"");
 a.chat="a";a.phase="posting";refresh();assert.match(marker,/Posting/);
 a.phase="done";refresh();refresh();assert.equal(marker,"");assert.equal(notices.length,1);
 a.id="two";a.phase="needs-review";refresh();assert.match(notices[1],/review/);
 a.id="three";a.phase="generating";a.at-=120000;refresh();assert.equal(marker,"");
 a.phase="done";refresh();assert.equal(notices.length,2);
});
test("one-shot scope requires confirmation and pending jobs block repeated clicks",()=>{
 let approved=false;
 const permission=runInNewContext(ui.slice(ui.indexOf("function picturePermission"),ui.indexOf("function checkPhotoReply"))+"picturePermission",{window:{confirm:()=>approved}});
 const shared={serverRuntime:{enabled:true,protocol:"native-v1",revision:"r",scope:"selected",chatIds:["a"]},serverWorkerStatus:{pictureActions:1}};
 assert.equal(permission(shared,"b"),null);approved=true;
 assert.equal(permission(shared,"b").once,true);assert.equal(permission(shared,"a").once,false);
 shared["serverManual/a"]={revision:"r",id:"q",at:Date.now()};
 assert.throws(()=>permission(shared,"a"),/already queued/);
});
test("explicitly pictured text reaches writer without including hidden or unrelated photo messages",async()=>{
 const rows=["hidden","wanted","other"].map(id=>({id,role:"assistant",content:id,extra:{chromaLikeness:true,hiddenFromAI:id==="hidden"}}));
 for(const manual of [true,false]){
  let recent;
  await plan({provider:"redpill",textKey:"x",writer:"test"},rows,[{id:"p"}],"roleplay",null,async(_,opts)=>{
    recent=JSON.parse(JSON.parse(opts.body).messages.at(-1).content).recent;
    return Response.json({choices:[{message:{content:'{"picture":false}'}}]});
  },{},manual,null,{includeReply:"wanted"});
  assert.deepEqual(recent.map(r=>r.content),manual?["wanted"]:[]);
 }
});
test("the latest-reply controls append, preview the selected image and require replacement consent",async()=>{
 const shared={serverRuntime:{enabled:true,protocol:"native-v1",revision:"r",scope:"all"},serverWorkerStatus:{pictureActions:1}};
 const buttons=new Map(),media=[1,2].map(i=>({type:"image",galleryId:String(i),url:"/api/gallery/file/a/"+i+".png",name:"Character picture",prompt:"Garden"}));
 let selected,preview,confirmed=false,serial=0;
 const env={chatId:"a",smart:{append(){}},node:tag=>{
   const n={style:{},append(){},replaceChildren(){}};
   if(tag==="img")preview=n;
   return n;
 },label:(_p,_t,c)=>selected=c,options(){},button:(_p,t,fn)=>{buttons.set(t,fn);return {};},
 serverStore:{get:async()=>shared,patch:async patch=>Object.assign(shared,patch)},parse:x=>x,isReply:()=>true,
 recentTurns:async()=>[{id:"r",role:"assistant",content:"Park",extra:{chromaLikeness:true,likenessCast:["p"],attachments:media}}],
 chatArena:async()=>"roleplay",window:{confirm:()=>confirmed},uid:()=>String(++serial),imgPath:x=>x,
 logStep(){},dockerProgress(){},note(){},serverModeLine:{}};
 runInNewContext(ui.slice(ui.indexOf("function picturePermission"),ui.indexOf('button(smart,"Preview who')),env);
 const click=prefix=>[...buttons].find(([name])=>name.startsWith(prefix))[1]();
 await click("📷 Picture");assert.equal(shared["serverManual/a"].action,"append");
 delete shared["serverManual/a"];
 await click("Regenerate or");assert.equal(preview.src,media[1].url);
 selected.value="0";selected.onchange();assert.equal(preview.src,media[0].url);
 await click("Replace picture");assert.equal(shared["serverManual/a"],undefined);
 confirmed=true;await click("Replace picture");
 assert.equal(shared["serverManual/a"].target.galleryId,"1");
 assert.equal(shared["serverManual/a"].confirm,true);
});
test("manual planning passes camera preferences and separates current tracker data",async()=>{
 let messages;
 await plan({provider:"redpill",textKey:"x",writer:"test",style:"auto"},[],[{id:"p"}],"roleplay",null,async(_,opts)=>{
   messages=JSON.parse(opts.body).messages;
   return Response.json({choices:[{message:{content:'{"picture":false}'}}]});
 },{},true,null,{pov:true,tracker:{location:"garden"}});
 assert.match(messages[0].content,/cinematic story still/);assert.match(messages[0].content,/first-person/);
 assert.equal(JSON.parse(messages.at(-1).content).tracker.location,"garden");
});
