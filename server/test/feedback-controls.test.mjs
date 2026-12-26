// Run just the extension's request builders with plain data and a fake store.
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import {selectEvidence} from "../clothing-learning.mjs";
const src=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
function control(name,end,context){
 const start=src.indexOf("async function "+name+"(");
 assert.ok(start>=0);const stop=src.indexOf(end,start);assert.ok(stop>start);
 return runInNewContext("("+src.slice(start,stop)+")",context);
}
const field=value=>({value});
test("client clothing batch confirms the exact server evidence and restore binds both descriptions",async()=>{
 const refs=Array.from({length:7},(_,i)=>({chatId:i===6?"other":"a",rating:i===3?"down":"up",note:"",id:"r"+i,galleryId:"g"+i}));
 const item={key:"o1",outfit:"New",nativeOutfitHistory:[{description:"Old coat",at:17}],
  nativeOutfitReferences:{version:1,items:refs,preferredId:"r2"}};
 let req,accepted=false;
 const ctx={outfitHistory:runInNewContext(src.slice(src.indexOf("function outfitHistory("),src.indexOf("function changeDescription("))+"outfitHistory"),chatId:"a",uid:()=>"id",characterSelect:field("p"),nativeWardrobeLoaded:{chat:"a",person:"p",items:[item]},
   serverStore:{get:async()=>({serverRuntime:{enabled:true,scope:"all",revision:"r",pauseToken:"p"}}),
   patch:async p=>{req=structuredClone(p["serverWardrobe/a"]);}},nativeRefItems:field("r3"),nativeWardrobeItems:field("o1"),
   serverDrained:()=>true,nativeWardrobeStatus:{},window:{confirm:()=>accepted}};
 const queue=control("queueWardrobe","\nfor(const [actionName",ctx);
 await queue("learn-batch");assert.equal(req,undefined);accepted=true;await queue("learn-batch");
 assert.deepEqual(req.evidence,selectEvidence(item,"a","r3",true).map(r=>[r.id,r.galleryId,r.rating]));
 assert.equal(req.evidence.length,4);assert.equal(req.confirm,true);
 await queue("restore-description");assert.equal(req.historyAt,17);assert.equal(req.outfit,"Old coat");assert.equal(req.currentDescription,"New");
 delete item.nativeOutfitHistory;item.prevOutfit="Old shirt";
 await queue("restore-description");assert.equal(req.historyAt,0);assert.equal(req.outfit,"Old shirt");
});
test("client likeness request only publishes IDs after confirmation and blocks a second pending request",async()=>{
 const shared={serverRuntime:{enabled:true,revision:"r",scope:"all",protocol:"native-v1"},serverWorkerStatus:{likenessLearning:true},
   "photos/p":[{path:"/pic",chat:"a",learnId:"test",anchorRevision:"v",id:"g"}]};
 const ctx={chatId:"a",uid:()=>"id",serverStore:{get:async()=>shared,patch:async p=>Object.assign(shared,p)},
   note:()=>{},window:{confirm:()=>false}};
 const queue=control("queueLikeness","\nasync function rate(",ctx);
 const submit=()=>queue("p",{revision:"v",votes:{},bytes:"sensitive"},"/pic","up");
 await submit();assert.equal(shared["serverLikeness/a"],undefined);
 ctx.window.confirm=()=>true;await submit();
 assert.equal(shared["serverLikeness/a"].jobId,"test");assert.doesNotMatch(JSON.stringify(shared["serverLikeness/a"]),/sensitive/);
 await assert.rejects(submit(),/previous comparison/);
});

test("browser outfit edits share the native history format and discovery undo protects saved data",()=>{
 const history=readFileSync(new URL("../outfit-history.mjs",import.meta.url),"utf8").replace(/^export /gm,"");
 assert.ok(src.includes(history));
 const pristine=runInNewContext(src.slice(src.indexOf("function untouchedFriend("),src.indexOf('button(castBox,"Undo discovery'))+"untouchedFriend");
 const friend={name:"Ren",auto:true,foundIn:"here",appearance:"Short hair"};
 assert.equal(pristine(friend,"Ren"),true);
 for(const update of [{name:"Other"},{auto:false},{profile:{}},{closet:{}},{notes:"Keep this"}])
   assert.equal(pristine({...friend,...update},"Ren"),false);
});
