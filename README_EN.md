# Reset Planner for Codex Proxy RS

[Try the demo](https://braydensyr.github.io/codexrs-reset-planner/) · [Get the plugin](https://github.com/BraydenSYR/codexrs-reset-planner/releases/latest) · [中文](README.md)

Compare using a reset credit now, just before expiry, or at a time you choose. Drag the timeline to see how many resets fit before the subscription period ends and how long each interval lasts. This community plugin **never redeems credits**. The interface is in Chinese; times are shown in UTC+8.

![Comparing two credits against the natural reset schedule](docs/compare.png)

In the synthetic demo, select **开发** and open **对比** (Compare). The example shows two natural resets, three with a single credit and four with two credits. Switch back to **模拟** (Simulate) and move the slider. **账号** (Account) shows the underlying schedule and lets you enter a single-credit scenario manually.

**额外重置** (Extra resets) lets you add, edit or remove up to 32 expected reset times in UTC+8. Each restarts the weekly cycle in the simulation without spending a credit. Simultaneous resets count once. Changes recompute the recommended schedule for this account only and are cleared when its data is reloaded. Purple intervals start at an extra reset.

In the demo, insert `2030-06-04 08:00` and select **查看模拟** → **不用卡**. The next natural reset moves to June 11 at 08:00.

The planner maximizes the number of resets, then maximizes the shortest interrupted or final interval. Ties favor earlier times. It assumes each credit immediately restarts the weekly cycle. Current balance, usage history and short-window quotas do not affect the recommendation. A simulated reset does not guarantee redemption eligibility or additional usable quota.

## Installation

Requires **Codex Proxy RS 3.64.0 exactly**, Linux x86_64 (glibc). In Plugin Management, install from GitHub using `BraydenSYR/codexrs-reset-planner` and tag `v1.3.0`. Alternatively, upload the `xiaoyu.reset-planner-…tar.gz` release asset as-is, not the source archive. Check the SHA-256, publisher `xiaoyu`, version and platform. Enable the instance and open **重置卡规划**. No model bindings or API keys are required.

Prefer a standalone preview? Open `reset-planner-preview.html` from the release in your browser. It uses synthetic data and does not connect to a gateway.

## Trust and privacy

Codex Proxy RS runs `trustedProcess` plugins with gateway privileges, **not in a sandbox**. Review the source before installing. This plugin provides a private Management v2 page and two GET routes. It reads OpenAI OAuth account metadata and snapshots via the host. It never requests raw credentials, invokes models or changes automation settings. Reading inventory may cause the host to renew credentials or synchronize an existing schedule. Host automation runs independently. Simulations live in page memory; exported scenarios contain timings, not account IDs.

## Development

On Linux x86_64 with Rust/Cargo 1.99.1, a C linker, GNU tools, curl, Python 3 and Node.js 22:

```bash
node tests/engine.cjs
python3 scripts/bundle.py --preview
./scripts/build.sh
python3 tests/backend-wire.py
./scripts/package.sh
```

The first two commands work without Rust or a gateway. The build downloads and verifies the pinned [upstream SDK](https://github.com/zyycn/codex-proxy-rs/tree/a3d14082b777eac3e34b27509dcf5839b2532361), runs Rust tests and builds the binary. Packaging builds the official CLI and writes the archive and checksum to `dist/`. See [build notes](docs/BUILD.md), [UI tests](docs/UI-TESTS.md) and [management API](CONTRACT.md). Use synthetic scenarios in bug reports.

[Apache-2.0](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.txt). Not an official Codex Proxy RS distribution.
