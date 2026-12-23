#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

WASM_BINDGEN_VERSION="$(sed -n 's/^wasm-bindgen = "=\([0-9.]*\)"$/\1/p' two-region-list/Cargo.toml)"
if [[ ! "$WASM_BINDGEN_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "two-region-list must declare one exact wasm-bindgen version" >&2
  exit 1
fi

rustup target add wasm32-unknown-unknown
if ! command -v wasm-bindgen >/dev/null 2>&1 || [[ "$(wasm-bindgen --version)" != "wasm-bindgen ${WASM_BINDGEN_VERSION}" ]]; then
  cargo install wasm-bindgen-cli --version "${WASM_BINDGEN_VERSION}" --locked
fi

cargo build --release --target wasm32-unknown-unknown --locked -p server-lab-two-region-list
rm -rf web/wasm
mkdir -p web/wasm
wasm-bindgen \
  target/wasm32-unknown-unknown/release/server_lab_two_region_list.wasm \
  --out-dir web/wasm \
  --target web
