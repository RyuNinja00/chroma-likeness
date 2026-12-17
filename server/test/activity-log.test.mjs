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
  [{picture:false},false,"writer declined photo"],
  [{picture:false},true,"state update only"],
  [{picture:true,characterId:"p",prompt:"Pat with a teenager"},false,"prompt rejected by validation"]
 ]){
  const fetcher=async()=>Response.json({choices:[{message:{content:JSON.stringify(decision)}}]});
  let reason;
  const result=await plan({provider:"redpill",writer:"model",textKey:"x"},[],[{id:"p",name:"Pat"}],"conversation",null,fetcher,{},true,null,{stateOnly,onSkip:r=>reason=r});
  assert.equal(result,null);assert.equal(reason,expected);
 }
});
