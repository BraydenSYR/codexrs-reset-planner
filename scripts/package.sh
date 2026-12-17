#!/usr/bin/env bash
set -euo pipefail
cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

target=x86_64-unknown-linux-gnu
binary="target/$target/release/cpr-reset-planner"
if [[ ! -x $binary ]]; then
    echo 'Missing release binary. Run scripts/build.sh first.' >&2
    exit 1
fi

if [[ -n ${CPR_PLUGIN:-} ]]; then
    cli=$CPR_PLUGIN
else
    source scripts/prepare-sdk.sh
    # Build the two official crates without resolving unrelated gateway Git dependencies.
    mkdir -p target
    staging=$(mktemp -d target/cli-source.XXXXXXXX)
    trap 'rm -rf -- "$staging"' EXIT
    mkdir -p "$staging/apps" "$staging/crates/gateway-plugin"
    cp -R .upstream/backend/apps/plugin-cli "$staging/apps/"
    cp -R .upstream/backend/crates/gateway-plugin/sdk "$staging/crates/gateway-plugin/"
    {
        printf '%s\n' '[workspace]' 'members = ["apps/plugin-cli", "crates/gateway-plugin/sdk"]' 'resolver = "3"'
        sed -n '/^\[workspace.package\]/,/^\[profile.dev\]/{ /^\[profile.dev\]/!p; }' .upstream/backend/Cargo.toml
    } > "$staging/Cargo.toml"
    cp scripts/cli.lock "$staging/Cargo.lock"
    cargo build --release --locked --manifest-path "$staging/Cargo.toml" \
        --package codex-proxy-plugin-cli --bin cpr-plugin --target-dir target/cli
    cli=target/cli/release/cpr-plugin
fi

python3 scripts/bundle.py --preview
"$cli" package --manifest plugin.json --binary "$binary" --target "$target" --output-dir dist
package=$(node -p 'const {publisher, name, version} = require("./plugin.json"); `${publisher}.${name}-${version}`')
(cd dist && sha256sum -c -- "$package-$target.tar.gz.sha256")
