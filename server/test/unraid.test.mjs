import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync,spawnSync} from "node:child_process";
import {mkdtempSync,readFileSync,writeFileSync,statSync,rmSync,existsSync,mkdirSync,readdirSync,cpSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {loadSettings} from "../unraid-config.mjs";

const root=fileURLToPath(new URL("../../",import.meta.url));
const install=join(root,"scripts/install-unraid.sh");
const token="fake-key-$HOME#&= \"xx\"";
const input=(...answers)=>answers.join("\n")+"\n";
const first=input("http://marinara:7860","localnet","","admin-test","","",token,"","image-test","","","redpill-test","","ou-test","http://comfy:8188");
const rotate=input("","","","replaced-test","","","","","redpill-new","vendor/vision","","");
const read=file=>readFileSync(file,"utf8");

test("private loader keeps punctuation literal and rejects unknown or repeated settings",()=>{
  const config={};
  loadSettings("MARINARA_URL=http://m\nCHROMA_NANOGPT_KEY="+token+"\n",config);
  assert.equal(config.CHROMA_NANOGPT_KEY,token);
  for(const extra of ["NODE_OPTIONS=bad","PATH=bad","MARINARA_URL=bad","bad","TZ=foo\rbar"])
    assert.throws(()=>loadSettings("MARINARA_URL=http://m\n"+extra,{}),/Invalid/);
});

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),"chroma-unraid-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const home=join(dir,"appdata"),log=join(dir,"commands"),config=join(home,"private/settings");
  writeFileSync(join(dir,"docker"),`#!/bin/bash
echo "$*" >> "$TRACE"
case "$1" in
  ps)
    if [[ "$*" == *compose.service* && "$COMPOSE" == 1 ]]; then echo old-chroma-worker; fi
    if [[ "$*" == *'name=^/chroma-likeness$'* && "$OLD" == 1 ]]; then echo chroma-likeness; fi ;;
  inspect)
    case "$*" in
      *Labels*) echo "$CHROMA_HOME" ;;
      *Running*) echo true ;;
      *) echo mock-image ;;
    esac ;;
  build)
    [[ -f "$6/unraid-config.mjs" && ! -e "$6/.env" && ! -e "$6/settings" ]] || exit 8
    echo mock-image > "$3" ;;
  create) echo new-container ;;
  run)
    if [[ "$AUTH" == always || "$AUTH" == once && ! -e "$TRACE.once" ]]; then touch "$TRACE.once"; exit 41; fi
    if [[ "$BAD" == 1 ]]; then exit 1; fi ;;
  start) if [[ $2 == new-container && "$FAIL_START" == 1 ]]; then exit 1; fi ;;
esac
`,{mode:0o700});
  const run=(file,action,answers,env={},ok=true)=>{
    const result=spawnSync("bash",[file,action],{cwd:root,encoding:"utf8",input:answers,
      env:{...process.env,PATH:dir+":"+process.env.PATH,TRACE:log,CHROMA_HOME:home,...env}});
    const trace=read(log);
    for(const secret of ["login-test","pass-test","ou-test",token,"redpill-test","redpill-new","admin-test","image-test","replaced-test"])
      assert.equal((result.stdout+result.stderr+trace).includes(secret),false);
    assert.equal(result.status===0,ok,result.stderr);
    return trace;
  };
  return {dir,home,config,run,helper:join(home,"manage.sh")};
}

test("documented Git clone installs and updates from main, then keys work without a checkout",t=>{
  const {dir,home,config,helper,run}=fixture(t);
  const url="https://github.com/RyuNinja00/chroma-likeness.git";
  const command=read(join(root,"server/UNRAID.md")).split("## 2. Install")[1].split("```bash")[1].split("```")[0];
  assert.ok(command.includes("--branch main "+url));
  assert.ok(!command.includes("credential.helper="),"allow configured Git credentials for the private repository");
  const remote=join(dir,"remote"),tmp=join(dir,"tmp"),script=join(dir,"clone.sh");
  mkdirSync(tmp);mkdirSync(remote);
  const git=(...args)=>execFileSync("git",args,{cwd:remote,stdio:"pipe"});
  git("init","-b","main");
  mkdirSync(join(remote,"scripts"));mkdirSync(join(remote,"server"));
  cpSync(install,join(remote,"scripts/install-unraid.sh"));
  for(const name of readdirSync(join(root,"server")).filter(n=>n.endsWith(".mjs")||["Dockerfile","package.json"].includes(n)))
    cpSync(join(root,"server",name),join(remote,"server",name));
  git("add",".");
  git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","-m","fixture");
  git("switch","--orphan","unrelated");
  git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","--allow-empty","-m","empty");
  writeFileSync(script,command);
  const env={TMPDIR:tmp,GIT_CONFIG_COUNT:"1",GIT_CONFIG_KEY_0:"url.file://"+remote+".insteadOf",
    GIT_CONFIG_VALUE_0:url,GIT_ALLOW_PROTOCOL:"file",GIT_TERMINAL_PROMPT:"0"};
  run(script,"install",first,env);
  assert.deepEqual(readdirSync(tmp),[]);
  const ledger=join(home,"data/ledger.json");
  writeFileSync(ledger,"preserved");
  run(script,"install",input(...Array(15).fill("")),{...env,OLD:"1"});
  assert.deepEqual(readdirSync(tmp),[]);
  assert.match(read(config),/CHROMA_SPICYAPI_KEY=image-test/);
  run(helper,"keys",rotate,{OLD:"1"});
  assert.match(read(config),/CHROMA_NANOGPT_KEY=replaced-test/);
  assert.equal(read(ledger),"preserved");
});

test("Unraid portable install, status and key rotation preserve data without exposing credentials",t=>{
  const {dir,home,config,helper,run}=fixture(t);
  const portable=join(dir,"Chroma-Unraid.sh");
  execFileSync("bash",["scripts/package-unraid.sh",portable],{cwd:root});
  const log=run(portable,"install",first);
  assert.match(log,/--network localnet/);assert.match(log,/--restart unless-stopped/);
  assert.match(log,/dst=\/run\/chroma,readonly/);assert.doesNotMatch(log,/--privileged|docker.sock/);
  assert.equal(statSync(config).mode&0o777,0o600);
  const settings={};loadSettings(read(config),settings);
  assert.equal(settings.CHROMA_NANOGPT_KEY,token);
  assert.equal(settings.CHROMA_REDPILL_KEY,"redpill-test");
  assert.equal(settings.CHROMA_OPENUNCENSORED_KEY,"ou-test");
  assert.equal(settings.CHROMA_COMFY_URL,"http://comfy:8188");
  const ledger=join(home,"data/ledger.json");
  writeFileSync(ledger,"untouched");
  assert.match(run(helper,"check","",{OLD:"1"}),/exec chroma-likeness node doctor.mjs/);
  const after=run(helper,"keys",rotate,{OLD:"1"});
  assert.match(read(config),/CHROMA_REDPILL_KEY=redpill-new/);
  assert.match(read(config),/CHROMA_REDPILL_VISION_MODEL=vendor\/vision/);
  assert.equal(after.match(/^build /gm).length,1);
  assert.match(read(config),/CHROMA_NANOGPT_KEY=replaced-test/);
  assert.match(read(config),/CHROMA_SPICYAPI_KEY=image-test/);
  assert.equal(read(ledger),"untouched");
  run(helper,"keys",input("","","","","","-","","","","","",""),{OLD:"1"});
  assert.doesNotMatch(read(config),/image-test/);
});
test("preflight or start failure preserves the existing keys and rolls back container replacement",t=>{
  const {config,run,helper}=fixture(t);
  run(install,"install",first);
  const original=read(config);
  assert.doesNotMatch(run(helper,"keys",rotate,{OLD:"1",BAD:"1"},false),/^stop /m);
  assert.equal(read(config),original);
  const log=run(helper,"keys",rotate,{OLD:"1",FAIL_START:"1"},false);
  assert.match(log,/rename chroma-likeness-previous chroma-likeness\nstart chroma-likeness/);
  assert.equal(read(config),original);
});
test("Unraid refuses a Compose collision and leaves an interrupted setup unconfigured",t=>{
  const {config,run}=fixture(t);
  assert.doesNotMatch(run(install,"install",first,{COMPOSE:"1"},false),/^(build|create|stop) /m);
  run(install,"install","http://marinara:7860\n",{},false);
  assert.equal(existsSync(config),false);
});
test("initial failed preflight can be corrected and moving servers clears old Marinara authentication",t=>{
  const {config,run}=fixture(t);
  assert.doesNotMatch(run(install,"install",first,{BAD:"1"},false),/^create /m);
  assert.match(read(config),/admin-test/);
  run(install,"install",input("http://other:7860",...Array(14).fill("")));
  assert.doesNotMatch(read(config),/admin-test/);
  assert.ok(read(config).includes(token));
});

// Disposable GitHub-hosted machines only. No providers, published ports or real user data.
if(process.env.GITHUB_ACTIONS==="true"&&process.env.RUNNER_ENVIRONMENT==="github-hosted"){
  test("Unraid Docker smoke test with an isolated Marinara REST fixture and a key rotation",{timeout:240000},t=>{
    const dir=mkdtempSync(join(tmpdir(),"chroma-docker-"));
    const home=join(dir,"appdata"),worker="chroma-likeness",network="chroma-test-"+process.pid;
    const docker=(...args)=>execFileSync("docker",args,{encoding:"utf8",timeout:90000}).trim();
    assert.equal(docker("ps","-a","--filter","name=^/chroma-likeness$","--format","{{.Names}}"),"");
    // Use public Docker Official Images on hosted runners. A registry can
    // reject anonymous pulls before returning a quota or token error.
    const base="node:22-bookworm-slim";
    const sources=["public.ecr.aws/docker/library/"+base,base,"mirror.gcr.io/library/"+base];
    for(const source of sources){
      const result=spawnSync("docker",["pull",source],{encoding:"utf8",timeout:40000});
      if(result.status===0){
        console.log("Pulled CI base image",source);
        if(source!==base)docker("tag",source,base);
        break;
      }
      console.warn("CI base image unavailable",source,result.stderr||result.error?.message);
      if(source===sources.at(-1))throw Error("Cannot obtain official Node base image");
    }
    docker("network","create","--internal",network);
    t.after(()=>{
      for(const name of [worker,worker+"-previous",network])spawnSync("docker",["rm","-f",name]);
      spawnSync("docker",["network","rm",network]);
      rmSync(dir,{recursive:true,force:true});
    });
    docker("run","-d","--name",network,"--network",network,"--network-alias","marinara",
      base,"node","-e",`
        const config={imageProvider:"spicyapi",textProvider:"redpill",textModels:{redpill:{writer:"vendor/mock"}},
          models:{gen:"bytedance/seedream-5.5/text-to-image",edit:"bytedance/seedream-5.5/edit"}};
        require("node:http").createServer((req,res)=>{
          if(req.headers.authorization!=="Basic "+Buffer.from("login-test:pass-test").toString("base64")){
            res.writeHead(401,{"WWW-Authenticate":"Basic"});res.end();return;
          }
          const routes={"/api/chats":[],"/api/personal-extensions/runtime/client":[{id:"test",name:"Chroma Likeness",executionMode:"full-page"}],
            "/api/personal-extensions/test/storage":{value:{config}}};
          res.writeHead(routes[req.url]?200:404,{"content-type":"application/json"});
          res.end(JSON.stringify(routes[req.url]||{}));
        }).listen(7860,"0.0.0.0");
      `);
    const portable=join(dir,"Chroma-Unraid.sh");
    execFileSync("bash",["scripts/package-unraid.sh",portable],{cwd:root});
    const run=(file,action,answers)=>{
      const result=spawnSync("bash",[file,action],{input:answers,encoding:"utf8",timeout:145000,
        env:{...process.env,CHROMA_HOME:home}});
      assert.equal(result.status,0,result.stdout+result.stderr);
    };
    run(portable,"install",first.replace("localnet",network)+input("y","login-test","pass-test"));
    assert.equal(docker("inspect","-f","{{.State.Running}}",worker),"true");
    const helper=join(home,"manage.sh");
    run(helper,"keys",rotate);
    run(helper,"check","");
    assert.doesNotMatch(docker("inspect",worker),/login-test|pass-test|admin-test|image-test|replaced-test|fake-key|redpill-new|redpill-test/);
    docker("exec",worker,"node","-e","process.exit(process.env.CHROMA_NANOGPT_KEY==='replaced-test'&&process.env.CHROMA_REDPILL_KEY==='redpill-new'&&process.env.CHROMA_REDPILL_VISION_MODEL==='vendor/vision'?0:1)");
    assert.match(docker("logs",worker),/Native Chroma worker started/);
  });
}

test("HTTP 401 retries with hidden login only, reuses the build and keeps provider keys",t=>{
  const {config,run}=fixture(t);
  const log=run(install,"install",first+input("y","login-test","pass-test"),{AUTH:"once"});
  assert.equal(log.match(/^build /gm).length,1);
  assert.equal(log.match(/^run /gm).length,2);
  const settings={};loadSettings(read(config),settings);
  assert.equal(settings.MARINARA_BASIC_USER,"login-test");
  assert.equal(settings.MARINARA_BASIC_PASS,"pass-test");
  assert.equal(settings.CHROMA_NANOGPT_KEY,token);
});
test("second HTTP 401 stops and leaves an existing worker and its settings intact",t=>{
  const {config,run,helper}=fixture(t);
  run(install,"install",first);
  const old=read(config);
  const log=run(helper,"keys",rotate+input("yes","login-test","pass-test","yes"),{OLD:"1",AUTH:"always"},false);
  assert.equal(log.match(/^run /gm).length,3);
  assert.doesNotMatch(log,/^stop /m);
  assert.equal(read(config),old);
});
