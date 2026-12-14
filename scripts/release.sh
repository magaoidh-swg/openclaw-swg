#!/usr/bin/env bash
# Build one plugin's release tarball and its sha256 file, then print the
# `gh release create` command. This script does not run that command,
# does not push, and does not create a GitHub release.
#
#   scripts/release.sh                 # swg-emu-precu (the default)
#   scripts/release.sh swg-source-nge  # once it is more than a scaffold
set -euo pipefail
cd "$(dirname "$0")/.."

id="${1:-swg-emu-precu}"
dir="plugins/$id"
if [ ! -f "$dir/package.json" ] || [ ! -f "$dir/openclaw.plugin.json" ]; then
  echo "unknown plugin: $id (no $dir/package.json or openclaw.plugin.json)" >&2
  exit 1
fi
if [ "$(node -p "Boolean(require('./${dir}/package.json').private)")" = "true" ]; then
  echo "$id is a scaffold (package.json private): nothing to release yet" >&2
  exit 1
fi

npm ci
npm run typecheck
npm test
npm run build

name=$(node -p "require('./${dir}/package.json').name")
version=$(node -p "require('./${dir}/package.json').version")
manifest=$(node -p "require('./${dir}/openclaw.plugin.json').version")
manifest_id=$(node -p "require('./${dir}/openclaw.plugin.json').id")
if [ "$version" != "$manifest" ] || [ "$manifest_id" != "$id" ]; then
  echo "version or id mismatch: package=$version manifest=$manifest id=$manifest_id" >&2
  exit 1
fi
test -f "$dir/dist/index.js"

tarball="${name}-${version}.tgz"
rm -f "$tarball" "${tarball}.sha256"
npm pack "./$dir"
test -f "$tarball"
sha256sum "$tarball" | tee "${tarball}.sha256"

cat <<EOT

Tarball: $tarball
Checksum file: ${tarball}.sha256

The following command is NOT run:

gh release create "${id}-v${version}" "$tarball" "${tarball}.sha256" \
  --repo magaoidh-swg/openclaw-swg \
  --title "${id} v${version}" \
  --notes "openclaw plugins install ./${tarball} — see plugins/${id}/README.md for config."
EOT
