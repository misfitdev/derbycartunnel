#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
bundle="$(mktemp -t will-it-race-replays).mjs"
trap 'rm -f "$bundle" "${bundle%.mjs}"' EXIT
frontend/node_modules/.bin/esbuild engine/generate-replays.ts --bundle --platform=node \
  --format=esm --loader:.wgsl=text --define:import.meta.env.BASE_URL='"/"' --outfile="$bundle"
node "$bundle"
