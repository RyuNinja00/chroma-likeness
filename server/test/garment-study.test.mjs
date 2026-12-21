import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Ledger} from "../ledger.mjs";
import {validateStudy,runStudy} from "../garment-study.mjs";
const png=Buffer.from([137,80,78,71,13,10,26,10,0]);
const raw={garmentsOnly:true,garments:[{category:"coat",color:"navy",fabric:"wool",pattern:"solid"}]};
const config={key:"test",vision:"mock-vision",edit:"mock-edit"};
const limits={jobs:10,text:10,image:10};
test("garment analysis accepts only fixed clothing attributes and rejects other subjects",()=>{
 assert.equal(validateStudy(raw).description,"navy solid wool coat");
 assert.equal(validateStudy({...raw,garmentsOnly:false}),null);
 assert.equal(validateStudy({...raw,garments:[{...raw.garments[0],category:"unexpected instruction"}]}),null);
});
async function fixture(fn){
 const dir=await mkdtemp(join(tmpdir(),"garment-study-"));
 try{const ledger=new Ledger(dir);await ledger.init();await fn(ledger);}finally{await rm(dir,{recursive:true,force:true});}
}
const visionResponse=value=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(value)},finish_reason:"stop"}]}));
test("learn returns an editable description and consumes one text attempt only",async()=>fixture(async ledger=>{
 const result=await runStudy({action:"learn",bytes:png,mime:"image/png",config,ledger,limits,fetcher:async(url,opts)=>{
  assert.match(url,/chat\/completions$/);const body=JSON.parse(opts.body);
  assert.equal(body.store,false);assert.equal(body.messages[1].content[1].type,"image_url");
  return visionResponse(raw);
 }});
 assert.equal(result.study.description,"navy solid wool coat");assert.deepEqual(ledger.usage(),{claims:1,text:1,image:0});
}));
test("render conditions product-only prompt on the supplied image with safety enabled",async()=>fixture(async ledger=>{
 const calls=[];
 const result=await runStudy({action:"render",bytes:png,mime:"image/png",config,ledger,limits,fetcher:async(url,opts)=>{
  calls.push(url);if(url.endsWith("/chat/completions"))return visionResponse(raw);
  const body=JSON.parse(opts.body);assert.equal(body.safe_mode,true);
  assert.equal(body.images.length,1);assert.match(body.prompt,/retail flat-lay/);assert.match(body.prompt,/navy solid wool coat/);
  return new Response(png,{headers:{"content-type":"image/png"}});
 }});
 assert.equal(result.blob.type,"image/png");assert.equal(calls.length,2);assert.deepEqual(ledger.usage(),{claims:1,text:1,image:1});
}));
test("declined source never reaches image provider",async()=>fixture(async ledger=>{
 let calls=0;
 const result=await runStudy({action:"render",bytes:png,mime:"image/png",config,ledger,limits,fetcher:async()=>{calls++;return visionResponse({...raw,garmentsOnly:false});}});
 assert.equal(result.study,null);assert.equal(calls,1);assert.equal(ledger.usage().image,0);
}));
test("quota rejects provider calls before a new claim",async()=>fixture(async ledger=>{
 await ledger.claim("old",{accountingVersion:1});await ledger.mark("old","done",{imageSubmittedAt:Date.now()});
 await assert.rejects(runStudy({action:"render",bytes:png,mime:"image/png",config,ledger,limits:{...limits,image:1},fetcher:async()=>assert.fail("must not call")}),/allowance/);
 assert.equal(Object.keys(ledger.state.jobs).length,1);
}));
test("provider refusal records an uncertain attempt without retry",async()=>fixture(async ledger=>{
 let calls=0;await assert.rejects(runStudy({action:"render",bytes:png,mime:"image/png",config,ledger,limits,fetcher:async()=>{calls++;return calls===1?visionResponse(raw):new Response(png,{headers:{"content-type":"image/png","x-venice-is-content-violation":"true"}});}}),/declined/);
 assert.equal(calls,2);assert.equal(Object.values(ledger.state.jobs)[0].status,"needs-review");
}));
