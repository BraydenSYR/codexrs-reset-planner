#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/prepare-sdk.sh"

target=x86_64-unknown-linux-gnu
cargo test --locked --target "$target" --target-dir target
cargo build --release --locked --target "$target" --target-dir target
