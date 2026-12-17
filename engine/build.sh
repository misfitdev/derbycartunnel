#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p frontend/public/engine
em++ engine/browser.cpp -std=c++17 -O3 -fwasm-exceptions --no-entry \
  -sSTANDALONE_WASM -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=268435456 \
  -sEXPORTED_FUNCTIONS=_malloc,_free,_raster,_solve,_voxelize,_collision \
  -o frontend/public/engine/tunnel.wasm
