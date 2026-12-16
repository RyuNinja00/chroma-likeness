import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Ledger,jobKey} from "../ledger.mjs";
import {Worker,manualRequest,quietHours,reservedTime} from "../worker.mjs";
import {closetPatch,wardrobe} from "../wardrobe.mjs";
const card={id:"p",data:{extensions:{chromaLikenessCloset:{o1:{title:"Coat",outfit:"Blue wool coat",picture:"old-picture"}},chromaLikenessFriends:{f1:{name:"Friend",closet:{o2:{title:"Hat",outfit:"Brown wool hat"}}}}}}};
test("wardrobe patch targets only selected card or friend",()=>{
 const p=closetPatch(card,"p~friend~f1",{o2:{title:"Winter hat"}});
 assert.deepEqual(p.body.data.extensions,{chromaLikenessFriends:{f1:{closet:{o2:{title:"Winter hat"}}}}});
 assert.throws(()=>closetPatch(card,"p~friend~fmissing",{}),/Friend does not exist/);
});
test("wear and clear affect only selected character state and require drain",async()=>{
 const shared={serverRuntime:{enabled:true,scope:"all",paused:true,pauseToken:"token",revision:"r"},serverWorkerStatus:{drainedToken:"token",drainedRevision:"r",at:Date.now()},"state/a":{outfits:{q:"Gray coat"},outfitKeys:{q:"o3"},location:"Park"}};
 const api={extension:async()=>({id:"e"}),storage:async()=>shared,chats:async()=>[{id:"a",mode:"conversation"}],chat:async()=>({characterIds:["p","q"]}),character:async()=>card,patch:async(_e,p)=>Object.assign(shared,p)};
 await wardrobe(api,{action:"wear",chatId:"a",person:"p",key:"o1"});
 assert.equal(shared["state/a"].outfitKeys.p,"o1");
 assert.equal(shared["state/a"].outfits.q,"Gray coat");
 await wardrobe(api,{action:"clear",chatId:"a",person:"p"});
 assert.equal(shared["state/a"].outfits.p,undefined);
 assert.equal(shared["state/a"].location,"Park");
 shared.serverRuntime.paused=false;
 await assert.rejects(wardrobe(api,{action:"wear",chatId:"a",person:"p",key:"o1"}),/Pause native worker/);
});
test("save edit and remove verify card writes and preserve other items",async()=>{
 const c=structuredClone(card),shared={serverRuntime:{enabled:true,scope:"all",paused:true,pauseToken:"t",revision:"r"},serverWorkerStatus:{drainedToken:"t",drainedRevision:"r",at:Date.now()}};
 const api={extension:async()=>({id:"e"}),storage:async()=>shared,chats:async()=>[{id:"a",mode:"conversation"}],chat:async()=>({characterIds:["p"]}),character:async()=>c,patch:async(_e,p)=>Object.assign(shared,p),request:async(_p,_m,b)=>{const map=c.data.extensions.chromaLikenessCloset;for(const [k,v] of Object.entries(b.data.extensions.chromaLikenessCloset)){if(v===null)delete map[k];else map[k]={...map[k],...v};}}};
 const args={chatId:"a",person:"p"};
 const saved=await wardrobe(api,{...args,action:"save",title:"Rain",outfit:"Yellow raincoat"});
 await wardrobe(api,{...args,action:"edit",key:saved.key,title:"Rain",outfit:"Green raincoat"});
 assert.equal(c.data.extensions.chromaLikenessCloset[saved.key].outfit,"Green raincoat");
 await assert.rejects(wardrobe(api,{...args,action:"remove",key:saved.key}),/confirmation/);
 await wardrobe(api,{...args,action:"remove",key:saved.key,confirm:true});
 assert.equal(c.data.extensions.chromaLikenessCloset[saved.key],undefined);
 assert.equal(c.data.extensions.chromaLikenessCloset.o1.picture,"old-picture");
});
test("reservation windows support midnight rollover and reject invalid hours",()=>{
 const ranges=quietHours("08:00-09:00,23:00-01:00");
 const at=(h,m)=>new Date(2026,0,1,h,m);
 assert.equal(reservedTime(ranges,at(8,30)),true);
 assert.equal(reservedTime(ranges,at(9,0)),false);
 assert.equal(reservedTime(ranges,at(0,30)),true);
 assert.throws(()=>quietHours("25:00-01:00"));
});
async function fixture(fn){
 const dir=await mkdtemp(join(tmpdir(),"chroma-sets-"));
 try{
 const ledger=new Ledger(dir);await ledger.init();
 const chat={id:"a",mode:"conversation",characterIds:["p"]};
 const req={id:"set1",kind:"set",scenes:["At a café","Walking in a park"],characterIds:["p"],revision:"r",at:Date.now()};
 const shared={config:{initiative:"off",charGallery:"off"},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",enabledAt:Date.now()-60000,revision:"r"},"serverManual/a":req};
 const calls=[];
 const api={extension:async()=>({id:"e"}),storage:async()=>shared,patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[chat],chat:async()=>chat,turns:async()=>[],character:async()=>({id:"p"}),upload:async()=>({id:"g"+calls.length,url:"/api/gallery/file/a/g"+calls.length+".png"}),deliver:async()=>{}};
 const providers={validate:()=>({}),profile:c=>c,plan:async(...args)=>{calls.push(args[8].scene);return{characterId:"p",prompt:"Everyday portrait"};},image:async()=>({blob:new Blob(["img"]),model:"mock"})};
 const worker=new Worker(api,ledger,providers);
 await fn({worker,ledger,shared,calls,providers,req,chat});
 }finally{await rm(dir,{recursive:true,force:true});}
}
test("native set validates sizes and conversation scope",async()=>fixture(async({req,chat,shared})=>{
 assert.equal(manualRequest(shared,[chat],"r").req.kind,"set");
 assert.equal(manualRequest(shared,[{...chat,mode:"roleplay"}],"r"),null);
 req.scenes.push("Three","Four");assert.equal(manualRequest(shared,[chat],"r"),null);
}));
test("set completes one frame per manual turn and does not repeat finished frames",async()=>fixture(async({worker,ledger,shared,calls})=>{
 await worker.tick();assert.equal(shared["serverSetProgress/a"].completed,1);assert.equal(shared["serverManual/a"].receipt,undefined);
 await worker.tick();await worker.tick();
 assert.deepEqual(calls,["At a café","Walking in a park"]);
 assert.equal(shared["serverManualResult/a"].status,"set complete");
 assert.equal(ledger.state.jobs[jobKey("set-frame","a","set1",0)].status,"done");
 assert.equal(ledger.state.jobs[jobKey("set-frame","a","set1",1)].status,"done");
 delete shared["serverManualResult/a"];worker.manualLast=false;await worker.tick();assert.equal(calls.length,2);
}));
test("set stops on declined frame instead of proceeding",async()=>fixture(async({worker,providers,shared,calls})=>{
 providers.plan=async()=>{calls.push("declined");return null;};
 await worker.tick();assert.equal(shared["serverManualResult/a"].status,"set stopped: skipped");
 await worker.tick();await worker.tick();assert.equal(calls.length,1);
}));

test("set resumes at next frame after worker restart",async()=>fixture(async({worker,ledger,shared,calls,providers})=>{
 await worker.tick();const fresh=new Ledger(ledger.dir);await fresh.init();await fresh.recoverInterrupted();
 const restarted=new Worker(worker.api,fresh,providers);await restarted.tick();
 assert.deepEqual(calls,["At a café","Walking in a park"]);
 assert.equal(shared["serverManualResult/a"].status,"set complete");
}));
test("a reserved provider window leaves set queued without a claim",async()=>fixture(async({worker,ledger,shared,calls})=>{
 const now=new Date(), minute=now.getHours()*60+now.getMinutes();
 worker.quiet=[{start:minute,end:(minute+2)%1440}];
 await worker.tick();assert.equal(calls.length,0);assert.deepEqual(ledger.state.jobs,{});
 assert.equal(shared["serverManualResult/a"],undefined);
}));

test("wardrobe audit and repair reconcile only the selected character",async()=>{
 const shared={serverRuntime:{enabled:true,scope:"all",paused:true,pauseToken:"token",revision:"r"},serverWorkerStatus:{drainedToken:"token",drainedRevision:"r",at:Date.now()},"state/a":{outfits:{p:"Old coat",q:"Gray coat"},outfitKeys:{p:"o1",q:"o3"},location:"Park"}};
 const api={extension:async()=>({id:"e"}),storage:async()=>shared,chats:async()=>[{id:"a",mode:"conversation"}],chat:async()=>({characterIds:["p","q"]}),character:async()=>card,patch:async(_e,p)=>Object.assign(shared,p)};
 const args={chatId:"a",person:"p"};
 assert.equal((await wardrobe(api,{...args,action:"audit"})).status,"description differs");
 assert.equal((await wardrobe(api,{...args,action:"repair"})).status,"synchronized");
 assert.equal(shared["state/a"].outfits.p,"Blue wool coat");
 assert.equal(shared["state/a"].outfits.q,"Gray coat");
 assert.equal(shared["state/a"].location,"Park");
 shared["state/a"].outfitKeys.p="omissing";
 assert.equal((await wardrobe(api,{...args,action:"repair"})).status,"unsaved description");
 assert.equal(shared["state/a"].outfits.p,"Blue wool coat");
 assert.equal(shared["state/a"].outfitKeys.p,undefined);
});
test("wardrobe state update must be confirmed by a readback",async()=>{
 const shared={serverRuntime:{enabled:true,scope:"all",paused:true,pauseToken:"t",revision:"r"},serverWorkerStatus:{drainedToken:"t",drainedRevision:"r",at:Date.now()}};
 const api={extension:async()=>({id:"e"}),storage:async()=>shared,chats:async()=>[{id:"a",mode:"conversation"}],chat:async()=>({characterIds:["p"]}),character:async()=>card,patch:async()=>{}};
 await assert.rejects(wardrobe(api,{action:"wear",chatId:"a",person:"p",key:"o1"}),/not confirmed/);
});
test("wardrobe edit refuses concurrent closet changes",async()=>{
 const shared={serverRuntime:{enabled:true,scope:"all",paused:true,pauseToken:"t",revision:"r"},serverWorkerStatus:{drainedToken:"t",drainedRevision:"r",at:Date.now()}};
 let reads=0,writes=0;
 const api={extension:async()=>({id:"e"}),storage:async()=>shared,chats:async()=>[{id:"a",mode:"conversation"}],chat:async()=>({characterIds:["p"]}),character:async()=>{const row=structuredClone(card);if(++reads>1)row.data.extensions.chromaLikenessCloset.o1.title="New title";return row;},request:async()=>{writes++;}};
 await assert.rejects(wardrobe(api,{action:"edit",chatId:"a",person:"p",key:"o1",title:"Coat",outfit:"Red wool coat"}),/changed while editing/);
 assert.equal(writes,0);
});
