import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
test("scope controls and sequential worker selection exist",()=>{
 assert.match(src,/All eligible chats/);
 assert.match(src,/workerScope\[workerCursor\+\+ % workerScope.length\]/);
 assert.match(src,/lastTurns.set\(id, workerBaselines\[id\] \|\| ""\)/);
});
test("browser automatic polling is gated by shared server ownership",()=>{
 assert.match(src,/if \(!isServerWorker\) \{/);
 assert.match(src,/return !active;/);
 assert.match(src,/if \(!allowed \|\| !watch \|\| polling/);
});
test("worker does not use visible-page condition for opted-in daily work",()=>{
 assert.match(src,/!isServerWorker && \(document.visibilityState !== "visible"/);
 assert.match(src,/appearanceExtract\|daily/);
});
