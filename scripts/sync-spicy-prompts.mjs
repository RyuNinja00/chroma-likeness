// The personal-extension manifest accepts one script. Embed the pure prompt
// functions verbatim and check the shipped client copy in the offline suite.
import {readFileSync,writeFileSync} from "node:fs";
const client=new URL("../extension/Chroma%20Likeness/extension.js",import.meta.url);
const source=readFileSync(new URL("../server/spicy-prompts.mjs",import.meta.url),"utf8");
const text=readFileSync(client,"utf8");
const begin="// BEGIN shared SpicyAPI prompts\n",end="// END shared SpicyAPI prompts";
const i=text.indexOf(begin),j=text.indexOf(end,i);
if(i<0||j<i)throw Error("Missing client prompt markers");
const updated=text.slice(0,i)+begin+source.replace(/^export /gm,"")+text.slice(j);
if(process.argv.includes("--check")){
  if(text!==updated)throw Error("Run node scripts/sync-spicy-prompts.mjs");
}else if(updated!==text)writeFileSync(client,updated);
