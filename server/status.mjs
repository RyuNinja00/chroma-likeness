// Read-only operator diagnostics. Never contact a model or print credentials/chat text.
import { Ledger } from "./ledger.mjs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
const dir=process.env.DATA_DIR||"/data";
try{
 const ledger=new Ledger(dir);
 // Read only the atomically replaced snapshot; do not initialize/mutate a live worker's ledger.
 ledger.state=JSON.parse(await readFile(join(dir,"ledger.json"),"utf8"));
 if(!ledger.state.jobs||!ledger.state.cursors)throw Error("Invalid ledger");
 const now=Date.now();
 console.log(JSON.stringify({jobs:ledger.summary(),trackedChats:Object.keys(ledger.state.cursors).length,
 claimsLast24h:Object.values(ledger.state.jobs).filter(j=>j.at>now-86400000).length,
 recent:ledger.recent(25)},null,2));
}catch(e){console.error("Cannot read worker ledger:",e.code||e.name);process.exitCode=1;}
