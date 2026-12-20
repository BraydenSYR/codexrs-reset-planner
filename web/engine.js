(() => {
  'use strict';

  const byTime = (left, right) => left - right;
  const integer = value => Number.isSafeInteger(value) && Math.abs(value) <= 8640000000000;
  const cycles = (first, stop, period) => Math.max(0, Math.ceil((stop - first) / period));

  function check(condition, reason) {
    if (!condition) throw new RangeError(reason);
  }

  function scenario(input) {
    const {start, natural, end, period, expiries, resets = []} = input;
    check([start, natural, end, period].every(integer) && start < end && natural >= start && period > 0,
      '需要有效的起点、下次自然刷新、本期截止和正周期（整秒）');
    check(Array.isArray(expiries) && expiries.length <= 128 && expiries.every(integer), '卡截止须为整秒，最多 128 张');
    check(Array.isArray(resets) && resets.length <= 32, '额外重置须为数组，最多 32 次');
    const stops = [...resets];
    check(stops.every(at => integer(at) && start < at && at < end), '额外重置须在起点和本期截止之间，使用整秒');
    check(new Set(stops).size === stops.length, '额外重置时间不能重复');
    check(Math.ceil((end - start) / period) <= 8192, '模拟周期过多，请缩短范围');
    const blocks = [];
    let from = start, next = natural;
    stops.sort(byTime).push(end);
    for (const stop of stops) {
      const count = cycles(next, stop, period);
      const tail = stop - (count ? next + (count - 1) * period : from);
      blocks.push({start: from, natural: next, end: stop, period, count, tail});
      from = next = stop;
    }
    return {start, end, blocks, expiries: [...expiries].sort(byTime)};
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
    const {blocks, expiries: inventory} = state;
    const times = [], expiries = [], gaps = [], segments = [], skipped = [];
    let count = 0, baseline = 0, card = 0, request = 0;
    for (const {start, natural, end, period, count: baseCount} of blocks) {
      baseline += baseCount;
      let last = start, next = natural, kind = 'base';
      function refresh(at, type) {
        if (at > last) segments.push({start: last, end: at, kind});
        count++;
        last = at;
        kind = type;
        next = at + period;
      }
      if (start !== state.start) {
        refresh(start, 'extra');
        if (requests[request] === start) skipped.push(requests[request++]);
      }
      while (request < requests.length && requests[request] < end) {
        const at = requests[request++];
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
      gaps.push(end - last);
    }
    return {times, expiries, count, gain: count - baseline,
      balance: Math.min(...gaps), tail: gaps.at(-1), gaps, segments, skipped};
  }

  function evaluate(input, times) {
    const state = scenario(input);
    checkTimes(state, times);
    return replay(state, times);
  }

  function allocate(block, size, expiries, suffix, ceiling = Infinity) {
    const {start, natural, end, period} = block;
    let best = null;
    function consider(used, phase, count, balance) {
      const rest = suffix[size - used];
      if (!rest) return;
      count += rest.count;
      balance = Math.min(balance, rest.balance, ceiling);
      if (!best || count > best.count || (count === best.count && balance >= best.balance)) {
        best = {used, phase, count, balance};
      }
    }
    consider(0, 0, block.count, block.tail);
    for (const phase of [1, 0]) {
      const anchor = phase ? natural : start;
      if ((!phase && start === natural) || (phase && period === 1)) continue;
      let limit = phase ? period - 1 : natural - start - 1;
      for (let used = 1; used <= size; used++) {
        if (used > 1 && period === 1) break;
        const deadline = Math.min(end, expiries[expiries.length - size + used - 1]) - 1;
        if (deadline < anchor + phase + used - 1) break;
        if (used > 1) limit = Math.min(limit, period - 1);
        limit = Math.min(limit, Math.floor((deadline - anchor) / used));
        const whole = Math.floor((end - anchor - used - phase) / period);
        const balance = Math.floor((end - anchor - whole * period) / (used + 1));
        consider(used, phase, phase + used + whole, Math.min(balance, limit));
      }
    }
    return best;
  }

  function solve(input) {
    const state = scenario(input);
    const {blocks, expiries} = state, table = [];
    table[blocks.length] = [{count: 0, balance: Infinity}];
    for (let index = blocks.length - 1; index >= 0; index--) {
      table[index] = Array.from({length: expiries.length + 1}, (_, size) =>
        allocate(blocks[index], size, expiries, table[index + 1]));
    }
    return table[0].map((best, size) => {
      if (!best) return null;
      const times = [];
      for (let index = 0; size && index < blocks.length; index++) {
        const block = blocks[index], local = table[index][size];
        const {used, phase} = local.balance === best.balance ? local :
          allocate(block, size, expiries, table[index + 1], best.balance);
        const anchor = phase ? block.natural : block.start;
        for (let offset = 0; offset < used; offset++) {
          times.push(anchor + (best.balance ? (offset + 1) * best.balance : offset + phase));
        }
        size -= used;
      }
      const plan = replay(state, times);
      check(!size && plan.count === best.count && plan.balance === best.balance && !plan.skipped.length, '时序回放校验未通过');
      return plan;
    });
  }

  function singleCells(block, expiry) {
    const {start, natural, end, period, count: baseline} = block;
    const stop = Math.min(end, expiry);
    if (stop <= start) return [];
    const cuts = new Set([start, stop]);
    for (let at = natural; at < stop; at += period) {
      cuts.add(at);
      cuts.add(at + 1);
    }
    for (let at = end - period; at > start; at -= period) if (at < stop) cuts.add(at);
    const points = [...cuts].sort(byTime), cells = [];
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
    const {blocks, expiries} = scenario(input);
    if (!expiries.length) return [];
    const threshold = Math.ceil(minSeconds);
    const short = blocks.filter(block => block.tail < threshold);
    if (short.length > 1) return [];
    const result = [];
    for (const block of short.length ? short : blocks) {
      for (const {first, last, left, right, gain} of singleCells(block, expiries.at(-1))) {
        const start = Math.max(first, left + threshold), end = Math.min(last, right - threshold);
        if (gain > 0 && start <= end) result.push({start, end, gain, left, right});
      }
    }
    return result;
  }

  globalThis.Planner = {solve, evaluate, windows};
})();
