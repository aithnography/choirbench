#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
RUSTFLAGS="-C target-feature=+simd128" cargo build --locked --manifest-path engine/Cargo.toml --target wasm32-unknown-unknown --release
cp engine/target/wasm32-unknown-unknown/release/choirbench_dsp.wasm public/audio/detector.wasm
