#!/usr/bin/env bash
set -euo pipefail
cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

revision=a3d14082b777eac3e34b27509dcf5839b2532361
backend_sha256=7f3489bd651390b2bc9ae507abdea877d2a812d3e152c5fa7b8f7127f4243ea3

verify_sdk() (
    cd -- "$1"
    export LC_ALL=C
    if [[ ! -d backend || -n $(find backend -path backend/target -prune -o -type l -print -quit) ]]; then
        echo 'Expected an upstream backend source tree without symlinks.' >&2
        exit 1
    fi
    digest=$(find backend -path backend/target -prune -o -type f -print0 |
        sort -z | xargs -0 sha256sum | sha256sum)
    if [[ ${digest%% *} != "$backend_sha256" ]]; then
        echo "Upstream backend does not match zyycn/codex-proxy-rs@$revision." >&2
        exit 1
    fi
)

if [[ -e .upstream || -L .upstream ]]; then
    verify_sdk .upstream
else
    (
        staging=$(mktemp -d .upstream.XXXXXXXX)
        trap 'rm -rf -- "$staging"' EXIT
        curl -fsSL --retry 3 --proto '=https' "https://codeload.github.com/zyycn/codex-proxy-rs/tar.gz/$revision" |
            tar -xz -C "$staging" --strip-components=1 "codex-proxy-rs-$revision/backend"
        verify_sdk "$staging"
        mv -T -- "$staging" .upstream
    )
fi

export RUSTUP_TOOLCHAIN=1.99.1
if [[ $(rustc --version) != "rustc $RUSTUP_TOOLCHAIN "* || $(cargo --version) != "cargo $RUSTUP_TOOLCHAIN "* ]]; then
    echo "Install rustc and cargo $RUSTUP_TOOLCHAIN before building." >&2
    exit 1
fi

CARGO_HOME=$(realpath -m -- "${CARGO_HOME:-$HOME/.cargo}")
export CARGO_HOME
remaps=("--remap-path-prefix=$PWD=/reset-planner" "--remap-path-prefix=$CARGO_HOME=/cargo")
export RUSTFLAGS="${remaps[*]}"
unset CARGO_ENCODED_RUSTFLAGS
if [[ $PWD$CARGO_HOME == *[[:space:]]* ]]; then
    export CARGO_ENCODED_RUSTFLAGS="${remaps[0]}"$'\x1f'"${remaps[1]}"
fi
