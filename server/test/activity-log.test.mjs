import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {plan} from "../providers.mjs";
import {Ledger} from "../ledger.mjs";
const source=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
function monitor(logLines){
  const body=source.slice(source.indexOf("const workerStates ="),source.indexOf("function logText()"));
  return runInNewContext(body+"recordWorkerJobs",{logLines,logStep:(msg,level,t)=>logLines.push({msg,level,t})});
}
test("worker history replays provider stages once, including across reloads and clears",()=>{
 const ledger=new Ledger("/unused");
 ledger.state.jobs.abcdefabcdef1234={kind:"scene",status:"done",textSubmittedAt:10,imageSubmittedAt:11,updated:12,prompt:"secret"};
 const snapshot={runtime:"node",recentJobs:ledger.recent()};
 const lines=[],record=monitor(lines);
 record(snapshot);record(snapshot);monitor(lines)(snapshot);
 assert.deepEqual(lines.map(l=>l.t),[10,11,12]);
 assert.match(lines[2].msg,/scene · done/);
 assert.doesNotMatch(JSON.stringify(lines),/secret/);
 lines.length=0;record(snapshot);assert.equal(lines.length,0);
});
test("the existing Activity log displays the worker age check without private fields",()=>{
 const ledger=new Ledger("/unused");
 ledger.state.jobs.abcdefabcdef1234={kind:"auto-frame",status:"skipped",updated:12,
   stage:"prompt rejected by validation",error:"Age check flagged the writer's prompt for photo 2 of 3. No image submitted for this job.",
   prompt:"private scene",match:"private match"};
 const lines=[];
 monitor(lines)({runtime:"node",recentJobs:ledger.recent()});
 assert.match(lines[0].msg,/skipped \(prompt rejected by validation\).*Age check.*photo 2 of 3/);
 assert.doesNotMatch(lines[0].msg,/private|writer: /);
});
test("legacy skips, unknown fields and error handling",()=>{
 const lines=[],record=monitor(lines);
 const job={id:"123456789abc",at:123,status:"skipped",kind:"secret",stage:"secret"};
 record({runtime:"node",recentJobs:[job]});
 assert.match(lines[0].msg,/reason unavailable/);
 record({runtime:"node",recentJobs:[{...job,status:"needs-review",stage:"planning",httpStatus:401}]});
 assert.equal(lines[1].level,"error");assert.match(lines[1].msg,/HTTP 401/);
 assert.doesNotMatch(JSON.stringify(lines),/secret/);
});
test("planner reports bounded skip reasons without changing its decisions",async()=>{
 for(const [decision,stateOnly,expected] of [
  [{picture:false},false,"writer declined requested photo"],
  [{picture:false},true,"state update only"],
  [{picture:true,characterId:"p",prompt:"Pat with a teenager"},false,"prompt rejected by validation"]
 ]){
  const fetcher=async()=>Response.json({choices:[{message:{content:JSON.stringify(decision)}}]});
  let reason;
  const result=await plan({provider:"redpill",writer:"model",textKey:"x"},[],[{id:"p",name:"Pat"}],"conversation",null,fetcher,{},true,null,{stateOnly,onSkip:r=>reason=r});
  assert.equal(result,null);assert.equal(reason,expected);
 }
});
test("writer reasons and the worker version reach the Activity log as plain text",()=>{
 const lines=[];
 const body=source.slice(source.indexOf("const workerStates ="),source.indexOf("function logText()"));
 const ctx={logLines:lines,logStep:(msg,level,t)=>lines.push({msg,level,t})};
 const {record,version}=runInNewContext(body+"({record:recordWorkerJobs,version:logWorkerVersion})",ctx);
 record({runtime:"node",recentJobs:[{id:"abcdefabcdef",at:5,status:"skipped",kind:"reply",stage:"writer declined requested photo",writerReason:"no one\nvisible"}]});
 assert.match(lines[0].msg,/skipped \(writer declined requested photo\) · writer: “no one visible”/);
 version({runtime:"node",workerVersion:"0.6.2"});version({runtime:"node",workerVersion:"0.6.2"});
 assert.equal(lines.filter(l=>/Docker worker version 0\.6\.2/.test(l.msg)).length,1);
 version({runtime:"node"});
 assert.match(lines.at(-1).msg,/before 0\.6\.2 \(update the Docker worker/);
});

test("server.34: no check-in yet reads as version not reported, not as an old worker",()=>{
  const src=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
  const body=src.slice(src.indexOf("function workerVersionOf"),src.indexOf("\n}\n",src.indexOf("function workerVersionOf"))+3);
  const env={};runInNewContext(body+"this.v=workerVersionOf;",env);
  assert.equal(env.v({}),"version not reported yet");
  assert.equal(env.v(undefined),"version not reported yet");
  assert.equal(env.v({runtime:"node"}),"before 0.6.2");
  assert.equal(env.v({runtime:"node",workerVersion:"0.9.1"}),"0.9.1");
});
