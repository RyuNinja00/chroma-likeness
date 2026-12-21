#!/usr/bin/env bash
# Offline packaging smoke test; uses only synthetic/untracked canaries.
set -euo pipefail
root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
cd "$root"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
first="$(bash scripts/package-native-worker.sh "$scratch/one" HEAD)"
second="$(bash scripts/package-native-worker.sh "$scratch/two" HEAD)"
cmp "$first" "$second"
(cd "$(dirname "$first")" && sha256sum -c "$(basename "$first").sha256")
while IFS= read -r path; do
 [[ "$path" == "server/" || "$path" =~ ^server/[a-zA-Z0-9_-]+\.mjs$ || "$path" =~ ^server/(Dockerfile|Dockerfile\.marinara|compose\.shared\.yaml|compose\.yaml|package\.json|README\.md|\.dockerignore|\.env\.example|\.gitignore)$ ]] || { echo "Unexpected archive entry: $path" >&2; exit 1; }
done < <(tar -tzf "$first")
mkdir "$scratch/unpacked"
tar -xzf "$first" -C "$scratch/unpacked" --no-same-owner --no-same-permissions
for f in "$scratch/unpacked/server/"*.mjs; do node --check "$f"; done
test -f "$scratch/unpacked/server/.env.example"
test ! -e "$scratch/unpacked/server/.env"
test ! -e "$scratch/unpacked/server/data"
test ! -e "$scratch/unpacked/extension"
# Ensure test suite and user secrets are not part of a runtime distribution.
test ! -e "$scratch/unpacked/server/test"
echo "Native worker bundle reproducibility, allowlist and module syntax verified"
