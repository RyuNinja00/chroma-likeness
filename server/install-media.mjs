// Build-time patch for the optional derived Marinara Docker image only.
import {readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
export function instrument(source){
  const anchor=/const storage\s*=\s*createConnectionsStorage\(app\.db\);/g;
  if(!/async function connectionsRoutes\(app\)/.test(source)||source.match(anchor)?.length!==1||
    !source.includes("resolveConnectionImageDefaults")||source.includes("installMedia("))
    throw Error("Unsupported Marinara connections module");
  return source.replace(anchor,match=>match+`
    if (process.env.CHROMA_SHARED_MEDIA === "1") {
      const {installMedia} = await import("../chroma/marinara-media.mjs");
      const {generateImage,imageAdmissionKey} = await import("../services/image/image-generation.js");
      const queue = await import("../services/image/image-generation-queue.js");
      const {withConnectionAdmission,BackgroundConnectionBusyError} = await import("../services/generation/connection-admission.js");
      const {normalizeLoopbackUrl} = await import("../utils/security.js");
      const {resolveImageBackend} = await import("@marinara-engine/shared");
      installMedia(app,{storage,queue,generateImage,imageAdmissionKey,withConnectionAdmission,BackgroundConnectionBusyError,
        normalizeLoopbackUrl,resolveImageBackend,resolveConnectionImageDefaults});
    }`);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const root="/app/packages/server/dist",route=join(root,"routes/connections.routes.js");
  for(const [file,functions] of Object.entries({
    "services/image/image-generation-queue":["runMediaGenerationRequest","mediaProviderLanesEnabled","runInMediaProviderLane","mediaProviderLaneKey","mediaProviderLaneGapMs"],
    "services/image/image-generation":["generateImage","imageAdmissionKey","generateComfyUI"],
    "services/generation/connection-admission":["withConnectionAdmission","BackgroundConnectionBusyError"],
    "utils/security":["normalizeLoopbackUrl"]
  })){
    const source=await readFile(join(root,file+".js"),"utf8");
    for(const name of functions)if(!source.includes(name))throw Error("Incompatible Marinara build: "+name);
  }
  await writeFile(route,instrument(await readFile(route,"utf8")));
}
