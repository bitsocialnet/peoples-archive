#!/bin/sh
# Export unmodified, pinned clients without touching the contributor's checkouts.
# Run from the repository root with Node 24.24.0 and Corepack.
set -eu
mkdir -p local/cross
export YARN_ENABLE_TELEMETRY=0 YARN_ENABLE_SCRIPTS=false
build_client() {
    client="$1"
    revision="$2"
    target="local/cross/$client"
    if test -e "$target"; then
        echo "Destination already exists: $target. Use a fresh checkout for a new build." >&2
        exit 1
    fi
    git -C "../$client" cat-file -e "$revision^{commit}"
    mkdir "$target"
    git -C "../$client" archive "$revision" | tar -xf - -C "$target"
    (
        cd "$target"
        corepack yarn install --immutable --mode=skip-build
        if test "$client" = "5chan"; then
            export DIRECTORIES_SOURCE_PATH=src/data/5chan-directories VITE_COMMIT_REF="$revision"
        fi
        YARN_ENABLE_NETWORK=0 corepack yarn build
        test -f build/index.html
    )
}
build_client seedit 208ffad7232378e99edba5fc67ca6aab6ed048e7
build_client bitsocial-forum 89e304b1294693a3f85a9caed26304b10ce033d6
build_client 5chan a8bdf37c6c1457afc46b532ac0436f534b804fb6
