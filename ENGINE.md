# Planner 接线约定

`web/engine.js` 普通脚本，`globalThis.Planner`，同步、无依赖、无 I/O，不修改参数。时间均为 UTC Unix **整数秒**；区间默认左闭右开，只有 `windows` 返回的操作区间为**两端均包含**。非法输入抛 `RangeError`，调用方应捕获展示。`s` 同 `CONTRACT.md`。`expiries` 只传已确认同类卡；按时间升序匹配尚未过期的最早截止卡。

## 时间模式

- `Planner.solve(s)` → `[plan0, plan1, …, planN]`，每项恰用该数量，排不下为 `null`。按刷新数、最短段、最早时间元组排序。不含兑换门槛或余额假设。
- `Planner.evaluate(s, times)` → `plan = {times, count, gain, balance, tail, gaps, segments, skipped, expiries}`。`times` 为实际用卡秒数组，`expiries` 为一一对应的卡截止；`count` 含自然刷新，`gain` 为相对不用卡的刷新**次数**差；`gaps` 为各被截断段加尾段，`balance` 为最短秒数；无卡时 `balance=tail`。`segments` 为 `{start,end,kind:'base'|'auto'|'card'}`，`kind` 表示段首发生的事件。撞自然刷新不耗卡，原请求秒记入 `skipped`。越界、非递增或无可用卡抛错。
- `Planner.windows(s, minSeconds=0)` → `[{start,end,gain,...}]`，单卡、正增刷且最短段达标的精确闭区间。多卡输入按最晚截止分析单卡；指定某卡时传 `{...s,expiries:[expiry]}`。
