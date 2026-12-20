# 重置卡规划 · Reset Planner

[在线试用](https://braydensyr.github.io/codexrs-reset-planner/) · [下载安装包](https://github.com/BraydenSYR/codexrs-reset-planner/releases/latest) · [English](README_EN.md) · [算法说明](ENGINE.md)

**现在用卡，还是等到快过期？** 在 [Codex Proxy RS](https://github.com/zyycn/codex-proxy-rs) 的管理页拖动时间轴，比较每个方案能刷新几次，以及最后一轮还剩多久。插件只做模拟，不会替你兑换。

![单卡模拟：拖动滑块调整用卡时间，色块长度代表实际时长](docs/planner.png)

## 试一个例子

打开[演示页](https://braydensyr.github.io/codexrs-reset-planner/)，切到「开发」账号，点击「对比」。这组示例中，不用卡可刷新 2 次，一张卡均衡方案为 3 次，两张卡为 4 次。回到「模拟」试着把第一张卡往前拖，观察哪一段时间会缩短。当前演示采用虚构账号和 2030 年 6 月的模拟时间，不需要登录。

想模拟一次计划外重置？打开「额外重置」，输入 `2030-06-04 08:00` 并点「插入重置」。选择「查看模拟」→「不用卡」，可以看到紫色时段从 6 月 4 日 08:00 开始，下一次自然刷新移至 6 月 11 日 08:00。

![双卡对比：不用卡、原生计划、当前模拟和均衡方案](docs/compare.png)

- **模拟**：自由拖动，按小时微调或精确到秒。多卡时可单独选择第几张卡。界面时间为北京时间（UTC+8）。
- **额外重置**：输入预计的官方重置时间（北京时间），点「插入重置」。可逐条修改、删除，最多 32 个。紫色时段从额外重置开始；模拟不耗卡，假设周周期从此刻重新开始。与自然刷新或用卡同秒只算一次。每次修改后按推荐重新排卡；仅影响当前账号，本页重新读取后清空。
- **对比**：先在当前订阅期内争取更多刷新，再让被截断的时段和尾段中最短的一段尽量长。相同条件下优先较早的用卡时间。
- **账号**：查看库存、订阅截止、周重置和原生自动化状态。数据不全时可手动试算单卡，或用只含时间与周期的 JSON 复算。

算法假设用卡会立即重排周窗口。**不使用剩余额度、历史负载或 5 小时窗口来推荐时间**。刷新次数不是可用额度；推荐时刻不保证符合实际兑换条件。

## 安装

| 插件 ID | 宿主版本 | 平台 | 运行方式 |
| --- | --- | --- | --- |
| `xiaoyu.reset-planner` | Codex Proxy RS **3.64.0**（精确匹配） | Linux x86_64 · glibc | Management v2 · trustedProcess |

1. 在宿主「插件管理」中选择安装 → **GitHub**，填写 `BraydenSYR/codexrs-reset-planner`，指定标签 `v1.3.0`。也可从 [Releases](https://github.com/BraydenSYR/codexrs-reset-planner/releases) 下载 `xiaoyu.reset-planner-…tar.gz` 后直接上传，**不要解压，也不要选 Source code**。
2. 核对发布者 `xiaoyu`、版本、平台和 SHA-256，确认信任后安装。已安装旧版时，在原实例中确认切换版本。
3. 确认实例启用并发布，打开「重置卡规划」。无须填写 API Key，也不需要配置模型绑定。

如果只想离线体验，请下载 Release 中的 `reset-planner-preview.html`，在浏览器打开即可。

## 权限和数据

这是独立的社区插件。宿主以网关的系统身份运行可信进程，**不是沙箱**。只安装你信任的代码。摘要能校验内容，不能证明来源。

插件仅注册私有管理页和 `GET accounts`、`GET snapshot`。打开页面后会读取启用的 OpenAI OAuth 账号，最多同时查询两个快照；停用账号仅手选时读取。插件不请求原始凭据，不调用模型、不修改自动化设置，也不发送兑换请求。读取库存时，宿主可能刷新凭据或同步已有用卡计划；启用的宿主自动化仍会独立运行。模拟仅存在当前页面内存中，重新读取会重建模拟。

## 开发

Linux x86_64、Rust/Cargo 1.99.1、Node.js 22、Python 3。完整依赖与 SDK 校验见[构建指南](docs/BUILD.md)。只运行前两行即可测试算法并生成离线预览，不需要 Rust 或宿主。

```bash
node tests/engine.cjs
python3 scripts/bundle.py --preview
./scripts/build.sh
python3 tests/backend-wire.py
./scripts/package.sh
```

[界面回归测试](docs/UI-TESTS.md) · [管理接口](CONTRACT.md) · [版本记录](CHANGELOG.md) · [反馈问题](https://github.com/BraydenSYR/codexrs-reset-planner/issues)

反馈时请注明宿主与插件版本，使用合成时间数据，勿附真实账号、令牌或完整管理日志。

## 许可

[Apache License 2.0](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.txt)。插件基于上游官方 SDK 构建，并非上游官方发行版。
