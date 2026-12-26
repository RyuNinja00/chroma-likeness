import test from "node:test";
import assert from "node:assert/strict";
import {plan} from "../providers.mjs";

const cfg={provider:"nanogpt",writer:"example",textKey:"fake"};
const people=[{id:"p",name:"Pat"}];
const shot={characterId:"p",prompt:"Pat at the pier, blue coat."};
const answer=JSON.stringify({picture:true,...shot});
const frame={index:2,total:3};
function fixture(replies,{options={},config={},cast=people}={}){
  const calls=[];
  let retries=0;
  const fetcher=async(_url,opts)=>{
    const next=replies[calls.length];
    calls.push(JSON.parse(opts.body));
    assert.ok(next,"unexpected extra writer call");
    return Response.json({choices:[{finish_reason:next.finish||"length",message:{content:next.content,reasoning:"Private reasoning"}}],usage:next.usage});
  };
  const run=()=>plan({...cfg,...config},[],cast,"conversation",null,fetcher,{},!!options.set,null,
    {asked:true,onRetry:()=>{retries++;return true;},...options});
  return {run,calls,retries:()=>retries};
}

test("automatic photos and reference edits have room for a long completion without extra calls",async()=>{
  for(const edit of [false,true]){
    const w=fixture([{content:answer,finish:"stop"}],{options:{frame},
      config:edit?{imageProvider:"spicyapi",edit:"bytedance/seedream-5.5/edit"}:{},
      cast:edit?[{...people[0],refs:["test"]}]:people});
    assert.equal((await w.run()).characterId,"p");
    assert.equal(w.calls.length,1);
    assert.equal(w.calls[0].max_tokens,4096);
    assert.match(w.calls[0].messages[0].content,/photo 2 of 3/);
  }
});

test("reasoning writers get additional headroom without changing provider or temperature compatibility",async()=>{
  for(const writer of ["vendor/DeepSeek-R1","o3-mini","vendor/think-model","model-reasoning"]){
    const w=fixture([{content:answer,finish:"stop"}],{config:{provider:"venice",writer}});
    await w.run();
    assert.equal(w.calls[0].model,writer);
    assert.equal(w.calls[0].max_tokens,8192);
    assert.equal(w.calls[0].temperature,undefined);
    assert.deepEqual(w.calls[0].venice_parameters,{include_venice_system_prompt:false});
  }
  const plain=fixture([{content:answer}],{config:{writer:"model-non-thinking"}});
  await plain.run();
  assert.equal(plain.calls[0].max_tokens,4096);
  assert.equal(plain.calls[0].temperature,0.3);
});

test("an intact length-stopped response goes through normal validation exactly once",async()=>{
  for(const content of [answer,"\x60\x60\x60json\n"+answer+"\n\x60\x60\x60",[{type:"text",text:answer}],
    "<think>internal justification</think>\n"+answer]){
    const w=fixture([{content}]);
    const result=await w.run();
    assert.match(result.prompt,/Pat at the pier/);
    assert.doesNotMatch(result.prompt,/internal|Private/);
    assert.equal(w.calls.length,1);
  }
  const w=fixture([{content:JSON.stringify({picture:true,...shot,prompt:"Pat with a child"})}]);
  assert.equal(await w.run(),null);
  assert.equal(w.calls.length,1);
  const wrong=fixture([{content:JSON.stringify({picture:true,...shot,characterId:"unknown"})}]);
  await assert.rejects(wrong.run(),/Invalid photo plan/);
});

test("partial JSON, inner objects, multiple objects and reasoning alone cannot trigger a render or retry",async()=>{
  for(const content of ["",answer.slice(0,-1),'{"shots":['+answer,answer+"\n"+answer,"<think>"+answer,
    [{type:"reasoning",text:answer}]]){
    const w=fixture([{content,usage:{completion_tokens:4096,completion_tokens_details:{reasoning_tokens:3840}}}],{options:{frame}});
    await assert.rejects(w.run(),e=>{
      assert.match(e.message,/Writer response truncated/);
      assert.match(e.message,/2 of 3/);
      assert.match(e.message,/4096/);
      assert.match(e.message,/3840/);
      assert.doesNotMatch(e.message,/Pat|Private|pier/);
      assert.ok(e.message.length<=160);
      return true;
    });
    assert.equal(w.calls.length,1);
    assert.equal(w.retries(),0);
  }
});

test("a length-stopped decline never triggers an insisting call and retry count stays bounded",async()=>{
  const decline=JSON.stringify({picture:false});
  const w=fixture([{content:decline}]);
  assert.equal(await w.run(),null);
  assert.equal(w.calls.length,1);
  const retry=fixture([{content:decline,finish:"stop"},{content:answer.slice(0,-1)}]);
  await assert.rejects(retry.run(),/Writer response truncated/);
  assert.equal(retry.calls.length,2);
  assert.equal(retry.retries(),1);
});

test("a three-photo manual plan must be complete before any frame can be used",async()=>{
  const complete=JSON.stringify({picture:true,shots:[shot,shot,shot]});
  const set={count:3};
  const w=fixture([{content:complete}],{options:{set}});
  assert.equal((await w.run()).shots.length,3);
  assert.equal(w.calls[0].max_tokens,6144);
  for(const content of [complete.slice(0,-1),JSON.stringify({picture:true,shots:[shot,shot]})]){
    const partial=fixture([{content}],{options:{set}});
    await assert.rejects(partial.run(),/Writer response truncated/);
    assert.equal(partial.calls.length,1);
  }
});

test("writer diagnostics never quote provider text and do not classify ordinary invalid JSON as truncation",async()=>{
  const w=fixture([{content:"PrivateMarker",usage:{completion_tokens:"PrivateMarker",completion_tokens_details:{reasoning_tokens:"PrivateMarker"}}}]);
  await assert.rejects(w.run(),e=>/Writer response truncated/.test(e.message)&&!/PrivateMarker/.test(e.message));
  const invalid=fixture([{content:"PrivateMarker",finish:"stop"}]);
  await assert.rejects(invalid.run(),/Invalid writer response/);
});
