import {createHash} from "node:crypto";
import {mkdir,open,rename,readFile,unlink,stat} from "node:fs/promises";
import {join} from "node:path";
const MAX=30*1024*1024;
const types=new Set(["image/png","image/jpeg","image/webp"]);
export class PhotoSpool {
 constructor(dir){this.dir=join(dir,"spool");}
 path(id){if(!/^[a-f0-9]{64}$/.test(id))throw Error("Invalid spool job ID");return join(this.dir,id+".image");}
 async save(id,blob){
  if(!types.has(blob.type)||blob.size<1||blob.size>MAX)throw Error("Invalid spool image");
  await mkdir(this.dir,{recursive:true,mode:0o700});
  const path=this.path(id), bytes=Buffer.from(await blob.arrayBuffer());
  const f=await open(path+".tmp","w",0o600);
  try{await f.writeFile(bytes);await f.sync();}finally{await f.close();}
  await rename(path+".tmp",path);
  const d=await open(this.dir,"r");try{await d.sync();}finally{await d.close();}
  return {mime:blob.type,bytes:bytes.length,digest:createHash("sha256").update(bytes).digest("hex")};
 }
 async read(id,meta){
  const path=this.path(id),s=await stat(path);
  if(!types.has(meta?.mime)||s.size!==meta.bytes||s.size<1||s.size>MAX)throw Error("Invalid spool metadata");
  const bytes=await readFile(path);
  if(createHash("sha256").update(bytes).digest("hex")!==meta.digest)throw Error("Spool checksum mismatch");
  return new Blob([bytes],{type:meta.mime});
 }
 async remove(id){try{await unlink(this.path(id));}catch(e){if(e.code!=="ENOENT")throw e;}}
}
