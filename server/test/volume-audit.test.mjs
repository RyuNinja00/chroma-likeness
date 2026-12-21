import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,mkdir,writeFile,symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {volumeAudit} from "../volume-audit.mjs";
async function fixture(fn){
 const dir=await mkdtemp(join(tmpdir(),"volume-audit-"));
 try{await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}
}
test("empty volume is reported without creating files",async()=>fixture(async dir=>{
 const result=await volumeAudit(dir);assert.equal(result.ok,true);assert.equal(result.ledger.readable,false);
 assert.equal(result.findings[0].code,"ledger-not-created");assert.equal(result.spool.files,0);
}));
test("audit identifies orphaned, missing, truncated and temporary files without disclosing names",async()=>fixture(async dir=>{
 const a="a".repeat(64),b="b".repeat(64),c="c".repeat(64),d="d".repeat(64);
 await mkdir(join(dir,"spool"));
 await writeFile(join(dir,"spool",a+".image"),Buffer.alloc(9));
 await writeFile(join(dir,"spool",b+".image"),Buffer.alloc(5));
 await writeFile(join(dir,"spool",d+".image.tmp"),Buffer.alloc(4));
 await writeFile(join(dir,"ledger.json"),JSON.stringify({jobs:{[a]:{spool:{bytes:10}},[c]:{spool:{bytes:10}}},cursors:{"private-chat":"private-message"},maintenance:{secret:{status:"done",detail:"private-note"}}}));
 const r=await volumeAudit(dir);assert.equal(r.ok,false);assert.equal(r.spool.files,2);
 assert.equal(r.spool.bytes,14);assert.equal(r.spool.temporaryBytes,4);
 assert.equal(r.spool.orphaned,1);assert.equal(r.spool.missing,1);assert.equal(r.spool.sizeMismatch,1);
 assert.equal(r.ledger.maintenance.done,1);assert.doesNotMatch(JSON.stringify(r),/private-|secret/);
}));
test("invalid ledger remains unreadable rather than treating every file as orphaned",async()=>fixture(async dir=>{
 await writeFile(join(dir,"ledger.json"),'{"jobs":null}');
 await mkdir(join(dir,"spool"));await writeFile(join(dir,"spool","a".repeat(64)+".image"),"data");
 const r=await volumeAudit(dir);assert.equal(r.ok,false);assert.equal(r.spool.orphaned,0);assert.equal(r.ledger.readable,false);
}));
test("audit does not follow unexpected symlinks",async()=>fixture(async dir=>{
 await mkdir(join(dir,"spool"));await symlink("/etc/passwd",join(dir,"spool","a".repeat(64)+".image"));
 const r=await volumeAudit(dir);assert.equal(r.spool.unexpected,1);assert.equal(r.spool.bytes,0);
}));
