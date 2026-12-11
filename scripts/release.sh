#!/usr/bin/env bash
# Build the release tarball and its sha256 file, then print the
# `gh release create` command. This script does not run that command,
# does not push, and does not create a GitHub release.
set -euo pipefail
cd "$(dirname "$0")/.."

npm ci
npm run typecheck
npm test
npm run build

id=swg-dm
dir="plugins/$id"
name=$(node -p "require('./${dir}/package.json').name")
version=$(node -p "require('./${dir}/package.json').version")
manifest=$(node -p "require('./${dir}/openclaw.plugin.json').version")
manifest_id=$(node -p "require('./${dir}/openclaw.plugin.json').id")
if [ "$version" != "$manifest" ] || [ "$manifest_id" != "$id" ]; then
  echo "version or id mismatch: package=$version manifest=$manifest id=$manifest_id" >&2
  exit 1
fi

tarball="${name}-${version}.tgz"
rm -f "$tarball" "${tarball}.sha256"
npm pack "./$dir"
test -f "$tarball"
sha256sum "$tarball" | tee "${tarball}.sha256"

cat <<EOF

Tarball: $tarball
Checksum file: ${tarball}.sha256

The following command is NOT run:

gh release create "swg-dm-v${version}" "$tarball" "${tarball}.sha256" \\
  --repo magaoidh-swg/openclaw-swg \\
  --title "swg-dm v${version}" \\
  --notes "openclaw plugins install ./${tarball} — see plugins/${id}/README.md for config."
EOF
