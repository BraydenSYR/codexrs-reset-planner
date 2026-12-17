(() => {
  'use strict';

  const byTime = (left, right) => left - right;
  const integer = value => Number.isSafeInteger(value) && Math.abs(value) <= 8640000000000;
  const cycles = (first, stop, period) => Math.max(0, Math.ceil((stop - first) / period));

  function check(condition, reason) {
    if (!condition) throw new RangeError(reason);
  }

  function scenario(input) {
    const {start, natural, end, period, expiries} = input;
    check([start, natural, end, period].every(integer) && start < end && natural >= start && period > 0,
      '需要有效的起点、下次自然刷新、本期截止和正周期（整秒）');
    check(Array.isArray(expiries) && expiries.length <= 128 && expiries.every(integer), '卡截止须为整秒，最多 128 张');
    check(Math.ceil((end - start) / period) <= 8192, '模拟周期过多，请缩短范围');
    return {start, natural, end, period, expiries: [...expiries].sort(byTime)};
  }

  function checkTimes(state, times) {
    check(Array.isArray(times) && times.length <= 512, '用卡请求最多 512 次');
    let previous = state.start - 1;
    for (const at of times) {
      check(integer(at) && previous < at && at < state.end, '用卡须在本期内并按整秒严格递增');
      previous = at;
    }
  }

  function replay(state, requests) {
    const {start, natural, end, period, expiries: inventory} = state;
    const times = [], expiries = [], gaps = [], segments = [], skipped = [];
    let last = start, next = natural, kind = 'base', count = 0, card = 0;
    function refresh(at, type) {
      if (at > last) segments.push({start: last, end: at, kind});
      count++;
      last = at;
      kind = type;
      next = at + period;
    }
    for (const at of requests) {
      while (card < inventory.length && inventory[card] <= at) card++;
      check(card < inventory.length, '此时没有仍有效的可用卡');
      while (next < at) refresh(next, 'auto');
      if (next === at) {
        refresh(at, 'auto');
        skipped.push(at);
      } else {
        gaps.push(at - last);
        times.push(at);
        expiries.push(inventory[card++]);
        refresh(at, 'card');
      }
    }
    while (next < end) refresh(next, 'auto');
    segments.push({start: last, end, kind});
    const tail = end - last;
    gaps.push(tail);
    return {times, expiries, count, gain: count - cycles(natural, end, period),
      balance: Math.min(...gaps), tail, gaps, segments, skipped};
  }

  function evaluate(input, times) {
    const state = scenario(input);
    checkTimes(state, times);
    return replay(state, times);
  }

  function earlier(left, right) {
    for (let index = 0; index < left.length; index++) {
      if (left[index] !== right[index]) return left[index] - right[index];
    }
    return 0;
  }

  function balanced(state, size) {
    const {start, natural, end, period, expiries} = state;
    if (!size) return replay(state, []);
    let best = null;
    for (const phase of [0, 1]) {
      const anchor = phase ? natural : start;
      if ((!phase && start === natural) || (period === 1 && (phase || size > 1))) continue;
      const whole = Math.floor((end - anchor - size - phase) / period);
      if (whole < 0) continue;
      let balance = Math.floor((end - anchor - whole * period) / (size + 1));
      if (!phase) balance = Math.min(balance, natural - start - 1);
      if (phase || size > 1) balance = Math.min(balance, period - 1);
      for (let index = 0; index < size; index++) {
        const deadline = Math.min(end, expiries[expiries.length - size + index]) - 1;
        if (deadline < anchor + phase + index) {
          balance = -1;
          break;
        }
        balance = Math.min(balance, Math.floor((deadline - anchor) / (index + 1)));
      }
      if (balance < 0) continue;
      const times = Array.from({length: size}, (_, index) =>
        anchor + (balance ? (index + 1) * balance : index + phase));
      const plan = replay(state, times);
      check(plan.count === phase + size + whole && plan.balance === balance && !plan.skipped.length, '时序回放校验未通过');
      if (!best || (best.count - plan.count || best.balance - plan.balance || earlier(plan.times, best.times)) < 0) best = plan;
    }
    return best;
  }

  function solve(input) {
    const state = scenario(input);
    return Array.from({length: state.expiries.length + 1}, (_, size) => balanced(state, size));
  }

  function singleCells(state) {
    const {start, natural, end, period, expiries} = state;
    const stop = Math.min(end, expiries.at(-1) ?? start);
    if (stop <= start) return [];
    const cuts = new Set([start, stop]);
    for (let at = natural; at < stop; at += period) {
      cuts.add(at);
      cuts.add(at + 1);
    }
    for (let at = end - period; at > start; at -= period) if (at < stop) cuts.add(at);
    const points = [...cuts].sort(byTime), cells = [];
    const baseline = cycles(natural, end, period);
    for (let index = 0; index + 1 < points.length; index++) {
      const first = points[index], last = points[index + 1] - 1;
      const before = cycles(natural, first, period);
      if (natural + before * period === first) continue;
      const after = cycles(first + period, end, period);
      const left = before ? natural + (before - 1) * period : start;
      cells.push({first, last, before, after, left, right: end - after * period, gain: before + 1 + after - baseline});
    }
    return cells;
  }

  function windows(input, minSeconds = 0) {
    check(Number.isFinite(minSeconds) && minSeconds >= 0, '最短时长不能为负');
    const threshold = Math.ceil(minSeconds);
    const result = [];
    for (const {first, last, left, right, gain} of singleCells(scenario(input))) {
      const start = Math.max(first, left + threshold), end = Math.min(last, right - threshold);
      if (gain > 0 && start <= end) result.push({start, end, gain, left, right});
    }
    return result;
  }

  globalThis.Planner = {solve, evaluate, windows};
})();
