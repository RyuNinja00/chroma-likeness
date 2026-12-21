import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {PhotoSpool} from "../recovery.mjs";
import {Ledger,jobKey} from "../ledger.mjs";
import {Worker} from "../worker.mjs";
const png=()=>new Blob([Uint8Array.from([137,80,78,71,13,10,26,10,0])],{type:"image/png"});
async function temp(fn){
 const dir=await mkdtemp(join(tmpdir(),"chroma-spool-"));
 try{await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}
}
test("spool persists checksum-verified bytes and rejects corruption or traversal",async()=>temp(async dir=>{
 const spool=new PhotoSpool(dir),id=jobKey("test");
 const meta=await spool.save(id,png());
 assert.equal(meta.bytes,9);
 assert.deepEqual(Buffer.from(await (await spool.read(id,meta)).arrayBuffer()),Buffer.from(await png().arrayBuffer()));
 assert.throws(()=>spool.path("../ledger"),/Invalid spool job ID/);
 await writeFile(spool.path(id),Buffer.alloc(9));
 await assert.rejects(spool.read(id,meta),/checksum/);
 await spool.remove(id);await spool.remove(id);
}));
test("spool fails before a paid generation if reservation exceeds quota",async()=>temp(async dir=>{
 await assert.rejects(new PhotoSpool(dir,1).capacity(),/capacity/);
}));
test("rendered job becomes reviewable after restart",async()=>temp(async dir=>{
 const l=new Ledger(dir);await l.init();const id=jobKey("test");
 await l.claim(id);const meta=await new PhotoSpool(dir).save(id,png());
 await l.mark(id,"rendered",{spool:meta});
 const fresh=new Ledger(dir);await fresh.init();await fresh.recoverInterrupted();
 assert.equal(fresh.state.jobs[id].status,"needs-review");
 assert.equal(fresh.state.jobs[id].stage,"rendered");
 assert.equal(fresh.recent()[0].recoverablePhoto,true);
}));
async function workerTest(dir,fail){
 const ledger=new Ledger(dir);await ledger.init();
 const chat={id:"a",mode:"conversation",characterIds:["p"]};
 const shared={config:{initiative:"off"},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",revision:"r",enabledAt:Date.now()-1000},"serverManual/a":{id:"q",kind:"scene",scene:"Garden portrait",characterIds:["p"],revision:"r",at:Date.now()}};
 const api={extension:async()=>({id:"ext"}),storage:async()=>shared,patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[chat],chat:async()=>chat,character:async()=>({id:"p"}),upload:async()=>{if(fail)throw Error("connection lost");return{id:"g",url:"/api/gallery/file/a/g.png"}},deliver:async()=>{}};
 let images=0;
 const providers={validate:()=>({}),profile:c=>c,plan:async()=>({characterId:"p",prompt:"Garden portrait"}),image:async()=>{images++;return {blob:png(),model:"test"};}};
 const w=new Worker(api,ledger,providers);w.spool=new PhotoSpool(dir);
 await w.tick();
 const id=jobKey("scene","a","q"),j=ledger.state.jobs[id];
 assert.equal(images,1);
 if(fail){assert.equal(j.status,"needs-review");assert.ok(j.spool);assert.equal((await w.spool.read(id,j.spool)).size,9);}
 else{assert.equal(j.status,"done");assert.equal(j.spool,null);assert.equal(await w.spool.capacity(),0);}
}
test("upload failure retains photo without retrying provider",async()=>temp(dir=>workerTest(dir,true)));
test("successful delivery removes saved photo",async()=>temp(dir=>workerTest(dir,false)));

test("spool capacity includes existing image and temporary file bytes",async()=>temp(async dir=>{
 const spool=new PhotoSpool(dir),id=jobKey("capacity");
 await spool.save(id,png());
 await writeFile(spool.path(jobKey("temporary"))+".tmp",Buffer.alloc(7));
 assert.equal(await spool.capacity(),16);
 await assert.rejects(new PhotoSpool(dir,30*1024*1024+15).capacity(),/capacity/);
}));

async function recoveryFixture(dir) {
 const ledger=new Ledger(dir); await ledger.init();
 const id=jobKey("lost","a"), spool=new PhotoSpool(dir), meta=await spool.save(id,png());
 await ledger.claim(id,{chat:"a",kind:"scene",accountingVersion:1});
 await ledger.mark(id,"needs-review",{stage:"uploading",spool:meta,error:"upload failed"});
 const control={protocol:"native-v1",scope:"selected",chatIds:["a"],revision:"r",paused:true,pauseToken:"pause",enabled:true};
 const shared={config:{},serverRuntime:control};
 const uploads=[];
 const api={extension:async()=>({id:"ext"}),storage:async()=>structuredClone(shared),
   patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[{id:"a",mode:"conversation"},{id:"b",mode:"conversation"}],
   upload:async(...args)=>{uploads.push(args);return {id:"g",url:"/api/gallery/file/a/g.png"};}};
 const worker=new Worker(api,ledger,{});worker.spool=spool;
 let serial=0;
 const ask=async(overrides={})=>{
   shared.serverPhotoRecovery={id:"req"+(++serial),revision:"r",pauseToken:"pause",chat:"a",action:"restore",
     confirm:true,job:id.slice(0,12),at:Date.now(),...overrides};
   await worker.tick();
   return shared.serverPhotoRecoveryResult;
 };
 return {id,ledger,worker,ask,api,uploads,shared,control,spool,meta};
}

test("paused recovery is scoped, verified and gallery-only, including after a lost receipt",async()=>temp(async dir=>{
 const {id,ledger,ask,api,worker,uploads,shared,spool,meta}=await recoveryFixture(dir);
 await ledger.claim(jobKey("other"),{chat:"b"});await ledger.mark(jobKey("other"),"needs-review",{spool:meta});
 const usage=ledger.usage();
 const list=await ask({action:"list"});
 assert.equal(list.total,1);
 assert.equal(list.photos[0].id,id.slice(0,12));
 assert.doesNotMatch(JSON.stringify(list),/digest|upload failed/);
 assert.equal(shared.serverWorkerStatus.galleryRecovery,1);
 assert.equal(uploads.length,0);
 const result=await ask();
 assert.equal(result.status,"restored");
 assert.equal(result.path,"/api/gallery/file/a/g.png");
 assert.equal(uploads[0][0],"a");
 assert.equal(uploads[0][1].size,9);
 assert.deepEqual(ledger.usage(),usage);
 assert.deepEqual(ledger.state.cursors,{});
 assert.equal(ledger.state.jobs[id].status,"gallery-only");
 assert.equal((await spool.read(id,meta)).size,9);
 delete shared.serverPhotoRecoveryResult;
 const fresh=new Ledger(dir);await fresh.init();
 const restarted=new Worker(api,fresh,{});restarted.spool=spool;
 await restarted.tick();
 assert.equal(shared.serverPhotoRecoveryResult.status,"restored");
 assert.equal((await ask()).status,"existing");
 assert.equal((await ask({action:"list"})).photos[0].path,result.path);
 assert.equal(uploads.length,1);
}));
test("gallery recovery never repeats an ambiguous upload, even after a restart",async()=>temp(async dir=>{
 const {worker,shared,api,ask,spool,id}=await recoveryFixture(dir);
 let calls=0;
 api.upload=async()=>{calls++;throw Error("lost response");};
 assert.equal((await ask()).status,"uncertain");
 const fresh=new Ledger(dir);await fresh.init();worker.ledger=fresh;
 delete shared.serverPhotoRecoveryResult;
 await worker.tick();
 assert.equal((await ask()).status,"uncertain");
 assert.equal(calls,1);
 assert.ok((await ask({action:"list"})).photos[0].uncertain);
 assert.ok(await spool.read(id,fresh.state.jobs[id].spool));
}));
test("invalid, stale, out-of-scope and corrupt recovery requests cannot upload",async()=>temp(async dir=>{
 const {ask,uploads,spool,id,control,shared,worker}=await recoveryFixture(dir);
 assert.equal(await ask({pauseToken:"previous"}),undefined);
 assert.equal(await ask({revision:"previous"}),undefined);
 assert.equal((await ask({confirm:false})).status,"invalid");
 assert.equal((await ask({at:1})).status,"expired");
 assert.equal((await ask({chat:"b"})).status,"unavailable");
 control.scope="all";
 assert.equal((await ask({chat:"b"})).status,"unavailable");
 assert.equal((await ask({job:"../"})).status,"invalid");
 const read=spool.read.bind(spool);
 spool.read=async(...args)=>{shared.serverRuntime.paused=false;return read(...args);};
 assert.equal((await ask()).status,"expired");
 control.paused=true;
 worker.spool.read=read;
 await writeFile(spool.path(id),Buffer.alloc(9));
 assert.equal((await ask()).status,"unreadable");
 assert.equal(uploads.length,0);
}));
test("recovery links a known upload and rejects ambiguous short IDs",async()=>temp(async dir=>{
 const {ask,ledger,uploads,id,meta}=await recoveryFixture(dir);
 await ledger.mark(id,"gallery-only",{galleryId:"g",galleryUrl:"/api/gallery/file/a/g.png"});
 assert.equal((await ask()).status,"existing");
 const second=id.slice(0,12)+"0".repeat(52);
 await ledger.claim(second,{chat:"a"});await ledger.mark(second,"needs-review",{spool:meta});
 assert.equal((await ask()).status,"unavailable");
 assert.equal(uploads.length,0);
}));
