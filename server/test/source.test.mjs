import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
test("client controls native worker and suppresses automatic browser jobs",()=>{
 assert.match(src,/All eligible chats/);
 assert.match(src,/protocol: "native-v1"/);
 assert.match(src,/return !active;/);
 assert.match(src,/if \(!allowed \|\| !watch \|\| polling/);
 assert.doesNotMatch(src,/chroma_server_worker|isServerWorker/);
});
test("worker has no browser dependencies",()=>{
 const pkg=JSON.parse(readFileSync(new URL("../package.json",import.meta.url),"utf8"));
 assert.equal(Object.keys(pkg.dependencies||{}).length,0);
 assert.doesNotMatch(readFileSync(new URL("../Dockerfile",import.meta.url),"utf8"),/playwright|chromium/i);
});
