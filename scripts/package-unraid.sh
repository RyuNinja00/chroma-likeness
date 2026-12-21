#!/usr/bin/env bash
# Assemble the portable installer from one committed revision with no local settings.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
out=${1:-releases/Chroma-Unraid.sh}
rev=$(git rev-parse --verify "${2:-HEAD}^{commit}")
mkdir -p "$(dirname "$out")"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
mapfile -t modules < <(git ls-tree -r --name-only "$rev" -- server | grep -E '^server/[a-zA-Z0-9_-]+\.mjs$')
git archive "$rev" server/Dockerfile server/package.json "${modules[@]}" | gzip -n > "$tmp/payload"
git show "$rev:scripts/install-unraid.sh" > "$tmp/script"
printf '\n# CHROMA_PAYLOAD %s\n' "$(sha256sum "$tmp/payload" | cut -d' ' -f1)" >> "$tmp/script"
base64 "$tmp/payload" | sed 's/^/# /' >> "$tmp/script"
bash -n "$tmp/script"
cp "$tmp/script" "$out"
printf '%s\n' "$out"
