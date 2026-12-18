#!/usr/bin/env bash
# Builds a minimal local image tagged node:22-bookworm-slim from this machine's Node 22,
# for machines that can't reach Docker Hub. It is only a stand-in for testing the
# installer and worker; the real install on Unraid pulls the official image.
set -euo pipefail
[[ $(node -v) == v22.* ]] || { echo "Needs Node 22 on this machine." >&2; exit 1; }
work=$(mktemp -d); trap 'rm -rf -- "$work"' EXIT
r="$work/root"; mkdir -p "$r"/{usr/bin,usr/local/bin,bin,etc,tmp,home/node,root,var/lib/apt/lists}
chmod 1777 "$r/tmp"
cp -L "$(command -v node)" "$r/usr/local/bin/node"
for b in dash flock rm cat mkdir chown ls cp mv chmod rmdir sleep env id true; do cp -L "/usr/bin/$b" "$r/usr/bin/$b"; done
ln -s dash "$r/usr/bin/sh"; ln -s /usr/bin/dash "$r/bin/sh"
for f in $(ldd "$r"/usr/local/bin/node "$r"/usr/bin/* 2>/dev/null | awk '/=>/{print $3} /ld-linux/{print $1}' | sort -u); do
  mkdir -p "$r$(dirname "$f")"; cp -L "$f" "$r$f"
done
printf '#!/bin/sh\n# Stand-in: flock is already present.\nexit 0\n' > "$r/usr/bin/apt-get"; chmod 755 "$r/usr/bin/apt-get"
printf 'root:x:0:0:root:/root:/bin/sh\nnode:x:1000:1000::/home/node:/bin/sh\n' > "$r/etc/passwd"
printf 'root:x:0:\nnode:x:1000:\n' > "$r/etc/group"
chown 1000:1000 "$r/home/node"
tar -C "$r" -c . | docker import --change 'ENV PATH=/usr/local/bin:/usr/bin:/bin' --change 'CMD ["node"]' - node:22-bookworm-slim >/dev/null
echo "Built stand-in node:22-bookworm-slim (Node $(node -v))."
