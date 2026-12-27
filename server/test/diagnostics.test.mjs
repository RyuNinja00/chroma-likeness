// The server test buttons run the worker's own writer or image settings, are
// counted against the allowance and are refused while server jobs are paused.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Ledger} from "../ledger.mjs";
import {Worker} from "../worker.mjs";
import {writerPing} from "../providers.mjs";

async function fixture(fn){
  const dir=await mkdtemp(join(tmpdir(),"chroma-diag-"));
  try{
    const ledger=new Ledger(dir);await ledger.init();
    const shared={config:{},serverRuntime:{enabled:true,protocol:"native-v1",scope:"list",chatIds:[],revision:"r",enabledAt:Date.now()}};
    const api={extension:async()=>({id:"e"}),storage:async()=>shared,patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[]};
    const sent=[];
    const providers={validate:()=>({provider:"nanogpt",writer:"server-writer",textKey:"docker-key",gen:"gen-model",imageProvider:"venice"}),
      image:async(_cfg,p)=>{sent.push(p.prompt);return {blob:new Blob(["x".repeat(2048)]),model:"gen-model"};}};
    const worker=new Worker(api,ledger,providers);
    worker.diagnosticFetcher=async(url,opts)=>{sent.push({url,key:opts.headers.authorization||opts.headers.Authorization,body:JSON.parse(opts.body)});return Response.json({choices:[{message:{content:'{"ok":true}'}}]});};
    await fn({worker,ledger,shared,sent});
  }finally{await rm(dir,{recursive:true,force:true});}
}

test("the server writer test uses Docker's key and model and counts one text attempt",async()=>fixture(async({worker,ledger,shared,sent})=>{
  shared.serverDiagnostic={id:"d1",kind:"writer",revision:"r",at:Date.now()};
  await worker.tick();
  assert.equal(shared.serverDiagnosticResult.status,"ok");assert.match(shared.serverDiagnosticResult.detail,/server-writer answered/);
  assert.equal(sent[0].body.model,"server-writer");assert.match(sent[0].key,/docker-key/);
  assert.deepEqual(ledger.usage(),{claims:1,text:1,image:0});
  await worker.tick();assert.equal(sent.length,1,"the same request never runs twice");
}));

test("the server picture test makes one image without posting it",async()=>fixture(async({worker,ledger,shared,sent})=>{
  shared.serverDiagnostic={id:"d2",kind:"image",revision:"r",at:Date.now()};
  await worker.tick();
  assert.equal(shared.serverDiagnosticResult.status,"ok");assert.match(shared.serverDiagnosticResult.detail,/not posted/);
  assert.equal(sent.length,1);assert.equal(ledger.usage().image,1);
}));

test("paused jobs or a spent allowance refuse the test without a provider call",async()=>fixture(async({worker,shared,sent})=>{
  shared.serverRuntime.paused=true;shared.serverDiagnostic={id:"d3",kind:"writer",revision:"r",at:Date.now()};
  await worker.tick();assert.equal(shared.serverDiagnosticResult.status,"refused");
  shared.serverRuntime.paused=false;worker.providerLimits={text:0,image:0};shared.serverDiagnostic={id:"d4",kind:"writer",revision:"r",at:Date.now()};
  await worker.tick();assert.match(shared.serverDiagnosticResult.detail,/allowance/);
  assert.equal(sent.length,0);
}));

test("a failing provider is reported, not retried",async()=>fixture(async({worker,shared})=>{
  worker.diagnosticFetcher=async()=>new Response("nope",{status:401});
  shared.serverDiagnostic={id:"d5",kind:"writer",revision:"r",at:Date.now()};
  await worker.tick();
  assert.equal(shared.serverDiagnosticResult.status,"failed");assert.match(shared.serverDiagnosticResult.detail,/401/);
}));

test("writerPing switches off Venice's system prompt",async()=>{
  let body;await writerPing({provider:"venice",writer:"w",textKey:"k"},async(_u,o)=>{body=JSON.parse(o.body);return Response.json({choices:[{message:{content:"ok"}}]});});
  assert.deepEqual(body.venice_parameters,{include_venice_system_prompt:false});assert.equal(body.max_tokens,40);
});

test("the extension queues server tests and shows each result once",async()=>{
  const {readFileSync}=await import("node:fs"),{runInNewContext}=await import("node:vm");
  const ui=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
  const code=ui.slice(ui.indexOf("let shownDiagnostic"),ui.indexOf('button(dockerBox,"Check saved models on Docker'));
  const shared={serverWorkerStatus:{runtime:"node",at:Date.now(),diagnostics:1},serverRuntime:{enabled:true,revision:"r"}};
  const logs=[];
  const env={serverStore:{get:async()=>shared,patch:async p=>Object.assign(shared,p)},uid:()=>"t1",dockerTestLine:{textContent:""},logStep:m=>logs.push(m),Date};
  runInNewContext(code+"this.queue=queueDiagnostic;this.show=showDiagnostic;",env);
  await env.queue("writer");
  assert.deepEqual({...shared.serverDiagnostic,at:0},{id:"t1",kind:"writer",revision:"r",at:0});
  await assert.rejects(env.queue("writer"),/already waiting/);
  shared.serverDiagnosticResult={id:"t1",kind:"writer",status:"ok",detail:"fine",workerVersion:"0.7.0"};
  env.show(shared);env.show(shared);
  assert.equal(logs.filter(x=>/Server writer test: ok/.test(x)).length,1);
  await assert.rejects(env.queue("models"),/0\.17\.0/);
  shared.serverWorkerStatus.modelChecks=1;
  await env.queue("models");assert.equal(shared.serverDiagnostic.kind,"models");
  shared.serverWorkerStatus.diagnostics=undefined;delete shared.serverDiagnostic;
  await assert.rejects(env.queue("image"),/0\.7\.0/);
});
