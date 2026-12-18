#!/usr/bin/env bash
# End-to-end check of the Unraid install with real Docker:
#   1. the real extension (in Chrome) saves keys, models and settings into a mock Marinara;
#   2. scripts/install-unraid.sh builds the image, runs the preflight and starts the worker;
#   3. the worker reports the keys and settings it found, and confirms a later change;
#   4. an update (rerun, Enter for everything), manage.sh keys and manage.sh check.
# Needs Docker, Node 22, Python with Playwright and Chrome. No provider is ever called.
# Usage: bash scripts/docker-e2e/run.sh [--standin]
#   --standin  build a local stand-in for node:22-bookworm-slim when Docker Hub is unreachable.
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
here="$root/scripts/docker-e2e"
work=$(mktemp -d)
port=${E2E_PORT:-17860}
user=owner pass='pw#1'
home="$work/appdata"
# E2E_INSTALLER: test another installer, such as the portable releases/Chroma-Unraid.sh.
installer=${E2E_INSTALLER:-$root/scripts/install-unraid.sh}
fail(){ printf 'FAIL: %s\n' "$*" >&2; exit 1; }
ok(){ printf 'ok   %s\n' "$*"; }
cleanup(){
  docker rm -f chroma-likeness >/dev/null 2>&1 || true
  [[ -n ${mock:-} ]] && kill "$mock" 2>/dev/null || true
  rm -rf -- "$work"
}
trap cleanup EXIT
docker ps -a --format '{{.Names}}' | grep -qx chroma-likeness && fail "A chroma-likeness container already exists on this Docker host."
if [[ ${1:-} == --standin ]]; then bash "$here/standin-base.sh"; fi
docker image inspect node:22-bookworm-slim >/dev/null 2>&1 || docker pull node:22-bookworm-slim
gateway=$(docker network inspect bridge -f '{{range .IPAM.Config}}{{.Gateway}}{{end}}')
node "$here/mock-marinara.mjs" "$root/extension/Chroma Likeness" "$port" "$user" "$pass" >"$work/mock.log" 2>&1 & mock=$!
sleep 1
state(){ curl -fsS "http://127.0.0.1:$port/__state"; }
field(){ state | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=JSON.parse(s);console.log(JSON.stringify(eval(process.argv[1])))})' "$1"; }

python3 "$here/browser.py" "http://127.0.0.1:$port" save >"$work/save.log" 2>&1 || { cat "$work/save.log"; fail "extension save"; }
[[ $(field 'v.config.nanoKey') == '"nano-key-from-extension"' && $(field 'v.config.spicyKey') == '"spicy-key-from-extension"' ]] || fail "keys not saved to Marinara storage"
[[ $(field 'v.config.textModels.nanogpt.writer') == '"writer-model-from-extension"' ]] || fail "writer model not saved"
ok "extension saved keys, models and settings into Marinara storage"

answers=("http://$gateway:$port" "" "" "" "$user" "$pass" "" "" "" "" "" "" "")
printf '%s\n' "${answers[@]}" | CHROMA_HOME="$home" bash "$installer" install >"$work/install.log" 2>&1 || { tail -40 "$work/install.log"; fail "installer"; }
grep -q "Worker started" "$work/install.log" || fail "installer did not start the worker"
grep -q "nano-key-from-extension\|$pass" "$work/install.log" && fail "a secret appeared in installer output"
ok "installer built the image, passed the preflight and started the worker"

for _ in $(seq 30); do [[ $(field 'v.serverWorkerStatus?.companion?.revision===v.config.companion.revision') == true ]] && break; sleep 2; done
[[ $(field 'v.serverWorkerStatus.companion.revision===v.config.companion.revision') == true ]] || fail "worker never confirmed the saved settings"
[[ $(field 'v.serverWorkerStatus.companion.keys') == '{"nanogpt":"extension","redpill":"missing","venice":"extension","runware":"missing","spicyapi":"extension"}' ]] || fail "key locations: $(field 'v.serverWorkerStatus.companion.keys')"
[[ $(field 'v.serverWorkerStatus.companion.writer.model') == '"writer-model-from-extension"' ]] || fail "writer model on worker"
ok "worker $(field 'v.serverWorkerStatus.workerVersion') confirmed the settings and found the extension's keys"

resolved=$(docker exec chroma-likeness node --input-type=module -e '
import {Marinara} from "./api.mjs";import {settings} from "./probe.mjs";import {validate} from "./providers.mjs";
const api=new Marinara(settings()),s=await api.storage(await api.extension()),c=validate(s.config,process.env);
console.log([c.textKey,c.imageKey,c.writer,c.gen,c.edit,c.negative,s.config.heat].join("|"));')
[[ $resolved == "nano-key-from-extension|venice-key-from-extension|writer-model-from-extension|lustify-v8|seedream-v5-5-edit|blurry, extra fingers|spicy" ]] || fail "worker resolved: $resolved"
docker inspect chroma-likeness -f '{{json .Config.Env}}' | grep -q "key-from\|$pass" && fail "a secret is in the container's Docker config"
[[ $(docker inspect chroma-likeness -f '{{.HostConfig.ReadonlyRootfs}} {{.Config.User}}') == "true 1000:1000" ]] || fail "container hardening"
ok "the worker calls providers with the extension's keys, models, negative prompt and Heat"

python3 "$here/browser.py" "http://127.0.0.1:$port" jobs 12 >"$work/jobs.log" 2>&1 || { cat "$work/jobs.log"; fail "settings change"; }
for _ in $(seq 30); do [[ $(field 'v.serverWorkerStatus?.budget?.limit') == 12 ]] && break; sleep 2; done
[[ $(field 'v.serverWorkerStatus.budget.limit') == 12 ]] || fail "worker did not apply the changed job limit"
python3 "$here/browser.py" "http://127.0.0.1:$port" wait-applied >"$work/applied.log" 2>&1
grep -q "Docker applied the saved settings" "$work/applied.log" || { cat "$work/applied.log"; fail "panel did not show the confirmation"; }
ok "a change saved in the extension was applied by the running worker and confirmed in the panel"

echo kept >"$home/data/keep-me"
printf '\n%.0s' $(seq 13) | CHROMA_HOME="$home" bash "$installer" install >"$work/update.log" 2>&1 || { tail -30 "$work/update.log"; fail "update"; }
[[ -f $home/data/keep-me ]] || fail "update lost worker data"
ok "rerunning the installer (Enter for everything) updated the worker and kept its data"

printf '%s\n' "" "" "" "nano-key-from-docker" "" "" "" "" "" "" | CHROMA_HOME="$home" bash "$home/manage.sh" keys >"$work/keys.log" 2>&1 || { tail -30 "$work/keys.log"; fail "manage.sh keys"; }
grep -q nano-key-from-docker "$work/keys.log" && fail "a typed key was echoed"
for _ in $(seq 30); do [[ $(field 'v.serverWorkerStatus?.companion?.keys?.nanogpt') == '"Docker"' ]] && break; sleep 2; done
[[ $(field 'v.serverWorkerStatus.companion.keys.nanogpt') == '"Docker"' ]] || fail "Docker key not in use"
ok "manage.sh keys added a Docker key, which takes precedence over the extension's"

CHROMA_HOME="$home" bash "$home/manage.sh" check 2>/dev/null | grep -q '"ok": true' || fail "manage.sh check"
ok "manage.sh check passed"
echo "All Docker end-to-end checks passed."
