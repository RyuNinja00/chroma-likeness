// One photo set control: with server mode on it queues a set on the Docker worker
// in any chat type (2–4 photos, optional shot list, premise or dare).
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const ui=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
const between=(a,b)=>ui.slice(ui.indexOf(a),ui.indexOf(b,ui.indexOf(a)));

function setup({arena="conversation",shots="",scene="",size="3",photoSets=2,turns=[{id:"m",role:"assistant",content:"She smiles.",extra:{}}]}={}){
  const shared={serverRuntime:{enabled:true,protocol:"native-v1",revision:"r",scope:"all"},serverWorkerStatus:{pictureActions:1,photoSets}};
  const env={chatId:"a",shared,setShots:{value:shots},setSize:{value:size},prompt:{value:scene},
    serverStore:{get:async()=>shared,patch:async p=>Object.assign(shared,p)},
    chatArena:async()=>arena,recentTurns:async()=>turns,isReply:m=>["assistant","narrator","character","model"].includes(m?.role),
    checkPhotoReply:m=>{if(!["assistant","narrator","character","model"].includes(m?.role))throw Error("Choose a completed, visible character reply.");return {};},uid:()=>"q",dockerProgress(){},logStep(){},note(){},serverModeLine:{},window:{confirm:()=>true},parse:x=>x};
  runInNewContext(between("function picturePermission","function checkPhotoReply")+between("function setRequest","const setButton")+"this.setRequest=setRequest;this.queue=queueServerSet;",env);
  return env;
}

test("the old disabled-in-server-mode error is gone and one button serves both runtimes",()=>{
  assert.doesNotMatch(ui,/Use the server photo set control/);
  assert.doesNotMatch(ui,/Queue everyday photo set on server/);
  assert.match(ui,/\["4", "4 photos"\]/);
  assert.match(between('button(create, "Send dare','// ---------- Wardrobe'),/queueServerSet\(shared, chatId, c, null, \{ count: 3, dare, replyId \}\)/);
});

test("a set planned from the scene field or the chat uses the chosen size",async()=>{
  const env=setup({scene:"A day at the lake",size:"4"});
  await env.queue(env.shared,"a",{id:"p"},null,env.setRequest());
  const req=env.shared["serverManual/a"];
  assert.equal(req.kind,"set");assert.equal(req.count,4);assert.equal(req.premise,"A day at the lake");assert.equal(req.scenes,undefined);
});

test("a shot list sets the size; Roleplay sets attach to the latest reply",async()=>{
  const env=setup({arena:"roleplay",shots:"At a café\nWalking\nReading"});
  await env.queue(env.shared,"a",{id:"p"},{id:"q"},env.setRequest());
  const req=env.shared["serverManual/a"];
  assert.deepEqual([...req.scenes],["At a café","Walking","Reading"]);assert.equal(req.count,undefined);
  assert.equal(req.replyId,"m");assert.deepEqual([...req.characterIds],["p","q"]);
  assert.throws(()=>setup({shots:"Only one"}).setRequest(),/2–4 shots/);
});

test("an older worker is told to update instead of half-working",async()=>{
  const env=setup({photoSets:null});
  await assert.rejects(env.queue(env.shared,"a",{id:"p"},null,env.setRequest()),/0\.7\.0/);
});

test("Another, Picture her in it and the Activity log use the worker in server mode",async()=>{
  const body=name=>ui.slice(ui.indexOf(name),ui.indexOf("\n}\n",ui.indexOf(name)));
  assert.match(body("async function anotherShot("),/queueServerScene\(shared, chat, c, [^)]*\{ follow: \{ path, caption \} \}\)/);
  assert.match(body("async function pictureOutfit("),/\{ outfitKey: item\.key \}/);
  const shared={serverRuntime:{enabled:true,protocol:"native-v1",revision:"r",scope:"all"},serverWorkerStatus:{pictureActions:1}};
  const env={chatId:"a",shared,serverStore:{get:async()=>shared,patch:async p=>Object.assign(shared,p)},chatArena:async()=>"roleplay",
    recentTurns:async()=>[{id:"m",role:"assistant",content:"She smiles.",extra:{attachments:[{type:"image"}]}}],
    checkPhotoReply:m=>m.extra,isPictured:e=>!!e.attachments?.length,uid:()=>"q",dockerProgress(){},logStep(){},serverModeLine:{},window:{confirm:()=>true}};
  runInNewContext(between("function picturePermission","function checkPhotoReply")+body("async function queueServerScene(")+"\n}\nthis.q=queueServerScene;",env);
  await env.q(shared,"a",{id:"p"},"Scene",{outfitKey:"o1"});
  const req=shared["serverManual/a"];
  assert.equal(req.kind,"scene");assert.equal(req.outfitKey,"o1");assert.equal(req.replyId,"m");assert.equal(req.action,"append");
});

test("server.34: a Roleplay dare attaches to her newest reply, not to the dare just posted",async()=>{
  const turns=[{id:"m",role:"assistant",content:"She smiles.",extra:{attachments:[{type:"image"}]}},{id:"u",role:"user",content:"I dare you to…",extra:{chromaLikenessDare:true}}];
  const env=setup({arena:"roleplay",turns});
  await env.queue(env.shared,"a",{id:"p"},null,{count:3,dare:"I dare you to…"});
  assert.equal(env.shared["serverManual/a"].replyId,"m","server.33 checked the dare itself and refused");
  // The button finds the reply before posting the dare, so the order can't break it either.
  const button=between('button(create, "Send dare','// ---------- Wardrobe');
  assert.ok(button.indexOf("setReplyFor(chatId, true)")<button.indexOf('"POST"'));
  const plain=setup({arena:"roleplay",turns});
  await assert.rejects(plain.queue(plain.shared,"a",{id:"p"},null,{count:3}),/completed, visible character reply/,"an ordinary set still needs the newest message to be her reply");
  const empty=setup({arena:"game",turns:[turns[1]]});
  await assert.rejects(empty.queue(empty.shared,"a",{id:"p"},null,{count:3,dare:"x"}),/first reply/);
});
