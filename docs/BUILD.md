# 从源码构建

插件 `xiaoyu.reset-planner` 1.2.0（Apache-2.0）面向 Codex Proxy RS 3.64.0，构建目标为 `x86_64-unknown-linux-gnu`。在 Linux x86_64（glibc）上从项目根目录执行：

```bash
rustup toolchain install 1.99.1 --profile minimal
./scripts/build.sh
./scripts/package.sh
```

已在 `PATH` 中提供独立的 `rustc` 和 `cargo` 1.99.1 时，可跳过 rustup 安装。还需要 Bash、C 链接器（如 GCC）、GNU coreutils、findutils、tar、gzip、curl、Git、Python 3 和 Node.js（建议 22）。首次构建需要访问 GitHub 和 crates.io。

## 构建与校验

`build.sh` 先准备 SDK，再执行 `cargo test --locked` 和 `cargo build --release --locked`。二进制位于 `target/x86_64-unknown-linux-gnu/release/cpr-reset-planner`。脚本固定工具链，覆盖外部 Rust 编译标志，将项目根目录和 `CARGO_HOME` 分别映射为 `/reset-planner` 和 `/cargo`，避免把本地绝对路径写入产物。

SDK 和打包工具均取自官方 [zyycn/codex-proxy-rs 的固定提交](https://github.com/zyycn/codex-proxy-rs/tree/a3d14082b777eac3e34b27509dcf5839b2532361)。`scripts/prepare-sdk.sh` 在 `.upstream/` 不存在时下载该提交的源码归档，只解出 `backend/`，校验后放入 `.upstream/backend/`。每次使用都按路径排序，对后端普通文件的 SHA-256 清单再次计算 SHA-256，与脚本固定值比较（排除 `backend/target/`）。校验不符会中止，不覆盖已有目录。请先检查并移走不匹配的 `.upstream/`，再重试。该目录不纳入版本控制。

## 打包与验包

`package.sh` 使用已有 release 二进制，不重新编译插件。修改 Rust 源码、依赖或 `plugin.json` 后须先重跑 `build.sh`。默认从已校验的上游源码复制 CLI 与 SDK 两个 crate，使用独立工作区和 `scripts/cli.lock`（`--locked`）构建官方 `codex-proxy-plugin-cli`，输出到 `target/cli/`。如已有同一提交构建的可信 CLI，可跳过该步骤：

```bash
CPR_PLUGIN=/absolute/path/to/cpr-plugin ./scripts/package.sh
```

脚本调用 `scripts/bundle.py --preview` 检查 JavaScript 语法并生成正式页面和离线预览，再调用 `cpr-plugin package` 生成安装包及摘要，最后自动校验。可手动复核：

```bash
(cd dist && sha256sum -c xiaoyu.reset-planner-1.2.0-x86_64-unknown-linux-gnu.tar.gz.sha256)
```

安装使用 `dist/xiaoyu.reset-planner-1.2.0-x86_64-unknown-linux-gnu.tar.gz`。`dist/reset-planner-preview.html` 含演示数据，不在安装包内。离线构建需提前准备完整的 `.upstream/backend/` 和 Cargo 依赖缓存；已有对应版本的打包工具时可改用 `CPR_PLUGIN`。
