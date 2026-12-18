// Browser buttons that still call paid providers must respect server mode:
// refused while server jobs are paused, confirmed otherwise. The monitoring
// scope form shows the saved scope instead of defaulting to all chats.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const ui=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
const slice=(a,b)=>ui.slice(ui.indexOf(a),ui.indexOf(b));

function gate(shared,answer){
  const env={serverStore:{get:async()=>shared},serverData:null,logStep(){},asked:0,window:{confirm:()=>{env.asked++;return answer;}},Date};
  runInNewContext(slice("let browserSpendUntil","async function sendChat(")+"this.gate=browserSpendGate;this.reset=()=>browserSpendUntil=0;",env);
  return env;
}

test("browser mode never asks",async()=>{
  const env=gate({serverRuntime:{enabled:false}},false);
  await env.gate("picture");assert.equal(env.asked,0);
});

test("paused server jobs refuse browser-side paid calls",async()=>{
  const env=gate({serverRuntime:{enabled:true,paused:true}},true);
  await assert.rejects(env.gate("picture"),/paused/);assert.equal(env.asked,0);
});

test("server mode asks once, then the approval covers the rest of the button press",async()=>{
  const env=gate({serverRuntime:{enabled:true}},true);
  await env.gate("writing call");await env.gate("picture");await env.gate("picture");
  assert.equal(env.asked,1);
  env.reset();await env.gate("picture");assert.equal(env.asked,2);
  const no=gate({serverRuntime:{enabled:true}},false);
  await assert.rejects(no.gate("picture"),/Cancelled/);
});

test("every browser-side paid path goes through the gate",()=>{
  const body=name=>ui.slice(ui.indexOf(name),ui.indexOf("\n}\n",ui.indexOf(name)));
  assert.match(body("async function sendChat("),/browserSpendGate\(/);
  assert.match(body("async function renderPictureOnce("),/browserSpendGate\("picture"\)/);
  assert.match(body("async function animatePictureNow("),/browserSpendGate\(/);
});

test("the scope form shows the saved scope and never starts on all chats",()=>{
  assert.doesNotMatch(ui,/serverScopeSelect\.value = "all"/);
  const select={value:"selected"},ids={value:""};
  const env={serverScopeSelect:select,serverIdsInput:ids,serverScopeTouched:false};
  runInNewContext("var serverScopeTouched=false;"+ui.slice(ui.indexOf("function showSavedScope"),ui.indexOf("\n}\n",ui.indexOf("function showSavedScope"))+3)+"this.show=showSavedScope;this.touch=()=>serverScopeTouched=true;",env);
  env.show({enabled:true,scope:"list",chatIds:["a","b"]});
  assert.equal(select.value,"list");assert.equal(ids.value,"a, b");
  env.show({enabled:true,scope:"selected",chatIds:["c"]});
  assert.equal(select.value,"list");assert.equal(ids.value,"c");
  env.show({enabled:true,scope:"all",chatIds:[]});assert.equal(select.value,"all");
  env.touch();select.value="selected";env.show({enabled:true,scope:"all"});assert.equal(select.value,"selected");
});
