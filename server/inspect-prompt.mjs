// The CLI opens a one-shot private pipe. No listener, prompt file or network
// service is required in the worker. Use container tmpfs for the Docker layout
// so a bind-mounted Unraid share doesn't need to support named pipes.
import {constants as flags,closeSync,fstatSync,openSync,readSync,unlinkSync} from "node:fs";
import {open,lstat} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const pipePath=dir=>join(dir==="/data"?"/dev/shm":dir,".chroma-inspect-prompt.fifo");
const privatePipe=s=>s.isFIFO()&&s.uid===process.getuid()&&!(s.mode&0o077);
const safeFlags=flags.O_NONBLOCK|flags.O_NOFOLLOW;
const maxBytes=32768;

export async function reportPlanningIssue(dir,id,{frame,match,prompt,error}){
  let pipe;
  try{
    const path=pipePath(dir);
    if(!privatePipe(await lstat(path)))return;
    pipe=await open(path,flags.O_WRONLY|safeFlags);
    if(!privatePipe(await pipe.stat()))return;
    // Only a validated diagnostic goes out on truncation, never partial model output.
    const job=id.slice(0,12);
    const data=Buffer.from(JSON.stringify(error?{job,error}:{job,frame,match,prompt})+"\n");
    if(data.length<=maxBytes)await pipe.write(data);
  }catch{ /* A missing or disconnected viewer must never change the job. */ }
  finally{if(pipe)await pipe.close().catch(()=>{});}
}

function watch(dir){
  const path=pipePath(dir);
  execFileSync("mkfifo",["-m","600","--",path],{stdio:"ignore"});
  const fd=openSync(path,flags.O_RDONLY|safeFlags);
  if(!privatePipe(fstatSync(fd)))throw Error("Unexpected pipe permissions");
  const data=Buffer.alloc(maxBytes);
  let stopped=false;
  const stop=()=>{
    if(stopped)return;
    stopped=true;
    clearInterval(poll);
    clearTimeout(expire);
    closeSync(fd);
    try{unlinkSync(path);}catch{ /* Already removed. */ }
  };
  const poll=setInterval(()=>{
    try{
      const used=readSync(fd,data,0,maxBytes,null);
      if(!used)return;
      const end=data.indexOf(10,0);
      if(end<0)throw Error("Incomplete diagnostic");
      // JSON quoting also escapes terminal control characters and line breaks.
      const text=JSON.stringify(JSON.parse(data.toString("utf8",0,end)),null,2);
      console.log(text.replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,"�"));
    }catch(e){
      if(e.code==="EAGAIN")return;
      console.error("Incomplete diagnostic. Start the viewer again.");
    }
    stop();
  },150);
  const expire=setTimeout(()=>{
    console.error("No age-check rejection or truncated writer plan received in five minutes.");
    stop();
  },5*60_000);
  process.once("SIGINT",stop);
  process.once("SIGTERM",stop);
  process.once("SIGHUP",stop);
  console.error("Waiting up to five minutes for an age-check rejection or truncated writer plan in any monitored chat. Ctrl+C cancels.");
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{watch(process.env.DATA_DIR||"/data");}
  catch{console.error("Cannot open the private pipe. Check for another viewer and verify the data directory.");process.exitCode=1;}
}
