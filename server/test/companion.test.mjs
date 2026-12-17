import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {Worker} from "../worker.mjs";
import {Ledger} from "../ledger.mjs";
import {resolveCompanion,companionReport,reservedTime,scheduledDelay} from "../companion.mjs";

const config={textProvider:"redpill",textModels:{redpill:{writer:"vendor/story"}},redpillKey:"client-secret",
 imageProvider:"venice",veniceModels:{gen:"scenes",edit:"portraits"},veniceKey:"browser-picture-secret"};
const pref={version:1,revision:"one",jobs:12,text:9,image:4,seconds:14,quiet:"23:00-01:00"};
const env={CHROMA_REDPILL_KEY:"worker-secret",CHROMA_VENICE_KEY:"photo-secret",CHROMA_REDPILL_VISION_MODEL:"vendor/eyes"};
const client=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
const ui=client.slice(client.indexOf("function readDockerForm("),client.indexOf("function showDockerStatus("));
const render=runInNewContext(ui+"dockerStatusText");
test("independent vision selection, key locations and reset to host defaults",()=>{
 const settings=resolveCompanion({companion:{...pref,vision:"venice",model:"vision-id"}},env);
 assert.deepEqual(settings.vision,{provider:"venice",vision:"vision-id",key:"photo-secret"});
 const report=companionReport(config,settings,env);
 assert.equal(report.writer.model,"vendor/story");assert.equal(report.image.edit,"portraits");
 assert.equal(report.vision.model,"vision-id");assert.equal(report.keys.redpill,"Docker");
 assert.doesNotMatch(JSON.stringify(report),/secret/);
 assert.equal(resolveCompanion({companion:{...pref,vision:"off"}},env).vision.provider,"off");
 assert.equal(resolveCompanion({},env).vision.vision,"vendor/eyes");
 assert.equal(companionReport(config,settings,{}).keys.redpill,"extension");
 assert.match(resolveCompanion({companion:{...pref,vision:"redpill",model:"x"}},{}).error,/Missing Docker/);
});
test("UI changes respect fixed caps, inherited limits, overnight quiet hours and backoff",()=>{
 const host={MAX_JOBS_PER_24H:"14",MAX_IMAGE_CALLS_PER_24H:"4",CHROMA_QUIET_HOURS:"10:00-11:00"};
 const s=resolveCompanion({companion:{...pref,text:null}},host);
 assert.equal(s.limit,12);assert.deepEqual(s.providerLimits,{text:12,image:4});
 for(const hour of [0,10,23])assert.ok(reservedTime(s.quiet,new Date(2026,0,1,hour,30)));
 assert.equal(reservedTime(s.quiet,new Date(2026,0,1,12,30)),false);
 assert.equal(scheduledDelay(0,s.seconds),14000);assert.equal(scheduledDelay(5,s.seconds),120000);
 for(const bad of [{jobs:15},{image:5},{seconds:1},{text:-2},{quiet:"24:00-08:00"},{vision:"custom"},{revision:""},{version:2}])
   assert.ok(resolveCompanion({companion:{...pref,...bad}},host).error);
});
test("server status distinguishes pending, stale, applied and unsupported configurations",()=>{
 const settings=resolveCompanion({companion:pref},env);
 const report=companionReport(config,settings,env);
 const s={config:{companion:pref},serverWorkerStatus:{at:1000,mode:"standby",companion:report}};
 assert.match(render(s,1500),/Docker applied/);
 assert.match(render(s,200000),/stale/);
 s.config.companion={...pref,revision:"two"};assert.match(render(s,1500),/Waiting for Docker/);
 s.config.companion=pref;
 s.serverWorkerStatus.companion=companionReport({...config,imageProvider:"comfyui"},settings,env);
 assert.match(render(s,1500),/enable shared media/);assert.doesNotMatch(render(s,1500),/applied/);
 const shared=companionReport({...config,imageProvider:"comfyui"},settings,{...env,CHROMA_SHARED_MEDIA:"1"});
 assert.equal(shared.image.provider,"comfyui");assert.equal(shared.shared,true);
});
test("form rejects malformed settings before sending and preserves blank inheritance",()=>{
 const ctx={dockerNumbers:{jobs:{value:"",min:1,max:1000}},dockerQuiet:{value:"22:00-08:00"},dockerVision:{value:"venice"},dockerModel:{value:"model"},uid:()=>"test"};
 const read=runInNewContext(ui+"readDockerForm",ctx);
 assert.deepEqual({...read()},{version:1,revision:"test",quiet:"22:00-08:00",vision:"venice",model:"model"});
 ctx.dockerNumbers.jobs.value="1.5";assert.throws(read,/jobs/);
 ctx.dockerNumbers.jobs.value="2";ctx.dockerQuiet.value="09:00-09:00";assert.throws(read,/quiet/);
 ctx.dockerQuiet.value="";ctx.dockerModel.value="";assert.throws(read,/model ID/);
});
test("one worker acknowledges new settings in standby and paused mode, rejects bad writes without spending",async()=>{
 const shared={config:{...config,companion:{...pref,vision:"off"}}};
 const api={extension:async()=>({}),storage:async()=>structuredClone(shared),patch:async(_,p)=>Object.assign(shared,p)};
 const ledger=new Ledger("/unused");
 const w=new Worker(api,ledger);
 await w.tick();assert.equal(shared.serverWorkerStatus.companion.revision,"one");
 assert.equal(w.limit,12);assert.equal(w.providerLimits.image,4);assert.equal(w.pollSeconds,14);
 assert.equal(shared.serverWorkerStatus.likenessLearning,false);
 shared.serverRuntime={enabled:true,paused:true,protocol:"native-v1",revision:"r",pauseToken:"t"};
 shared.config.companion={...pref,revision:"two",jobs:6};shared.config.textModels={redpill:{writer:"changed"}};
 await w.tick();assert.equal(w.limit,6);assert.equal(shared.serverWorkerStatus.drainedToken,"t");
 assert.equal(shared.serverWorkerStatus.companion.writer.model,"changed");
 assert.equal(shared.serverWorkerStatus.companion.revision,"two");
 shared.serverRuntime.paused=false;shared.config.companion={...pref,revision:"bad",jobs:0};
 await w.tick();assert.match(shared.serverWorkerStatus.companion.error,/MAX_JOBS/);
 assert.equal(w.limit,6);assert.deepEqual(ledger.state.jobs,{});
 shared.serverRuntime.enabled=false;delete shared.config.companion;
 await w.tick();assert.equal(w.pollSeconds,6);assert.equal(w.limit,Number(process.env.MAX_JOBS_PER_24H??24));
 assert.doesNotMatch(JSON.stringify(shared.serverWorkerStatus),/secret/);
});
test("a newer save on another device requires reloading the form",()=>{
 const check=runInNewContext(ui+"verifyDockerRevision");
 assert.throws(()=>check({config:{companion:pref}},{companion:{...pref,revision:"old"}}),/Reload/);
 check({config:{companion:pref}},{companion:pref});
 check({},config);
});
test("worker changes providers and enforces a saved limit on the next check without resetting usage",async()=>{
 const shared={config:{...config,companion:{...pref,quiet:"",image:1,vision:"off"}},
   serverRuntime:{enabled:true,protocol:"native-v1",revision:"r",scope:"all",enabledAt:1}};
 const rows=[{id:"a",createdAt:new Date(5000).toISOString(),content:"A photo",role:"assistant"}];
 const chat={id:"chat",mode:"conversation",characterIds:["p"]};
 const api={extension:async()=>({}),storage:async()=>structuredClone(shared),patch:async(_,p)=>Object.assign(shared,p),
   chats:async()=>[chat],turns:async()=>rows,chat:async()=>chat,character:async()=>({id:"p",name:"Pat"}),
   upload:async()=>({id:"g",url:"/api/gallery/file/chat/g.png"}),deliver:async()=>{}};
 const calls=[],ledger=new Ledger("/unused");
 ledger.save=async()=>{};
 const {validate,profile}=await import("../providers.mjs");
 const w=new Worker(api,ledger,{validate,profile,plan:async cfg=>{
   calls.push(cfg.writer);return {characterId:"p",prompt:"Garden"};
 },image:async()=>({blob:new Blob(["x"]),model:"gen"})});
 await w.tick();
 assert.deepEqual(calls,["vendor/story"]);
 rows.push({...rows[0],id:"b",createdAt:new Date(6000).toISOString()});
 shared.config.textProvider="nanogpt";shared.config.nanoKey="nano-secret";
 shared.config.textModels.nanogpt={writer:"other"};
 shared.config.companion.revision="two";
 await w.tick();
 assert.equal(calls.length,1);assert.equal(shared.serverWorkerStatus.budget.image.used,1);
 shared.config.companion={...shared.config.companion,image:2,revision:"three"};
 await w.tick();
 assert.deepEqual(calls,["vendor/story","other"]);
 assert.equal(shared.serverWorkerStatus.companion.revision,"three");
 assert.equal(shared.serverWorkerStatus.budget.image.used,2);
});
