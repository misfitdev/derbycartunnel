#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
prototype=$(mktemp -t will-it-race-rust)
trap 'rm -f "$prototype"' EXIT
rustc --edition 2021 --target wasm32-unknown-unknown --crate-type cdylib \
  -C opt-level=3 -C lto -C panic=abort -C strip=symbols engine/prototype.rs -o "$prototype"
node engine/benchmark.mjs frontend/public/engine/tunnel.wasm "$prototype"
