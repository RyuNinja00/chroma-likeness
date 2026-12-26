import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {Ledger,jobKey} from "../ledger.mjs";
import {Worker,manualRequest} from "../worker.mjs";
import {profile,plan,initialPortrait,imageRequest} from "../providers.mjs";

const card={id:"p",data:{name:"Sam",description:"Adult, age 31",extensions:{
  imageAppearanceEnabled:true,imageAppearance:"old shared face",chromaLikenessSharedBackup:{imageAppearanceEnabled:true,imageAppearance:"author description"},
  chromaLikenessCloset:{o1:{outfit:"old coat",nativeConditioning:{}}},
  chromaLikenessProfile:{version:1,anchor:{revision:"one",bytes:"YQ==",mime:"image/png"},learning:{one:{traits:"old face"}},ratings:{a:{direction:"up",keys:["eyes"]}}},
  chromaLikenessFriends:{f1:{name:"Robin",appearance:"Adult with glasses"}}
}}};
const request=(overrides={})=>({id:"x",revision:"r",kind:"retry",confirm:true,characterIds:["p"],anchorRevision:"one",at:Date.now(),...overrides});
test("retry requires confirmed solo character and explicit heart revision or null",()=>{
  for(const bad of [{confirm:false},{characterIds:["p","q"]},{characterIds:[]},{anchorRevision:undefined},{anchorRevision:123}]){
    assert.equal(manualRequest({"serverManual/c":request(bad)},[{id:"c"}],"r"),null);
  }
  assert.ok(manualRequest({"serverManual/c":request({anchorRevision:null})},[{id:"c"}],"r"));
});
test("first portrait extracts only authored appearance, including a recurring friend",()=>{
  assert.equal(profile(card).appearance,"old shared face");
  const fresh=initialPortrait(card,"p");
  assert.match(fresh.appearance,/author description Adult, age 31/);
  assert.equal(initialPortrait({id:"p",data:{age:16}},"p"),null);
  assert.deepEqual([fresh.refs,fresh.closet,fresh.focus,fresh.traits],[[],[],[],""]);
  assert.equal(initialPortrait(card,"p~friend~f1").appearance,"Adult with glasses");
  assert.throws(()=>initialPortrait(card,"p~friend~missing"));
  const accepted=structuredClone(card);
  accepted.data.extensions.chromaLikenessProfile.learning.one.freshPortrait=true;
  assert.equal(profile(accepted).appearance,"author description");
});
async function run(fn,mode="roleplay"){
  const dir=await mkdtemp(join(tmpdir(),"portrait-"));
  try{
    const ledger=new Ledger(dir);await ledger.init();
    const chat={id:"c",mode,characterIds:["p"]};
    const shared={config:{daily:"on",story:"off"},serverRuntime:{protocol:"native-v1",enabled:true,revision:"r",scope:"all",enabledAt:Date.now()-99999},
      "serverManual/c":request(),"state/c":{outfits:{p:"old coat"},outfitKeys:{p:"o1"}}};
    const calls=[],prompts=[];
    const api={storage:async()=>shared,extension:async()=>"ext",patch:async(_,patch)=>Object.assign(shared,patch),
      chats:async()=>[chat],chat:async()=>chat,character:async()=>card,
      upload:async()=>{calls.push("gallery");return {id:"g",url:"/api/gallery/file/c/g.png"};},
      turns:async()=>{calls.push("history");return [];},deliver:async()=>calls.push("post")};
    const cfg={provider:"nanogpt",gen:"create",edit:"edit",writer:"mock"};
    const worker=new Worker(api,ledger,{validate:()=>cfg,profile,plan:async(...args)=>{
      calls.push("plan");
      args[5]=async(_,options)=>{
        const data=JSON.parse(JSON.parse(options.body).messages[1].content);
        prompts.push(data);
        const answer={picture:true,characterId:data.requestedCast[0],prompt:"A solo adult portrait in a sweater"};
        return Response.json({choices:[{message:{content:JSON.stringify(answer)}}]});
      };
      return plan(...args);
    },image:async(config,p,person)=>{
      const req=imageRequest(config,p,person);
      calls.push([req.model,req.references]);
      return {blob:new Blob(["photo"],{type:"image/png"}),model:req.model};
    }});
    worker.quiet=[];
    await fn({shared,calls,worker,ledger,prompts});
  }finally{await rm(dir,{recursive:true,force:true});}
}
for(const mode of ["roleplay","game","conversation"])test("gallery-only retry in "+mode+" uses generation once, without a reply, outfit or old identity",()=>run(async({worker,shared,ledger,calls,prompts})=>{
  const removed=[];
  worker.spool={capacity:async()=>{},save:async()=>"saved",remove:async id=>removed.push(id)};
  await worker.tick();
  const id=jobKey("retry","c","x");
  assert.deepEqual(calls,["plan",["create",[]],"gallery"]);
  assert.deepEqual(removed,[id]);
  assert.equal(ledger.state.jobs[id].status,"done");
  assert.deepEqual(ledger.state.cursors,{});
  assert.equal(shared["serverManualResult/c"].status,"done");
  assert.deepEqual(shared["serverPortrait/c"],{id:"x",person:"p",galleryId:"g",path:"/api/gallery/file/c/g.png",anchorRevision:"one"});
  assert.equal(shared["state/c"].outfitKeys.p,"o1");
  assert.equal(shared["photos/p"],undefined);
  assert.equal(shared["lastScene/c/p"],undefined);
  assert.deepEqual(prompts[0].recent,[]);
  assert.doesNotMatch(JSON.stringify(prompts[0]),/old coat|old shared|old face|YQ==/);
  // A lost receipt can be rebuilt from the job without resubmission.
  delete shared["serverManualResult/c"];delete shared["serverPortrait/c"];worker.manualLast=false;
  await worker.tick();
  assert.equal(shared["serverPortrait/c"].galleryId,"g");
  assert.equal(calls.length,3);
  shared["serverManual/c"]=request({id:"next"});worker.manualLast=false;
  await worker.tick();
  assert.notEqual(prompts[0].requestedScene,prompts[1].requestedScene);
  assert.equal(shared["serverPortrait/c"].id,"next");
},mode));
test("cancelled, out-of-scope and stale portraits never submit",()=>run(async({worker,shared,calls})=>{
  for(const changes of [{id:"cancel"},{id:"outside",characterIds:["other"]},{id:"stale",anchorRevision:null}]){
    shared["serverManualCancel/c"]={id:"cancel"};
    shared["serverManual/c"]=request(changes);worker.manualLast=false;
    await worker.tick();
    assert.equal(shared["serverManualResult/c"].status,changes.id==="cancel"?"cancelled":"skipped");
  }
  assert.deepEqual(calls,[]);assert.equal(shared["serverPortrait/c"],undefined);
}));
test("declined portrait keeps last candidate and never falls back to an edit",()=>run(async({worker,shared,calls})=>{
  shared["serverPortrait/c"]={id:"old"};
  worker.providers.plan=async()=>null;
  await worker.tick();
  assert.deepEqual(calls,[]);assert.equal(shared["serverPortrait/c"].id,"old");
  assert.equal(shared["serverManualResult/c"].status,"skipped");
}));
test("group cards cannot become a solo portrait, but a selected member still can",()=>{
 const group=structuredClone(card);group.data.extensions.chromaLikenessGroup=true;
 assert.equal(initialPortrait(group,"p"),null);
 assert.equal(initialPortrait(group,"p~friend~f1").name,"Robin");
});
