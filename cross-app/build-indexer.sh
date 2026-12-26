#!/bin/sh
# Use the Node 24 installation that supplies npm, node-gyp and the matching headers.
set -eu
revision=011d31985fab6cd66ac552545c248686b6800317
target=local/cross/indexer
if test -e "$target"; then
    echo "Destination already exists: $target. Use a fresh checkout for a new build." >&2
    exit 1
fi
git -C ../bitsocial-indexer cat-file -e "$revision^{commit}"
mkdir -p "$target"
git -C ../bitsocial-indexer archive "$revision" server | tar -xf - -C "$target"
cd "$target/server"
base=$(node -p "require('node:path').dirname(require('node:path').dirname(process.execPath))")
npm ci --legacy-peer-deps --ignore-scripts --no-audit --no-fund
npm run build
for sub in node_modules/better-sqlite3 node_modules/@pkcprotocol/pkc-js/node_modules/better-sqlite3; do
    (cd "$sub" && node "$base/lib/node_modules/npm/node_modules/node-gyp/bin/node-gyp.js" rebuild --nodedir="$base" --jobs=2)
    node -e "require('./$sub')(':memory:').close()"
done
