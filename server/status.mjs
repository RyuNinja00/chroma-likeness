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
 const maintenance={};for(const j of Object.values(ledger.state.maintenance||{})){const status=["claimed","done","needs-review","rejected"].includes(j?.status)?j.status:"other";maintenance[status]=(maintenance[status]||0)+1;}
 console.log(JSON.stringify({jobs:ledger.summary(),maintenance,trackedChats:Object.keys(ledger.state.cursors).length,
 claimsLast24h:ledger.usage(now).claims,providerAttemptsLast24h:ledger.usage(now),
 recent:ledger.recent(25)},null,2));
}catch(e){console.error("Cannot read worker ledger:",e.code||e.name);process.exitCode=1;}
