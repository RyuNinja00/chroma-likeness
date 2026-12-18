import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,rm,mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn,spawnSync } from "node:child_process";
import { once } from "node:events";
import { doctor } from "../doctor.mjs";
import { Ledger,LedgerWriteError } from "../ledger.mjs";
import { boundedBody } from "../providers.mjs";
const config={textProvider:"nanogpt",imageProvider:"venice",textModels:{nanogpt:{writer:"writer"}},veniceModels:{gen:"image"},nanoKey:"secret-text",veniceKey:"secret-image"};
const fs={access:async()=>{},statfs:async()=>({bavail:100000,bsize:4096}),readFile:async()=>JSON.stringify({jobs:{},cursors:{}})};
test("doctor checks approved extension, storage, configuration and history without writes or secret output",async()=>{
 const api={extension:async()=>({id:"private-ext"}),storage:async()=>({config}),chats:async()=>[{id:"private-chat",mode:"conversation"}],turns:async()=>[{content:"private-message"}]};
 const result=await doctor(api,{},fs);
 assert.equal(result.ok,true);
 assert.ok(result.checks.some(c=>c.name==="message history"));
 assert.doesNotMatch(JSON.stringify(result),/private-|secret-/);
});
test("doctor flags missing approval and invalid budget or unreadable volume",async()=>{
 const api={extension:async()=>{throw Error("secret")},chats:async()=>[]};
 const result=await doctor(api,{MAX_JOBS_PER_24H:"0"},{...fs,access:async()=>{throw Error("secret")}});
 assert.equal(result.ok,false);
 assert.ok(result.checks.filter(c=>!c.ok).length>=3);
 assert.doesNotMatch(JSON.stringify(result),/secret/);
});
test("doctor warns when shared storage approaches upstream limit",async()=>{
 const api={extension:async()=>({id:"x"}),storage:async()=>({config,large:"x".repeat(900000)}),chats:async()=>[]};
 const result=await doctor(api,{},fs);
 assert.equal(result.checks.find(c=>c.name==="storage headroom").ok,false);
});
test("ledger write failure permanently fails closed in current process",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"chroma-ledger-failure-"));
 try{
  const ledger=new Ledger(dir);await ledger.init();
  await mkdir(join(dir,"ledger.json.tmp"));
  await assert.rejects(ledger.claim("a"),LedgerWriteError);
  assert.equal(ledger.failed,true);
  await rm(join(dir,"ledger.json.tmp"),{recursive:true});
  await assert.rejects(ledger.claim("b"),LedgerWriteError);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("provider body enforces announced and streamed size limits",async()=>{
 await assert.rejects(boundedBody(new Response("abc",{headers:{"content-length":"10"}}),4),/size limit/);
 await assert.rejects(boundedBody(new Response("abcde"),4),/size limit/);
 assert.equal((await boundedBody(new Response("abcd"),4)).toString(),"abcd");
});
test("Linux volume lock excludes another process and releases after SIGKILL",{skip:process.platform!=="linux",timeout:10000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),"chroma-flock-")),path=join(dir,"worker.lock");
 const args=["--nonblock","--no-fork","--conflict-exit-code","75",path];
 const child=spawn("flock",[...args,process.execPath,"-e",'console.log("ready");setInterval(()=>{},1000)'],{stdio:["ignore","pipe","pipe"]});
 try{
  const [chunk]=await once(child.stdout,"data");assert.match(String(chunk),/ready/);
  assert.equal(spawnSync("flock",[...args,"true"]).status,75);
  const exited=once(child,"exit");child.kill("SIGKILL");await exited;
  assert.equal(spawnSync("flock",[...args,"true"]).status,0);
 }finally{if(child.exitCode===null&&child.signalCode===null)child.kill("SIGKILL");await rm(dir,{recursive:true,force:true});}
});

test("doctor distinguishes a missing or rejected Marinara login, stops after one 401 and never echoes secrets",async()=>{
 for(const user of ["","private-user"]){
  let attempts=0;
  const denied=async()=>{attempts++;throw Object.assign(Error("private error"),{status:401})};
  const r=await doctor({extension:denied,chats:denied},{MARINARA_BASIC_USER:user,MARINARA_BASIC_PASS:"private-pass"},fs);
  assert.equal(attempts,1);assert.equal(r.ok,false);assert.equal(r.loginRequired,true);
  assert.match(r.checks[0].detail,user?/rejected/:/requires a login/);
  assert.doesNotMatch(JSON.stringify(r),/private/);
 }
});
test("a preflight before anything was saved in the extension says what to do",async()=>{
 const {doctor}=await import("../doctor.mjs");
 const api={extension:async()=>({id:"e"}),storage:async()=>({}),chats:async()=>[],turns:async()=>[]};
 const fs={access:async()=>{},statfs:async()=>({bavail:1e9,bsize:1}),readFile:async()=>{throw Object.assign(Error(),{code:"ENOENT"});}};
 const r=await doctor(api,{},fs);
 assert.match(r.checks.find(c=>c.name==="provider configuration").detail,/No Chroma settings saved yet.*Save settings/);
});
