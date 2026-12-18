// A small stand-in for a Marinara server, for the Docker end-to-end check.
// - /api/... answers the routes the worker and doctor use, behind HTTP Basic auth
//   (the browser page gets a session cookie instead, like Marinara's own login).
// - Extension storage is one object shared by the browser page and the worker,
//   with Marinara's top-level merge (null deletes a key).
// - / serves a page that runs the real extension.js with a marinara runtime whose
//   storage calls the same storage route.
// - /__state and /__log let the test script inspect what happened.
// Usage: node mock-marinara.mjs <extension folder> <port> <user> <password>
import {createServer} from "node:http";
import {readFileSync} from "node:fs";
import {join} from "node:path";

const [folder,portText="17860",user="owner",pass="pw"]=process.argv.slice(2);
const js=readFileSync(join(folder,"extension.js"),"utf8"),css=readFileSync(join(folder,"extension.css"),"utf8");
const storage={};
const log=[];
const now=Date.now();
const chats=[{id:"c1",name:"Test conversation",mode:"conversation",characterIds:JSON.stringify(["ch1"]),metadata:"{}",updatedAt:new Date(now-60000).toISOString()}];
const messages={c1:[{id:"m1",chatId:"c1",role:"user",content:"Hi Alex",createdAt:new Date(now-120000).toISOString(),extra:"{}"},
  {id:"m2",chatId:"c1",role:"assistant",characterId:"ch1",content:"Hey you!",createdAt:new Date(now-110000).toISOString(),extra:"{}"}]};
const character={id:"ch1",data:JSON.stringify({name:"Alex",description:"Appearance(Tall adult woman with copper hair)",extensions:{}})};

const page=`<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><div id="root"></div>
<div data-chat-composer data-chat-id="c1"></div>
<script>
window.marinara={fetch:(...a)=>window.fetch(...a),onCleanup(){},
  storage:{get:()=>fetch("/api/personal-extensions/ext1/storage").then(r=>r.json()).then(x=>x.value),
           patch:v=>fetch("/api/personal-extensions/ext1/storage",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify(v)}).then(r=>r.json())},
  setInterval:(f,t)=>setInterval(f,t),setTimeout:(f,t)=>setTimeout(f,t),clearTimeout:t=>clearTimeout(t)};
window.__errors=[];addEventListener("error",e=>__errors.push(String(e.message)));addEventListener("unhandledrejection",e=>__errors.push(String(e.reason)));
(async function(){${js}
})().catch(e=>__errors.push("init: "+e));
</script></body></html>`;

const json=(res,status,body)=>{res.writeHead(status,{"content-type":"application/json"});res.end(JSON.stringify(body));};
const body=req=>new Promise(r=>{let b="";req.on("data",c=>b+=c);req.on("end",()=>{try{r(b?JSON.parse(b):null)}catch{r(null)}});});
const authorized=req=>{
  if(/(?:^|;\s*)session=ok/.test(req.headers.cookie||""))return "browser";
  const h=req.headers.authorization||"";
  return h==="Basic "+Buffer.from(user+":"+pass).toString("base64")?"worker":null;
};

createServer(async(req,res)=>{
  const url=new URL(req.url,"http://x"),path=url.pathname;
  if(path==="/"){res.writeHead(200,{"content-type":"text/html","set-cookie":"session=ok; Path=/"});return res.end(page);}
  if(path==="/__state")return json(res,200,storage);
  if(path==="/__log")return json(res,200,log);
  if(!path.startsWith("/api/"))return json(res,404,{error:"not found"});
  const who=authorized(req);
  if(!who){log.push({who:"anonymous",method:req.method,path,status:401});return json(res,401,{error:"Unauthorized"});}
  log.push({who,method:req.method,path});
  if(path==="/api/personal-extensions/runtime/client")return json(res,200,[{id:"ext1",name:"Chroma Likeness",executionMode:"full-page"}]);
  if(path==="/api/personal-extensions/ext1/storage"){
    if(req.method==="PATCH"){
      const patch=await body(req)||{};
      for(const [k,v] of Object.entries(patch)){if(v===null)delete storage[k];else storage[k]=v;}
      return json(res,200,{value:storage});
    }
    return json(res,200,{value:storage});
  }
  if(path==="/api/chats")return json(res,200,chats);
  const chat=path.match(/^\/api\/chats\/([^/]+)$/);if(chat)return json(res,200,chats.find(c=>c.id===chat[1])||{});
  const msgs=path.match(/^\/api\/chats\/([^/]+)\/messages$/);if(msgs)return json(res,200,messages[msgs[1]]||[]);
  if(/^\/api\/generate\/status\//.test(path))return json(res,200,{active:false});
  if(path==="/api/characters")return json(res,200,[character]);
  if(path==="/api/characters/ch1")return json(res,200,character);
  if(/^\/api\/gallery\//.test(path))return json(res,200,[]);
  if(/^\/api\/chats\/[^/]+\/game-state$/.test(path))return json(res,200,{});
  if(path==="/api/agents")return json(res,200,[]);
  if(path==="/api/connections")return json(res,200,[]);
  return json(res,200,{});
}).listen(Number(portText),"0.0.0.0",()=>console.log("mock Marinara on port "+portText));
