import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ledger,jobKey } from "../ledger.mjs";
import { Worker,nextChat } from "../worker.mjs";
import { profile,profiles,wardrobeState,plan } from "../providers.mjs";
const friendId="owner~friend~f123";
const card={id:"owner",data:{name:"Morgan",extensions:{
 chromaLikenessProfile:{version:1,anchor:{bytes:"YQ==",mime:"image/png",revision:"one"}},
 chromaLikenessCloset:{o1:{title:"Winter coat",outfit:"Blue wool coat",at:10},o2:{outfit:"Gray jacket",auto:true,at:20}},
 chromaLikenessFriends:{f123:{name:"Taylor",appearance:"Brown hair",profile:{version:1,anchor:{bytes:"Yg==",mime:"image/png",revision:"two"},learning:{two:{traits:"Short hair",features:{eyes:"green"}}},ratings:{a:{direction:"down",keys:["eyes"]}}},closet:{o3:{title:"Raincoat",outfit:"Yellow raincoat",at:15}}},fbroken:{name:"Broken",profile:{version:1,anchor:{bytes:"?",mime:"image/png"}}},invalid:{name:"Invalid slot"}}
}}};
test("friend identity, feedback and wardrobe are read from the correct nested profile",()=>{
 const people=profiles(card);
 assert.deepEqual(people.map(p=>p.id),["owner",friendId]);
 const friend=people[1];
 assert.equal(friend.owner,"owner");assert.equal(friend.name,"Taylor");
 assert.equal(friend.refs[0],"data:image/png;base64,Yg==");
 assert.match(friend.traits,/eyes: green/);
 assert.equal(friend.closet[0].key,"o3");assert.equal(people[0].closet[0].key,"o1");
 assert.throws(()=>profile(card,"missing"),/Unknown recurring friend/);
});
test("saved wardrobe edits take precedence over stale chat text",()=>{
 const state=wardrobeState({outfits:{owner:"Old coat"},outfitKeys:{owner:"o1",[friendId]:"deleted"}},profiles(card));
 assert.equal(state.outfits.owner,"Blue wool coat");assert.equal(state.outfitKeys.owner,"o1");assert.equal(state.outfitKeys[friendId],undefined);
});
test("planner only resolves real saved wardrobe keys",async()=>{
 const cfg={provider:"nanogpt",writer:"test",textKey:"test"};
 const people=profiles(card);
 const response={picture:true,characterId:friendId,prompt:"Taylor walking in the rain",outfitKeys:{[friendId]:"o3"},outfits:{[friendId]:"Old coat"}};
 let input;
 const fetcher=async(_u,o)=>{input=JSON.parse(JSON.parse(o.body).messages[1].content);return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(response)}}]}));};
 const p=await plan(cfg,[],people,"conversation",null,fetcher);
 assert.equal(p.outfits[friendId],"Yellow raincoat");assert.equal(p.outfitKeys[friendId],"o3");
 assert.equal(input.characters[1].wardrobe[0].key,"o3");
 response.outfitKeys[friendId]="o1";
 const bad=await plan(cfg,[],people,"conversation",null,fetcher);
 assert.equal(bad.outfitKeys[friendId],undefined);
});
test("friend scene uses owning character as speaker and mirrors once per owner",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"chroma-cast-"));
 try{
  const ledger=new Ledger(dir);await ledger.init();
  const chat={id:"chat",mode:"conversation",characterIds:["owner"]};
  const shared={config:{initiative:"off"},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",enabledAt:Date.now()-120000,revision:"r"},"serverManual/chat":{id:"q",kind:"scene",scene:"Friends at a park",characterIds:[friendId,"owner"],revision:"r",at:Date.now()}};
  let reads=0;const mirrored=[];
  const api={extension:async()=>({id:"ext"}),storage:async()=>shared,patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[chat],chat:async()=>chat,character:async(id)=>{assert.equal(id,"owner");reads++;return card;},upload:async()=>({id:"g",url:"/api/gallery/file/chat/g.png"}),deliver:async(_c,_r,speaker,_row,_p,_id,cast)=>{assert.equal(speaker,"owner");assert.deepEqual(cast,[friendId,"owner"]);},mirrorCharacter:async(id)=>mirrored.push(id)};
  const providers={validate:()=>({}),profile,plan:async(_c,_t,people)=>{assert.deepEqual(people.map(p=>p.id),[friendId,"owner"]);return{characterId:friendId,characterIds:[friendId,"owner"],prompt:"Park portrait",outfits:{[friendId]:"Yellow raincoat"},outfitKeys:{[friendId]:"o3"}};},image:async()=>({blob:new Blob(["image"]),model:"test"})};
  const worker=new Worker(api,ledger,providers);await worker.tick();
  assert.equal(reads,1);assert.deepEqual(mirrored,["owner"]);
  assert.equal(shared["state/chat"].outfitKeys[friendId],"o3");
  assert.equal(shared["photos/"+friendId].length,1);
  assert.equal(shared["photos/owner"].length,1);
  assert.deepEqual(shared["copied/owner"],["/api/gallery/file/chat/g.png"]);
  assert.equal(ledger.state.jobs[jobKey("scene","chat","q")].status,"done");
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("stable round-robin survives changed chat list activity order and new chats",()=>{
 const a={id:"a"},b={id:"b"},c={id:"c"},d={id:"d"};
 assert.equal(nextChat([c,b,a],"").id,"a");
 assert.equal(nextChat([a,c,b],"a").id,"b");
 assert.equal(nextChat([d,a,c,b],"b").id,"c");
 assert.equal(nextChat([a,b,c,d],"c").id,"d");
 assert.equal(nextChat([c,b,a],"d").id,"a");
 assert.equal(nextChat([],"a"),null);
});

test("a worn outfit survives a large wardrobe and a writer echo without its key",async()=>{
 const closet=Object.fromEntries(Array.from({length:50},(_,i)=>["o"+i,{title:"Item "+i,outfit:"Coat "+i,at:i}]));
 const state={outfitKeys:{p:"o1"}};
 const people=profiles({id:"p",data:{extensions:{chromaLikenessCloset:closet}}},profile,state.outfitKeys);
 assert.equal(people[0].closet.length,40);assert.equal(people[0].closet[0].key,"o1");
 let input;
 const mock=async(url,opts)=>{
   input=JSON.parse(JSON.parse(opts.body).messages[1].content);
   return Response.json({choices:[{message:{content:JSON.stringify({picture:true,characterId:"p",prompt:"In the park",outfits:{p:"coat 1"}})}}]});
 };
 const planned=await plan({provider:"nanogpt",writer:"w",textKey:"t"},[],people,"conversation",null,mock,state);
 assert.equal(input.characters[0].wardrobe[0].key,"o1");
 assert.equal(planned.outfitKeys.p,"o1");
});
test("changed chats are visited first, quiet chats still get every fourth turn",async()=>{
 const {pickChat}=await import("../worker.mjs");
 const t=x=>new Date(x).toISOString();
 const chats=["a","b","c","d","e"].map((id,i)=>({id,updatedAt:t(1000+i)}));
 const seen=new Map(chats.map(c=>[c.id,Date.parse(c.updatedAt)]));
 chats[3].updatedAt=t(9000);
 assert.equal(pickChat(chats,"a",seen,1).id,"d","the chat with a new reply jumps the rotation");
 seen.set("d",9000);
 assert.equal(pickChat(chats,"d",seen,2).id,"e","nothing changed: plain rotation");
 chats[0].updatedAt=t(9500);
 assert.equal(pickChat(chats,"b",seen,3).id,"c","every fourth pick follows the rotation");
 assert.equal(pickChat(chats.map(({id})=>({id})),"b",new Map(),1).id,"c","no activity times: plain rotation");
});
