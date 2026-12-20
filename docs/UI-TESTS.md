# 界面回归测试

在仓库根目录运行以下命令。需要 Node.js 22、npm、Python 3 和支持简体中文的系统字体（如 Noto Sans CJK SC）。测试只使用本地页面和 `web/demo.js` 的模拟数据，不需要启动服务、连接宿主或提供账号。

## 安装测试依赖

```sh
npm install --prefix . --no-save --package-lock=false playwright-core@1.61.1
node node_modules/playwright-core/cli.js install chromium
```

`playwright-core` 不会自动下载浏览器。第二条命令安装与该版本匹配的 Chromium；如果 Linux 环境缺少系统依赖，可以改用 `node node_modules/playwright-core/cli.js install --with-deps chromium`。

已有兼容的 Chromium 时，可跳过第二条命令，设置 `CHROMIUM_PATH` 为浏览器可执行文件的绝对路径。例如，在支持 `command -v` 的终端中：

```sh
export CHROMIUM_PATH="$(command -v chromium)"
```

不设置 `CHROMIUM_PATH` 时，三份脚本均使用 Playwright 默认管理的 Chromium。

## 生成页面并运行

```sh
python3 scripts/bundle.py --preview
node tests/ui.cjs
node tests/segments.cjs
node tests/proportion.cjs
```

修改 `web/` 后请重新生成 `assets/planner.html` 和 `dist/reset-planner-preview.html`，避免测到旧页面。三个脚本可独立运行，均使用无头 Chromium、`Asia/Shanghai` 时区和减少动态效果模式。断言失败、页面脚本报错或出现非 `file:` 请求时，脚本以非零状态退出。

- `ui.cjs`：在 11 种视口中检查沙箱布局、GET 请求、滑杆、账号切换、导入导出、手动模拟、额外重置增删改、同秒冲突和 32 个重置点的密集布局，并验证独立预览页。
- `segments.cjs`：在 4 种宽度下检查 5 种时长在模拟和对比视图中的比例、标签与点击详情，共 40 个用例。
- `proportion.cjs`：在 4 种宽度下分别往返拖动 81 个位置，检查滑块、时间轴比例、端点和标签边界。

截图保存在 `dist/screenshots/`，重复运行会覆盖同名文件。截图用于人工检查，不作像素比对。
