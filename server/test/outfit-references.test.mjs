import test from "node:test";
import assert from "node:assert/strict";
import {readLibrary,changeLibrary,galleryReference} from "../outfit-references.mjs";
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
