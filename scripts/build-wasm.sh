#!/usr/bin/env bash
# Builds the Rust core into a WebAssembly ES module the frontend can import.
#
#   --target web   → emit an ES module with an async `init()` that fetches the
#                    .wasm file. Works in the page and in module Web Workers.
#   --release      → use [profile.release] from the workspace Cargo.toml.
#   --no-pack      → skip generating a package.json; we import the files directly.
#
# Output goes to web/src/wasm/ (git-ignored).
set -euo pipefail
cd "$(dirname "$0")/.."
wasm-pack build core \
  --target web \
  --release \
  --out-dir ../web/src/wasm \
  --out-name featherpix_core \
  --no-pack
ls -l web/src/wasm/featherpix_core_bg.wasm
