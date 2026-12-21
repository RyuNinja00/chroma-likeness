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
const step=async(w,n=1)=>{for(let i=0;i<n;i++){w.manualLast=false;await w.tick();}};
async function fixture(fn){
 const dir=await mkdtemp(join(tmpdir(),"chroma-sets-"));
 try{
 const ledger=new Ledger(dir);await ledger.init();
 const chat={id:"a",mode:"conversation",characterIds:["p"]};
 const req={id:"set1",kind:"set",scenes:["At a café","Walking in a park"],characterIds:["p"],revision:"r",at:Date.now()};
 const shared={config:{initiative:"off",charGallery:"off"},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",enabledAt:Date.now()-60000,revision:"r"},"serverManual/a":req};
 const calls=[],images=[],delivered=[],refsSeen=[];
 const api={extension:async()=>({id:"e"}),storage:async()=>shared,patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[chat],chat:async()=>chat,turns:async()=>[],character:async()=>({id:"p"}),
  upload:async()=>({id:"g"+(images.length-1),url:"/api/gallery/file/a/g"+(images.length-1)+".png"}),
  deliver:async(_chat,target,_person,_row,_prompt,job,_pictured,text,how)=>{delivered.push({target,text,how,job});}};
 const providers={validate:()=>({}),profile:c=>({...c,refs:[]}),
  plan:async(...args)=>{
   const set=args[9]?.set;
   if(set){const n=set.scenes?.length||set.count;calls.push(set.scenes||set.premise||set.dare);
     return {set:true,caption:set.dare?"Dare accepted":"",shots:Array.from({length:n},(_,i)=>({characterId:"p",characterIds:["p"],prompt:"shot "+(i+1),ratio:"3:4",outfits:{},outfitKeys:{}}))};}
   calls.push(args[8].scene);return{characterId:"p",prompt:"Everyday portrait"};},
  image:async(_cfg,p,person)=>{images.push(p.prompt.split(" Continue")[0]);refsSeen.push(person.refs||[]);return {blob:new Blob(["img"]),model:"mock"};}};
 const worker=new Worker(api,ledger,providers);
 await fn({worker,ledger,shared,calls,images,delivered,refsSeen,providers,req,chat,api});
 }finally{await rm(dir,{recursive:true,force:true});}
}
test("photo sets accept 2–4 shots or a count, in every chat type",async()=>fixture(async({req,chat,shared})=>{
 assert.equal(manualRequest(shared,[chat],"r").req.kind,"set");
 assert.equal(manualRequest(shared,[{...chat,mode:"roleplay"}],"r").req.kind,"set");
 assert.equal(manualRequest(shared,[{...chat,mode:"game"}],"r").req.kind,"set");
 req.scenes.push("Three","Four");assert.equal(manualRequest(shared,[chat],"r").req.kind,"set");
 req.scenes.push("Five");assert.equal(manualRequest(shared,[chat],"r"),null);
 delete req.scenes;req.count=4;req.premise="A day at the lake";assert.equal(manualRequest(shared,[chat],"r").req.kind,"set");
 req.count=5;assert.equal(manualRequest(shared,[chat],"r"),null);
 req.count=1;assert.equal(manualRequest(shared,[chat],"r"),null);
}));
test("one writer call plans the whole set; each frame then needs only an image",async()=>fixture(async({worker,ledger,shared,calls,images})=>{
 await step(worker);
 assert.deepEqual(calls,[["At a café","Walking in a park"]]);assert.equal(images.length,0);
 assert.equal(shared["serverSetProgress/a"].completed,0);
 await step(worker);assert.equal(shared["serverSetProgress/a"].completed,1);assert.equal(shared["serverManual/a"].receipt,undefined);
await step(worker,2);
 assert.equal(calls.length,1);assert.deepEqual(images,["shot 1","shot 2"]);
 assert.equal(shared["serverManualResult/a"].status,"set complete");
 assert.equal(ledger.state.jobs[jobKey("set-frame","a","set1",0)].status,"done");
 assert.equal(ledger.state.jobs[jobKey("set-frame","a","set1",1)].status,"done");
 assert.deepEqual(ledger.usage(),{claims:3,text:1,image:2});
 delete shared["serverManualResult/a"];worker.manualLast=false;await step(worker);assert.equal(images.length,2);
}));
test("a declined set plan stops the set before any image",async()=>fixture(async({worker,providers,shared,calls,images})=>{
 providers.plan=async(...args)=>{calls.push("declined");args[9].onSkip?.("writer declined requested photo","no");return null;};
 await step(worker);assert.equal(shared["serverManualResult/a"].status,"set stopped: writer declined requested photo");
 await step(worker);await step(worker);assert.equal(calls.length,1);assert.equal(images.length,0);
}));
test("set resumes at next frame after worker restart",async()=>fixture(async({worker,ledger,shared,calls,images,providers})=>{
await step(worker,2);
 const fresh=new Ledger(ledger.dir);await fresh.init();await fresh.recoverInterrupted();
 const restarted=new Worker(worker.api,fresh,providers);await step(restarted);
 assert.equal(calls.length,1);assert.deepEqual(images,["shot 1","shot 2"]);
 assert.equal(shared["serverManualResult/a"].status,"set complete");
}));
test("four-photo sets from a premise, with the dare caption on the first photo",async()=>fixture(async({worker,req,shared,calls,images,delivered})=>{
 delete req.scenes;req.count=4;req.dare="Show me your best beach poses";
 for(let i=0;i<5;i++)await step(worker);
 assert.equal(calls.length,1);assert.equal(images.length,4);
 assert.equal(delivered[0].text,"Dare accepted");assert.equal(delivered[1].text,"");
 assert.equal(shared["serverManualResult/a"].status,"set complete");
}));
test("Conversation frames join the first photo's message",async()=>fixture(async({worker,delivered,api})=>{
 api.findMessage=async(_chat,match)=>{const m={id:"first",extra:{chromaServerJob:delivered[0]?.job}};return match(m)?m:null;};
 for(let i=0;i<3;i++)await step(worker);
 assert.equal(delivered[0].how,null);assert.equal(delivered[1].target.id,"first");assert.deepEqual(delivered[1].how,{action:"group"});
}));
test("Roleplay sets attach every frame to the chosen reply",async()=>fixture(async({worker,chat,req,delivered,api})=>{
 chat.mode="roleplay";req.replyId="m";
 const reply={id:"m",role:"assistant",content:"She poses by the lake.",createdAt:new Date(Date.now()-60000).toISOString()};
 api.turns=async()=>[reply];
 for(let i=0;i<3;i++)await step(worker);
 assert.equal(delivered.length,2);
 assert.ok(delivered.every(d=>d.target?.id==="m"&&d.how?.action==="append"));
}));
test("without a heart, later frames use the first photo as their reference",async()=>fixture(async({worker,api,providers,refsSeen})=>{
 providers.validate=()=>({edit:"editor"});
 api.response=async path=>{assert.equal(path,"/api/gallery/file/a/g0.png");return new Response(Uint8Array.of(137,80,78,71),{headers:{"content-type":"image/png"}});};
 for(let i=0;i<3;i++)await step(worker);
 assert.deepEqual(refsSeen,[[],["data:image/png;base64,iVBORw=="]]);
}));
test("a set queued by an older client keeps per-frame planning",async()=>fixture(async({worker,ledger,calls,images,shared})=>{
 await ledger.claim(jobKey("set-frame","a","set1",0),{accountingVersion:1});await ledger.mark(jobKey("set-frame","a","set1",0),"done");
 await step(worker);
 assert.deepEqual(calls,["Walking in a park"]);assert.equal(images.length,1);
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
test("Another 📸 on the server: the picked photo is a reference and the plan continues it",async()=>fixture(async({worker,req,shared,chat,providers,api,images,refsSeen})=>{
 Object.assign(req,{kind:"scene",scene:"The next photo in this series",follow:{path:"/api/gallery/file/a/pick.png",caption:"Pat on the balcony"}});delete req.scenes;
 assert.equal(manualRequest(shared,[chat],"r").req.kind,"scene");
 req.follow.path="/api/gallery/file/other/pick.png";assert.equal(manualRequest(shared,[chat],"r"),null,"only photos from this chat");
 req.follow.path="/api/gallery/file/a/../x.png";assert.equal(manualRequest(shared,[chat],"r"),null);
 req.follow.path="/api/gallery/file/a/pick.png";
 let options;providers.plan=async(...args)=>{options=args[9];return {characterId:"p",characterIds:["p"],prompt:"Pat leans on the rail",ratio:"3:4",outfits:{},outfitKeys:{}};};
 providers.validate=()=>({edit:"editor"});
 api.response=async path=>{assert.equal(path,"/api/gallery/file/a/pick.png");return new Response(Uint8Array.of(137,80,78,71),{headers:{"content-type":"image/png"}});};
 await step(worker);
 assert.deepEqual(options.previousPhoto,{cast:["p"],scene:"Pat on the balcony"});
 assert.deepEqual(refsSeen,[["data:image/png;base64,iVBORw=="]]);
 assert.equal(images[0],"Pat leans on the rail");
}));
test("Picture her in it forces the chosen saved outfit",async()=>fixture(async({worker,req,shared,providers,api})=>{
 Object.assign(req,{kind:"scene",scene:"Pat full-length",outfitKey:"o1"});delete req.scenes;
 providers.profile=c=>({...c,name:"Pat",refs:[],closet:[{key:"o1",title:"Winter",outfit:"Blue wool coat"}]});
 let planned;const plan=providers.plan;providers.plan=async(...a)=>(planned=await plan(...a));
 const deliveredPrompts=[];api.deliver=async(_c,_t,_p,_r,prompt)=>{deliveredPrompts.push(prompt);};
 await step(worker);
 assert.equal(planned.outfitKeys.p,"o1");assert.equal(planned.outfits.p,"Blue wool coat");
 assert.equal(shared["state/a"].outfitKeys.p,"o1");
}));
test("a set reports its provider cost when the provider gives one",async()=>fixture(async({worker,shared,providers,ledger})=>{
 const image=providers.image;providers.image=async(...a)=>({...(await image(...a)),cost:0.0125});
 await step(worker,3);
 assert.equal(shared["serverSetProgress/a"].cost,0.025);
 assert.equal(ledger.recent(8).find(j=>j.kind==="set-frame").cost,0.0125);
}));
test("0.9.1: Another 📸 keeps the picked photo when the heart already fills the three picture slots",async()=>fixture(async({worker,req,providers,api,refsSeen})=>{
 Object.assign(req,{kind:"scene",scene:"The next photo in this series",follow:{path:"/api/gallery/file/a/pick.png",caption:"Pat on the balcony"}});delete req.scenes;
 providers.profile=c=>({...c,refs:["heart","extra1","extra2"]});
 providers.plan=async()=>({characterId:"p",characterIds:["p"],prompt:"Pat leans on the rail",ratio:"3:4",outfits:{},outfitKeys:{}});
 providers.validate=()=>({imageProvider:"spicyapi",edit:"bytedance/seedream-5.5/edit"});
 let planSeen;const image=providers.image;providers.image=async(cfg,p,person)=>{planSeen=p;return image(cfg,p,person);};
 api.response=async()=>new Response(Uint8Array.of(137,80,78,71),{headers:{"content-type":"image/png"}});
 await step(worker);
 // 0.9.0 appended it as a fourth picture, which the SpicyAPI request then cut off.
 assert.deepEqual(refsSeen,[["heart","extra1","data:image/png;base64,iVBORw=="]]);
 assert.equal(planSeen.followPhoto,true);
}));
test("0.9.1: a job that needs review says what went wrong in the Activity log summary",async()=>fixture(async({worker,providers,ledger})=>{
 providers.image=async()=>{throw Object.assign(Error("SpicyAPI task did not complete (failed, CONTENT_POLICY)"),{detail:"flagged by moderation"});};
 await step(worker,2);
 const job=ledger.recent(8).find(j=>j.status==="needs-review");
 assert.equal(job.error,"SpicyAPI task did not complete (failed, CONTENT_POLICY): flagged by moderation");
}));
test("0.9.1: failure text never carries a key",async()=>{
 const {failureText}=await import("../worker.mjs");
 assert.equal(failureText(Error("Upstream said: invalid key sk-123456\nretry")),"Upstream said: invalid key … retry");
 assert.equal(failureText(Error("Bearer abc.def failed")),"Bearer … failed");
});
