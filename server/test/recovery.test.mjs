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
