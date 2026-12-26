// A separate, persistent opt-in for the old client's per-reply writer calls.
// Atomic directory operations leave the running worker's ledger untouched.
import {lstat,mkdir,rmdir} from "node:fs/promises";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const marker=dir=>join(dir,".chroma-check-every-reply");
export async function everyReply(dir,mode){
  if(mode==="every-reply")return true;
  if(mode==="cues")return false;
  if(!dir)return false;
  try{return (await lstat(marker(dir))).isDirectory();}
  catch(e){if(e.code==="ENOENT")return false;throw e;}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const dir=process.env.DATA_DIR||"/data";
  const [mode="status",...rest]=process.argv.slice(2);
  try{
    if(rest.length||!["status","every-reply","cues"].includes(mode)){
      throw Error("Usage: node photo-checks.mjs [status|every-reply|cues]");
    }
    if(mode==="every-reply"&&!await everyReply(dir))await mkdir(marker(dir),{mode:0o700});
    if(mode==="cues"&&await everyReply(dir))await rmdir(marker(dir));
    console.log("Docker default (the Chroma photo checks menu can override it).");
    console.log(await everyReply(dir)?
      "Every eligible reply in monitored chats can use a paid writer call and a job, even without an image. Run with cues to switch back.":
      "Cue-based checks plus your saved initiative and story settings.");
  }catch(e){console.error("Photo checks:",e.message);process.exitCode=1;}
}
