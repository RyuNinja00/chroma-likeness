#!/usr/bin/env bash
# Build a deterministic native-worker source bundle from an exact committed tree.
# Never package the live data volume, .env, browser extension, or legacy releases.
set -euo pipefail
root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
cd "$root"
out="${1:-$root/dist/native-worker}"
rev="$(git rev-parse --verify "${2:-HEAD}^{commit}")"
version="$(git show "$rev:server/package.json" | node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{let v=JSON.parse(s).version;if(!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(v))process.exit(1);process.stdout.write(v)})')"
mkdir -p "$out"
out="$(cd "$out" && pwd -P)"
declare -a files=()
while IFS=$'\t' read -r meta path; do
  [[ "$path" =~ ^server/[a-zA-Z0-9_-]+\.mjs$ || "$path" =~ ^server/(Dockerfile|Dockerfile\.marinara|compose\.shared\.yaml|compose\.yaml|package\.json|README\.md|\.dockerignore|\.env\.example|\.gitignore)$ ]] || continue
  [[ "$meta" =~ ^100(644|755)[[:space:]]blob[[:space:]] ]] || { echo "Unexpected file type in worker package" >&2; exit 1; }
  files+=("$path")
done < <(git ls-tree -r "$rev" -- server/)
for required in Dockerfile compose.yaml package.json README.md .dockerignore .env.example worker.mjs api.mjs ledger.mjs doctor.mjs compatibility.mjs volume-audit.mjs; do
  found=false
  for path in "${files[@]}"; do [[ "$path" != "server/$required" ]] || found=true; done
  "$found" || { echo "Missing required native file: $required" >&2; exit 1; }
done
name="chroma-native-worker-$version-${rev:0:12}.tar.gz"
tmp="$(mktemp "$out/.native-worker.XXXXXX")"
trap 'rm -f "$tmp" "$tmp.sha256"' EXIT
git archive --format=tar "$rev" -- "${files[@]}" | gzip -n > "$tmp"
mv "$tmp" "$out/$name"
(cd "$out" && sha256sum "$name") > "$tmp.sha256"
mv "$tmp.sha256" "$out/$name.sha256"
printf '%s\n' "$out/$name"
