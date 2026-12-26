#!/usr/bin/env bash
# Chroma Likeness standalone Unraid installer and key manager.
set +x
set -euo pipefail
umask 077
fail(){ printf '%s\n' "$*" >&2; exit 1; }
action=${1:-install}
case "$action" in install|keys|check) ;; *) fail "Use install, keys or check.";; esac
home=${CHROMA_HOME:-/mnt/user/appdata/chroma-likeness}
name=chroma-likeness
label=chroma.unraid.home
self=$(readlink -f "${BASH_SOURCE[0]}")
[[ $home == /* && $home != / && $home != *,* && ! -L $home ]] || fail "Choose a dedicated absolute appdata directory."
command -v docker >/dev/null || fail "Enable Docker in Unraid first."
docker info >/dev/null || fail "Docker is unavailable."
if [[ -d $home && ! -f $home/.chroma-unraid && -n $(ls -A "$home") ]]; then
  fail "Appdata folder already contains another installation. No changes made."
fi
mkdir -p "$home"
[[ ! -L $home/.chroma-unraid ]] || fail "Invalid setup marker."
exec 9>>"$home/.chroma-unraid"
flock -n 9 || fail "Another installer is active."
chmod 700 "$home"
config="$home/private/settings"
for path in "$home/data" "$home/private" "$config" "$home/manage.sh"; do
  [[ ! -L $path ]] || fail "Unexpected symlink under appdata."
done
existing=$(docker ps -a --filter "name=^/${name}$" --format '{{.Names}}')
if [[ -n $existing ]]; then
  [[ $(docker inspect -f "{{index .Config.Labels \"$label\"}}" "$name") == "$home" ]] ||
    fail "The container name belongs to another installation. No container changed."
fi
if [[ $action == check ]]; then
  [[ -n $existing ]] || fail "Run the installer first."
  exec docker exec "$name" node doctor.mjs
fi
other=$(docker ps -a --filter label=com.docker.compose.service=chroma-worker --format '{{.Names}}')
[[ -z $other ]] || fail "Existing Compose worker detected. Keep its original project and data volume. See server/UNRAID.md."
[[ -z $(docker ps -a --filter "name=^/${name}-previous$" --format '{{.Names}}') ]] ||
  fail "Previous replacement interrupted. Inspect chroma-likeness-previous before retrying."
tmp=$(mktemp -d "$home/.install.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/private"
# On Unraid the terminal runs as root. The container always runs unprivileged.
uid=$(id -u); gid=$(id -g)
if [[ $uid == 0 ]]; then uid=1000; gid=1000; fi
worker_access(){
  if [[ $EUID == 0 ]]; then chown "$uid:$gid" "$@"; fi
}
for folder in "$home/data" "$home/private"; do
  if [[ ! -d $folder ]]; then mkdir "$folder"; worker_access "$folder"; fi
done
fields=(MARINARA_URL MARINARA_NETWORK MARINARA_ADMIN_SECRET MARINARA_BASIC_USER MARINARA_BASIC_PASS
        CHROMA_NANOGPT_KEY CHROMA_VENICE_KEY CHROMA_SPICYAPI_KEY CHROMA_RUNWARE_KEY CHROMA_GARMENT_VISION_MODEL CHROMA_REDPILL_KEY CHROMA_REDPILL_VISION_MODEL CHROMA_OPENUNCENSORED_KEY CHROMA_COMFY_URL TZ)
declare -A values=([MARINARA_NETWORK]=bridge [TZ]=America/Los_Angeles)
if [[ -f $config ]]; then
  while IFS= read -r line || [[ -n $line ]]; do
    key=${line%%=*}
    [[ $key =~ ^[A-Z_]+$ && " ${fields[*]} " == *" $key "* && $line == *=* ]] ||
      fail "Unrecognized saved settings. Original file retained."
    values[$key]=${line#*=}
  done < "$config"
fi
ask(){
  local key=$1 prompt=$2 mode=${3:-secret} reply old=${values[$1]:-}
  if [[ $mode == secret ]]; then
    if [[ -n $old ]]; then prompt+=" [saved]"; else prompt+=" [blank]"; fi
    printf '%s > ' "$prompt" >&2
    IFS= read -rs reply || fail "Input closed. No changes applied."
    printf '\n' >&2
  else
    printf '%s [%s] > ' "$prompt" "$old" >&2
    IFS= read -r reply || fail "Input closed. No changes applied."
  fi
  [[ $reply != *$'\r'* ]] || fail "Enter one value per prompt."
  if [[ $reply == - ]]; then values[$key]=''; elif [[ -n $reply ]]; then values[$key]=$reply; fi
}
printf '%s\n' "Chroma Likeness | Direct worker for an existing Marinara server" \
  "Enter keeps each saved value. A single - clears it. Secret input is hidden." \
  "Pause and drain an existing worker before replacing it. Ctrl+C cancels during setup."
if [[ $action == install ]]; then
  oldNetwork=${values[MARINARA_NETWORK]:-}
  oldUrl=${values[MARINARA_URL]:-}
  ask MARINARA_URL "Marinara URL including port, e.g. http://192.168.1.50:7860" plain
  ask MARINARA_NETWORK "Docker network (Enter for normal LAN access)" plain
  if [[ $oldUrl != "${values[MARINARA_URL]:-}" || $oldNetwork != "${values[MARINARA_NETWORK]:-}" ]]; then
    unset 'values[MARINARA_ADMIN_SECRET]' 'values[MARINARA_BASIC_USER]' 'values[MARINARA_BASIC_PASS]'
  fi
  ask TZ "Time zone" plain
fi
[[ ${values[MARINARA_URL]:-} =~ ^https?://[^/@?#[:space:]]+/?$ ]] || fail "Enter Marinara's HTTP(S) origin, without a path or login."
network=${values[MARINARA_NETWORK]:-}
[[ $network =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ && $network != host && $network != none ]] || fail "Use bridge or a custom Docker network."
docker network inspect "$network" >/dev/null || fail "Docker network not found."
ask_login(){
  ask MARINARA_BASIC_USER "Marinara sign-in username (HTTP Basic, if login enabled)"
  ask MARINARA_BASIC_PASS "Marinara sign-in password (HTTP Basic, if login enabled)"
  local user=${values[MARINARA_BASIC_USER]:-} pass=${values[MARINARA_BASIC_PASS]:-}
  [[ -z $user && -z $pass || -n $user && -n $pass ]] || fail "Enter both Marinara login fields or clear both. No changes applied."
  [[ $user != *:* ]] || fail "The Marinara username cannot contain a colon."
}
ask MARINARA_ADMIN_SECRET "Separate Marinara admin secret (optional, leave blank unless configured)"
ask_login
ask CHROMA_NANOGPT_KEY "NanoGPT API key for writing"
ask CHROMA_VENICE_KEY "Venice API key for writing, images or vision"
ask CHROMA_SPICYAPI_KEY "SpicyAPI key for images"
ask CHROMA_RUNWARE_KEY "Runware key for images"
ask CHROMA_GARMENT_VISION_MODEL "Venice vision model ID for optional learning" plain
ask CHROMA_REDPILL_KEY "RedPill API key for writing or vision"
ask CHROMA_REDPILL_VISION_MODEL "Optional RedPill multi-image model ID for learning (overrides Venice, - clears)" plain
ask CHROMA_OPENUNCENSORED_KEY "OpenUncensored key for images (optional)"
ask CHROMA_COMFY_URL "Direct ComfyUI origin, e.g. http://192.168.1.50:8188 (optional)" plain
[[ -z "${values[CHROMA_COMFY_URL]:-}" || "${values[CHROMA_COMFY_URL]}" =~ ^https?://[^/@?#[:space:]]+/?$ ]] || fail "Use a ComfyUI HTTP(S) origin without login or path."
stage_settings(){
  for key in "${fields[@]}"; do printf '%s=%s\n' "$key" "${values[$key]:-}"; done > "$tmp/private/settings"
  chmod 600 "$tmp/private/settings"
  worker_access "$tmp/private" "$tmp/private/settings"
}
stage_settings
if [[ $action == keys && -n $existing ]]; then
  image=$(docker inspect -f '{{.Image}}' "$name")
else
  mkdir "$tmp/build"
  hash=$(awk '$1=="#" && $2=="CHROMA_PAYLOAD" {print $3; exit}' "$self")
  if [[ -n $hash ]]; then
    sed '1,/^# CHROMA_PAYLOAD /d;s/^# //' "$self" | base64 -d > "$tmp/payload"
    printf '%s  %s\n' "$hash" "$tmp/payload" | sha256sum -c --status - || fail "Installer damaged. Download again."
    tar -xzf "$tmp/payload" --strip-components=1 -C "$tmp/build"
  else
    src="$(dirname "$self")/../server"
    cp "$src"/{Dockerfile,package.json,*.mjs} "$tmp/build/"
  fi
  chmod 644 "$tmp/build/"*
  docker build --iidfile "$tmp/image" -t chroma-likeness:unraid "$tmp/build"
  image=$(cat "$tmp/image")
fi
opts=(--init --network "$network" --user "$uid:$gid" --read-only --cap-drop ALL
      --security-opt no-new-privileges --env CHROMA_UNRAID=1 --env NODE_OPTIONS=--import=/opt/chroma/unraid-config.mjs
      --mount "type=bind,src=$home/data,dst=/data")
save_helper(){
  cp "$self" "$tmp/manage.sh"
  mv -f "$tmp/manage.sh" "$home/manage.sh"
}
printf '%s\n' "Checking Marinara, models and data access. No provider calls."
preflight(){
  docker run --rm "${opts[@]}" --mount "type=bind,src=$tmp/private,dst=/run/chroma,readonly" "$image" node doctor.mjs
}
result=0
preflight || result=$?
if [[ $result == 41 ]]; then
  echo "HTTP 401 from the Marinara API. Use the login for the Marinara web page. Keep provider keys unchanged."
  printf 'Correct the Marinara login and retry once without rebuilding? [y/N] ' >&2
  if IFS= read -r answer && [[ $answer == [yY] || $answer == [yY][eE][sS] ]]; then
    ask_login
    stage_settings
    result=0
    preflight || result=$?
  fi
fi
if [[ $result != 0 ]]; then
  if [[ ! -f $config && -z $existing ]]; then
    mv "$tmp/private/settings" "$config"
    save_helper
    echo "First setup saved. Fix the failed check, then rerun the installer."
  fi
  fail "Preflight failed. No worker started or replaced."
fi
if [[ -f $config ]]; then cp -p "$config" "$tmp/previous"; fi
if [[ -n $existing ]]; then
  running=$(docker inspect -f '{{.State.Running}}' "$name")
  docker stop --time 480 "$name" >/dev/null
  if ! docker rename "$name" "$name-previous"; then
    if [[ $running == true ]]; then docker start "$name" >/dev/null; fi
    fail "Could not stage the existing container."
  fi
fi
rollback(){
  if [[ -f $tmp/previous ]]; then mv -f "$tmp/previous" "$config"; fi
  if [[ -n $existing ]]; then
    docker rename "$name-previous" "$name"
    if [[ $running == true ]]; then docker start "$name" >/dev/null; fi
  fi
  fail "New worker failed to start. Check Docker and rerun the installer."
}
mv -f "$tmp/private/settings" "$config" || rollback
cid=$(docker create --name "$name" --label "$label=$home" --restart unless-stopped --stop-timeout 480 \
  "${opts[@]}" --mount "type=bind,src=$home/private,dst=/run/chroma,readonly" "$image") || rollback
if ! docker start "$cid" >/dev/null || ! docker exec "$cid" node -e 'process.exit(process.env.MARINARA_URL ? 0 : 1)'; then
  docker stop --time 480 "$cid" >/dev/null || true
  docker rm "$cid" >/dev/null
  rollback
fi
save_helper
if [[ -n $existing ]]; then docker rm "$name-previous" >/dev/null; fi
printf '%s\n' "Worker started. Enable or resume server monitoring in Chroma." \
  "Edit keys: bash $home/manage.sh keys" "Check: bash $home/manage.sh check" "Logs: docker logs --tail 30 $name"
exit 0
