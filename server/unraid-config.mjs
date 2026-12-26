// Loaded via NODE_OPTIONS only by the standalone Unraid container. Keep secrets
// out of image layers, Docker's Config.Env, command arguments and extension storage.
import {readFileSync} from "node:fs";
const fields=new Set(["MARINARA_URL","MARINARA_NETWORK","MARINARA_ADMIN_SECRET",
  "MARINARA_BASIC_USER","MARINARA_BASIC_PASS","CHROMA_REDPILL_KEY","CHROMA_REDPILL_VISION_MODEL","CHROMA_NANOGPT_KEY","CHROMA_VENICE_KEY",
  "CHROMA_RUNWARE_KEY","CHROMA_OPENUNCENSORED_KEY","CHROMA_COMFY_URL","CHROMA_SPICYAPI_KEY","CHROMA_GARMENT_VISION_MODEL","TZ"]);
export function loadSettings(text,env){
  const seen=new Set();
  for(const line of text.split("\n")){
    if(!line)continue;
    const i=line.indexOf("="),key=line.slice(0,i);
    if(i<1||!fields.has(key)||seen.has(key)||/[\0\r]/.test(line))throw Error("Invalid Unraid settings file");
    seen.add(key);
    env[key]=line.slice(i+1);
  }
  if(!env.MARINARA_URL)throw Error("Missing Marinara URL");
}
if(process.env.CHROMA_UNRAID==="1")loadSettings(readFileSync("/run/chroma/settings","utf8"),process.env);
