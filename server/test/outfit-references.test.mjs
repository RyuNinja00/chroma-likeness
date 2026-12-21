import test from "node:test";
import assert from "node:assert/strict";
import {readLibrary,changeLibrary,galleryReference,auditLibrary,referenceReport} from "../outfit-references.mjs";
import {wardrobe} from "../wardrobe.mjs";
const origin="http://marinara";
const gallery=[{id:"g",url:"/api/gallery/file/a/coat.png"}];
test("reference selection only accepts local still images from the same chat",()=>{
 assert.deepEqual(galleryReference(gallery,"a","g",origin),{chatId:"a",galleryId:"g"});
 for(const url of ["https://elsewhere/api/gallery/file/a/coat.png","/api/gallery/file/b/coat.png","/api/gallery/file/a/video.mp4"]){
  assert.throws(()=>galleryReference([{id:"g",url}],"a","g",origin),/local still image/);
 }
});
test("reference catalog supports add, prefer, rating, notes, and remove",()=>{
 let lib=changeLibrary({},"reference-add",{gallery:{chatId:"a",galleryId:"g"},confirm:true});
 const id=lib.items[0].id, act=(action,args={})=>{lib=changeLibrary({nativeOutfitReferences:lib},action,{referenceId:id,...args});};
 assert.throws(()=>act("reference-add",{gallery:{chatId:"a",galleryId:"g"},confirm:true}),/already linked/);
 act("reference-prefer");assert.equal(lib.preferredId,id);
 act("reference-note",{note:"Blue wool coat"});assert.equal(lib.items[0].note,"Blue wool coat");
 act("reference-rate",{rating:"down"});assert.equal(lib.preferredId,null);
 assert.throws(()=>act("reference-prefer"),/negatively rated/);
 act("reference-rate",{rating:"up"});act("reference-prefer");act("reference-clear-preferred");assert.equal(lib.preferredId,null);
 assert.throws(()=>act("reference-remove"),/Confirm/);
 act("reference-remove",{confirm:true});assert.equal(lib.items.length,0);
});
test("malformed persisted catalog is rejected rather than silently erased",()=>{
 assert.throws(()=>readLibrary({nativeOutfitReferences:{version:2,items:[]}}),/Invalid/);
});
test("wardrobe reference updates preserve existing generator fields and verify readback",async()=>{
 const shared={serverRuntime:{enabled:true,paused:true,scope:"all",revision:"r",pauseToken:"t"},serverWorkerStatus:{drainedToken:"t",drainedRevision:"r",at:Date.now()}};
 const outfit={outfit:"Blue wool coat",picture:"legacy",votes:{legacy:"up"}};
 const card={id:"p",data:{extensions:{chromaLikenessCloset:{o1:outfit}}}};
 const api={config:{origin},extension:async()=>({id:"e"}),storage:async()=>shared,chats:async()=>[{id:"a",mode:"conversation"}],chat:async()=>({characterIds:["p"]}),character:async()=>card,gallery:async()=>gallery,request:async(_url,_method,body)=>Object.assign(outfit,body.data.extensions.chromaLikenessCloset.o1)};
 const args={chatId:"a",person:"p",key:"o1"};
 await wardrobe(api,{...args,action:"reference-add",galleryId:"g",confirm:true});
 const lib=await wardrobe(api,{...args,action:"reference-list"});
 assert.equal(lib.items.length,1);assert.equal(outfit.picture,"legacy");assert.deepEqual(outfit.votes,{legacy:"up"});
 await wardrobe(api,{...args,action:"reference-prefer",referenceId:lib.items[0].id});
 assert.equal(outfit.nativeOutfitReferences.preferredId,lib.items[0].id);
 api.request=async()=>{};
 await assert.rejects(wardrobe(api,{...args,action:"reference-remove",referenceId:lib.items[0].id,confirm:true}),/not confirmed/);
});

test("audit distinguishes missing, invalid and other-chat references",()=>{
 const items=[{id:"r1",chatId:"a",galleryId:"g",rating:"up",note:""},{id:"r2",chatId:"a",galleryId:"gone",rating:"unrated",note:""},{id:"r3",chatId:"a",galleryId:"bad",rating:"up",note:""},{id:"r4",chatId:"b",galleryId:"other",rating:"up",note:""}];
 const item={nativeOutfitReferences:{version:1,items,preferredId:"r2"}};
 const audit=auditLibrary(item,[...gallery,{id:"bad",url:"/api/gallery/file/a/movie.mp4"}],"a",origin);
 assert.deepEqual(audit.counts,{available:1,missing:1,invalid:1,otherChat:1});
 assert.equal(audit.preferredStatus,"missing");
 assert.throws(()=>changeLibrary(item,"reference-prune",{audit}),/Confirm/);
 const lib=changeLibrary(item,"reference-prune",{audit,confirm:true});
 assert.deepEqual(lib.items.map(r=>r.id),["r1","r3","r4"]);assert.equal(lib.preferredId,null);
 assert.equal(item.nativeOutfitReferences.items.length,4);
});
test("audit rejects ambiguous or malformed listing before cleanup",()=>{
 for(const rows of [null,[null],[...gallery,...gallery]])assert.throws(()=>auditLibrary({},rows,"a",origin),/gallery listing/);
});
test("duplicate persisted links and down-rated preferred references fail closed",()=>{
 const r={id:"r",chatId:"a",galleryId:"g",rating:"down",note:""};
 assert.throws(()=>readLibrary({nativeOutfitReferences:{version:1,items:[r,{...r,id:"r2"}]}}),/Duplicate/);
 assert.throws(()=>readLibrary({nativeOutfitReferences:{version:1,items:[r],preferredId:"r"}}),/Invalid preferred/);
});
test("wardrobe prune removes only missing current chat links and no gallery files",async()=>{
 const shared={serverRuntime:{enabled:true,paused:true,scope:"all",revision:"r",pauseToken:"t"},serverWorkerStatus:{drainedToken:"t",drainedRevision:"r",at:Date.now()}};
 const items=[{id:"r1",chatId:"a",galleryId:"g",rating:"up",note:"Keep"},{id:"r2",chatId:"a",galleryId:"gone",rating:"unrated",note:""},{id:"r3",chatId:"b",galleryId:"other",rating:"up",note:"Keep"}];
 const outfit={outfit:"Blue wool coat",picture:"legacy",nativeOutfitReferences:{version:1,items,preferredId:"r2"}};
 const card={id:"p",data:{extensions:{chromaLikenessCloset:{o1:outfit}}}};
 let writes=0;
 const api={config:{origin},extension:async()=>({id:"e"}),storage:async()=>shared,chats:async()=>[{id:"a",mode:"conversation"}],chat:async()=>({characterIds:["p"]}),character:async()=>card,gallery:async()=>gallery,request:async(url,method,body)=>{assert.equal(url,"/api/characters/p");assert.equal(method,"PATCH");writes++;Object.assign(outfit,body.data.extensions.chromaLikenessCloset.o1);}};
 const args={chatId:"a",person:"p",key:"o1"};
 assert.equal((await wardrobe(api,{...args,action:"reference-audit"})).counts.missing,1);assert.equal(writes,0);
 await wardrobe(api,{...args,action:"reference-prune",confirm:true});
 assert.equal(writes,1);assert.equal(outfit.picture,"legacy");assert.deepEqual(outfit.nativeOutfitReferences.items.map(r=>r.id),["r1","r3"]);
 await wardrobe(api,{...args,action:"reference-prune",confirm:true});assert.equal(writes,1);
});

test("wardrobe-wide report summarizes only saved outfits and isolates corrupt catalogs",()=>{
 const link={id:"r",chatId:"a",galleryId:"g",rating:"up",note:"Wool coat"};
 const closet={o1:{title:"Coat",outfit:"Blue coat",nativeOutfitReferences:{version:1,items:[link],preferredId:"r"}},o2:{title:"Hat",outfit:"Brown hat"},o3:{outfit:"Jacket",nativeOutfitReferences:{version:99}},ignore:{outfit:"Not an outfit key"}};
 const original=structuredClone(closet);
 const report=referenceReport(closet,gallery,"a",origin);
 assert.deepEqual(report.totals,{outfits:3,references:1,preferred:1,available:1,missing:0,invalid:0,otherChat:0,unreadable:1});
 assert.equal(report.outfits[0].references[0].note,"Wool coat");
 assert.equal(report.outfits[2].status,"unreadable catalog");
 assert.deepEqual(closet,original);
});
test("wardrobe report fails on ambiguous gallery metadata even when no outfits are saved",()=>{
 assert.throws(()=>referenceReport({},[...gallery,...gallery],"a",origin),/ambiguous/);
});
test("wardrobe reference report is read-only without worker ownership",async()=>{
 const link={id:"r",chatId:"a",galleryId:"g",rating:"up",note:"Wool coat"};
 const card={id:"p",data:{extensions:{chromaLikenessCloset:{o1:{outfit:"Blue coat",nativeOutfitReferences:{version:1,items:[link]}}}}}};
 const api={config:{origin},extension:async()=>({id:"e"}),storage:async()=>({}),chats:async()=>[{id:"a",mode:"conversation"}],chat:async()=>({characterIds:["p"]}),character:async()=>card,gallery:async()=>gallery,request:async()=>assert.fail("must not write")};
 const report=await wardrobe(api,{chatId:"a",person:"p",action:"reference-report"});
 assert.equal(report.totals.available,1);assert.equal(report.totals.references,1);
});
