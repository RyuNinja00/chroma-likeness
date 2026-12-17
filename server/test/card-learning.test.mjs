import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import {parse} from "../api.mjs";
import {profile,traitKeys} from "../providers.mjs";
import {readLibrary} from "../outfit-references.mjs";
const src=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
function part(start,end){
  const i=src.indexOf(start),j=src.indexOf(end,i);
  assert.ok(i>=0&&j>i,start);return src.slice(i,j);
}
const functions=part("function imgPath(","const dbPromise")+
  part("function readProfile(","async function portableImage(")+
  part("function unpackProfile(","async function writeAnchor(")+
  part("async function portraitProfile(","const transferBox=")+
  part("async function findSourceCards(","button(searchActions,");
const path="/api/gallery/file/c/g.png",votePath="/api/gallery/file/c/v.png";
const old={mime:"image/png",bytes:"YQ==",url:"/api/gallery/file/c/old.png",revision:"one"};
const prior={version:1,anchor:old,extras:[{...old,url:"/api/gallery/file/c/extra.png"}],
  learning:{one:{traits:"old notes",manual:true,features:{eyes:"blue"}},previous:{traits:"unrelated"}},
  ratings:{[votePath]:{direction:"up",keys:["eyes"]},"/api/gallery/file/c/other.png":{direction:"up",keys:["hair"],anchorRevision:"previous"}}};
const source={name:"Sam",character_version:"1",extensions:{secret:"private",chromaLikenessProfile:prior,
  chromaLikenessCloset:{o1:{outfit:"green coat",title:"coat",nativeOutfitReferences:{version:1,preferredId:"r",items:[{id:"r",chatId:"c",galleryId:"g",rating:"up",note:"green"}]},
    nativeConditioning:{provider:"venice"},nativeGuidance:{jobId:"private"},nativeProposal:{description:"draft"},
    nativeOutfitHistory:[{description:"blue coat",at:100}],votes:{[votePath]:"up"}},
    o2:{outfit:"brown shoes"}}}};
const target={name:"Sam",description:"edited writing",character_version:"2",extensions:{favorite:true,chromaLikenessCloset:{o2:{outfit:"new shoes"}}}};
// Marinara's character PATCH merges nested records but replaces arrays and nulls.
function merge(dst,patch){
  for(const [key,value] of Object.entries(patch)){
    const record=x=>x&&typeof x==="object"&&!Array.isArray(x);
    if(record(value)&&record(dst[key]))merge(dst[key],value);
    else dst[key]=structuredClone(value);
  }
}
function fixture(){
  const rows={a:structuredClone(source),b:structuredClone(target)},writes=[],prompts=[];
  const shared={serverRuntime:{enabled:true,revision:"v",protocol:"native-v1",scope:"all"},serverWorkerStatus:{portraitRetry:true}};
  const ctx={URL,Blob,location:{origin:"https://example.test"},atob,parse,enc:encodeURIComponent,traitKeys,profileField:"chromaLikenessProfile",
    chatId:"c",characterSelect:{value:"b"},cards:[{id:"b",name:"Sam"}],own:"chroma-likeness",refCache:new Map(),
    sourceFile:{files:[]},sourceCard:{value:"a"},includeOutfits:{checked:true},includeLikeness:{checked:true},
    serverStore:{get:async()=>structuredClone(shared),patch:async patch=>Object.assign(shared,structuredClone(patch))},
    serverDrained:()=>true,window:{confirm:msg=>{prompts.push(msg);return true;}},uid:()=>"fresh",logStep:()=>{},note:()=>{},paint:async()=>{},
    portraitImage:{complete:true,naturalWidth:50,getAttribute:()=>path},showPortrait:()=>{},chatCast:async()=>ctx.cards,
    getPicture:async()=>null,portableImage:async()=>({mime:"image/png",bytes:"Yg=="}),
    host:async(url,method,body)=>{
      if(url==="/chats/c")return {characterIds:["b"]};
      if(url==="/gallery/c")return [{id:"g",url:path,provider:"chroma-likeness"}];
      const id=url.split("/").at(-1);
      if(method==="PATCH"){writes.push(structuredClone(body));merge(rows[id],body.data);}
      return {id,data:JSON.stringify(rows[id])};
    }};
  runInNewContext(functions,ctx);
  return {ctx,shared,rows,writes,prompts};
}
test("copy learning across chats preserves authored fields and older card, verifies active learned features and outfit feedback",async()=>{
  const {ctx,rows,writes,prompts}=fixture();
  await ctx.copyCardLearning();
  assert.equal(writes.length,1);
  assert.match(prompts[0],/Sam 1 \[a\][\s\S]+Sam 2 \[b\]/);
  assert.deepEqual(rows.a,source);
  assert.equal(rows.b.description,"edited writing");
  assert.equal(rows.b.extensions.favorite,true);
  assert.doesNotMatch(JSON.stringify(writes),/unrelated|secret|nativeConditioning|nativeProposal|nativeGuidance|private/);
  const learned=profile({id:"b",data:rows.b});
  assert.equal(learned.refs.length,2);assert.deepEqual(learned.focus,["eyes"]);
  assert.match(learned.traits,/old notes/);
  const {o1,o2}=rows.b.extensions.chromaLikenessCloset;
  assert.equal(o2.outfit,"new shoes");assert.equal(o1.nativeOutfitHistory[0].at,100);
  assert.equal(readLibrary(o1).items[0].rating,"up");
  await assert.rejects(ctx.copyCardLearning(),/Nothing new/);assert.equal(writes.length,1);
});
test("native Marinara and compatible card JSON recover learning without an old library ID",async()=>{
  for(const envelope of [{type:"marinara_character",version:1,data:{spec:"chara_card_v2",data:source}},{spec:"chara_card_v2",data:source}]){
    const {ctx,rows}=fixture();
    delete rows.a;ctx.sourceCard.value="";ctx.sourceFile.files=[{name:"old.json",text:async()=>JSON.stringify(envelope)}];
    ctx.includeOutfits.checked=false;
    await ctx.copyCardLearning();
    assert.equal(rows.b.extensions.chromaLikenessProfile.anchor.revision,"one");
    assert.deepEqual(rows.b.extensions.chromaLikenessCloset,target.extensions.chromaLikenessCloset);
  }
});
test("transfer refuses mixed identities but permits a wardrobe-only copy",async()=>{
  const {ctx,rows,writes}=fixture();
  const other={version:1,anchor:{...old,bytes:"Yw=="}};
  rows.b.extensions.chromaLikenessProfile=other;
  await assert.rejects(ctx.copyCardLearning(),/different learning/);
  ctx.includeLikeness.checked=false;await ctx.copyCardLearning();
  assert.equal(writes.length,1);assert.equal(rows.b.extensions.chromaLikenessProfile.anchor.bytes,"Yw==");
});
test("cancel, same card, changed source or target and active worker cannot commit a transfer",async()=>{
  for(const id of ["a","b"]){
    const {ctx,rows,writes}=fixture();
    ctx.window.confirm=()=>false;await ctx.copyCardLearning();
    ctx.window.confirm=()=>{rows[id].extensions.chromaLikenessCloset.o2.outfit="changed";return true;};
    await assert.rejects(ctx.copyCardLearning(),/changed/);
    ctx.serverDrained=()=>false;await assert.rejects(ctx.copyCardLearning(),/Pause/);
    ctx.sourceCard.value="b";await assert.rejects(ctx.copyCardLearning(),/different cards/);
    assert.equal(writes.length,0);
  }
});
test("unsafe import keys, external pictures and unsupported versions fail without a write",async()=>{
  for(const alter of [p=>p.version=5,p=>p.anchor.url="https://example.org/a",p=>p.learning.one.traits=JSON.parse('{"__proto__":{"foo":1}}')]){
    const {ctx,rows,writes}=fixture();alter(rows.a.extensions.chromaLikenessProfile);
    await assert.rejects(ctx.copyCardLearning());assert.equal(writes.length,0);
  }
});
test("old-card search uses the bounded character API and excludes the selected target",async()=>{
  const {ctx}=fixture();
  Object.assign(ctx,{sourceSearch:{value:"S & M"},nextSourcePage:{},sourceOffset:0,sourceQuery:"",options:(_,items)=>ctx.optionsSeen=items});
  const calls=[];
  ctx.host=async url=>{calls.push(url);return {items:[{id:"a",data:source},{id:"b",data:target}],hasMore:true};};
  await ctx.findSourceCards();await ctx.findSourceCards(true);
  assert.equal(calls[1],"/characters?limit=20&offset=2&search=S%20%26%20M");
  assert.equal(ctx.optionsSeen.length,2);assert.equal(ctx.optionsSeen[1][0],"a");
});
test("retry sends only the subject and revision, waits for confirmation and rejects duplicates",async()=>{
  const {ctx,rows,shared}=fixture();rows.b.extensions.chromaLikenessProfile=structuredClone(prior);
  ctx.window.confirm=()=>false;await ctx.queuePortrait();assert.equal(shared["serverManual/c"],undefined);
  ctx.window.confirm=()=>true;await ctx.queuePortrait();
  const req=shared["serverManual/c"];
  assert.equal(req.kind,"retry");assert.equal(req.anchorRevision,"one");assert.deepEqual(req.characterIds,["b"]);
  assert.doesNotMatch(JSON.stringify(req),/old notes|bytes/);
  await assert.rejects(ctx.queuePortrait(),/already queued/);
});
test("accepting a retry separates legacy ratings, notes and extras, and restore reactivates the prior revision",async()=>{
  const {ctx,rows,shared}=fixture();rows.b.extensions.chromaLikenessProfile=structuredClone(prior);
  shared["serverPortrait/c"]={id:"job",person:"b",galleryId:"g",path,anchorRevision:"one"};
  await ctx.acceptPortrait();
  const active=()=>profile({id:"b",data:rows.b});
  assert.deepEqual(active().refs,["data:image/png;base64,Yg=="]);assert.deepEqual(active().focus,[]);assert.equal(active().traits,"");
  assert.equal(rows.b.extensions.chromaLikenessProfile.ratings[votePath].anchorRevision,"one");
  await assert.rejects(ctx.acceptPortrait(),/Heart changed/);
  await ctx.restorePortrait();
  assert.equal(active().refs.length,2);assert.deepEqual(active().focus,["eyes"]);assert.match(active().traits,/old notes/);
  assert.deepEqual(rows.b.extensions.chromaLikenessCloset,target.extensions.chromaLikenessCloset);
  await assert.rejects(ctx.restorePortrait(),/No previous/);
});
test("first-ever portrait needs the correct person, gallery row and current preview",async()=>{
  const {ctx,writes,shared}=fixture();
  const candidate=shared["serverPortrait/c"]={id:"job",person:"a",galleryId:"g",path,anchorRevision:null};
  await assert.rejects(ctx.acceptPortrait(),/preview/);
  candidate.person="b";candidate.galleryId="stale";await assert.rejects(ctx.acceptPortrait(),/gallery/);
  candidate.galleryId="g";ctx.portraitImage.complete=false;await assert.rejects(ctx.acceptPortrait(),/preview/);
  assert.equal(writes.length,0);
  ctx.portraitImage.complete=true;await ctx.acceptPortrait();assert.equal(writes.length,1);
});
