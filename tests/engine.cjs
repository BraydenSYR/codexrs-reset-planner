'use strict';

const assert = require('node:assert/strict');
require('../web/engine.js');
const {solve, evaluate, windows} = globalThis.Planner;
const HOUR = 3600, DAY = 86400;
const time = stamp => Date.parse(stamp + '+08:00') / 1000;
const sample = {
  start: time('2030-06-01T00:00'), natural: time('2030-06-06T00:00'), end: time('2030-06-17T00:00'),
  period: 7 * DAY, expiries: [time('2030-06-10T12:00'), time('2030-06-13T00:00')]
};
const single = {...sample, expiries: sample.expiries.slice(0, 1)};
const cases = solve(sample);
assert.deepEqual(cases.map(plan => [plan.count, plan.times, plan.gaps]), [
  [2, [], [4 * DAY]],
  [3, [time('2030-06-08T00:00')], [2 * DAY, 2 * DAY]],
  [4, [time('2030-06-07T08:00'), time('2030-06-08T16:00')], [32 * HOUR, 32 * HOUR, 32 * HOUR]]
]);
assert.deepEqual(cases[2].segments.map(item => item.kind), ['base', 'auto', 'card', 'card', 'auto']);
assert.equal(cases[2].segments.at(-1).start, time('2030-06-15T16:00'));
assert.deepEqual(windows(single, 36 * HOUR).map(item => [item.start, item.end]),
  [[time('2030-06-07T12:00'), time('2030-06-08T12:00')]]);
assert.deepEqual(evaluate(single, [single.natural, single.natural + 1]).skipped, [single.natural]);
assert.equal(evaluate(single, [time('2030-06-09T23:59:59')]).gain, 1);
assert.equal(evaluate(single, [time('2030-06-10T00:00')]).gain, 0);
assert.throws(() => evaluate(single, single.expiries), RangeError);
assert.throws(() => evaluate(single, [single.start, single.start]), RangeError);
assert.throws(() => evaluate(single, [single.end]), RangeError);
assert.throws(() => evaluate(single, [single.start + 0.1]), RangeError);
assert.throws(() => solve({...single, period: 0}), RangeError);
assert.throws(() => solve({...single, period: 1}), RangeError);
assert.throws(() => solve({...single, expiries: [null]}), RangeError);
assert.throws(() => solve({...single, expiries: Array(129).fill(single.end)}), RangeError);
assert.deepEqual(solve({...sample, resets: []}), cases);
assert.deepEqual(evaluate({...sample, resets: []}, cases[2].times), cases[2]);
assert.deepEqual(windows({...sample, resets: []}), windows(sample));
for (const resets of [null, {}, '1', [null], [NaN], [single.start + 0.1], Array(1), [single.start],
  [single.end], [single.start - 1], [single.end + 1], [single.natural, single.natural],
  Array.from({length: 33}, (_, index) => single.start + 1 + index)]) {
  const invalid = {...single, resets};
  assert.throws(() => solve(invalid), RangeError);
  assert.throws(() => evaluate(invalid, []), RangeError);
  assert.throws(() => windows(invalid), RangeError);
}

const forced = {start: 0, natural: 4, end: 19, period: 5, resets: Object.freeze([13, 4]), expiries: [19, 9]};
const baseline = solve(forced)[0];
assert.deepEqual(baseline.gaps, [4, 4, 1]);
assert.equal(baseline.count, 4);
assert.deepEqual(baseline.segments.map(item => [item.start, item.kind]),
  [[0, 'base'], [4, 'extra'], [9, 'auto'], [13, 'extra'], [18, 'auto']]);
assert.deepEqual(evaluate({...forced, expiries: []}, [4, 13]), {...baseline, skipped: [4, 13]});
assert.deepEqual(evaluate(forced, [4, 8, 13, 14]), {
  times: [8, 14], expiries: [9, 19], count: 4, gain: 0, balance: 1, tail: 5,
  gaps: [4, 4, 5, 1, 5], skipped: [4, 13], segments: [
    {start: 0, end: 4, kind: 'base'}, {start: 4, end: 8, kind: 'extra'},
    {start: 8, end: 13, kind: 'card'}, {start: 13, end: 14, kind: 'extra'}, {start: 14, end: 19, kind: 'card'}
  ]
});
const tied = {start: 0, natural: 1, end: 16, period: 20, expiries: [16], resets: [2, 5]};
assert.deepEqual(solve(tied)[1].times, [3]);
assert.deepEqual(windows(tied, 2), []);
const split = {start: 0, natural: 0, end: 18, period: 10, expiries: [5, 17], resets: [8]};
assert.deepEqual(solve(split).map(plan => [plan.times, plan.balance, plan.gain]),
  [[[], 8, 0], [[13], 5, 1], [[4, 12], 4, 2]]);
assert.deepEqual(windows(split, 2).map(item => [item.start, item.end]), [[2, 6], [10, 16]]);

function brute(state) {
  const best = Array(state.expiries.length + 1).fill(null);
  function visit(now, next, last, count, times, gaps, cards) {
    if (now === state.end) {
      const balance = Math.min(...gaps, now - last), old = best[times.length];
      const first = old && times.findIndex((at, index) => at !== old.times[index]);
      if (!old || count > old.count || (count === old.count &&
          (balance > old.balance || (balance === old.balance && first >= 0 && times[first] < old.times[first])))) {
        best[times.length] = {count, balance, times};
      }
      return;
    }
    if (state.resets?.includes(now)) {
      return visit(now + 1, now + state.period, now, count + 1, times, [...gaps, now - last], cards);
    }
    if (now === next) return visit(now + 1, now + state.period, now, count + 1, times, gaps, cards);
    visit(now + 1, next, last, count, times, gaps, cards);
    for (const [index, deadline] of cards.entries()) {
      if (deadline <= now || deadline === cards[index - 1]) continue;
      const unused = cards.slice();
      unused.splice(index, 1);
      visit(now + 1, now + state.period, now, count + 1, [...times, now], [...gaps, now - last], unused);
    }
  }
  visit(state.start, state.natural, state.start, 0, [], [], state.expiries);
  return best;
}

function* inventories(size, last, stop) {
  if (!size) yield [];
  else for (let expiry = last; expiry <= stop; expiry++) {
    for (const rest of inventories(size - 1, expiry, stop)) yield [expiry, ...rest];
  }
}

let checked = 0, checkedExtra = 0;
for (let end = 1; end <= 7; end++) {
  const subsets = Array.from({length: end <= 6 ? 2 ** (end - 1) : 1}, (_, mask) =>
    Array.from({length: end - 1}, (_, index) => index + 1).filter(at => mask & (1 << (at - 1))));
  for (let size = 0; size <= 3; size++) {
    for (const expiries of inventories(size, 0, end + 1)) {
      for (let period = 1; period <= 5; period++) {
        for (let natural = 0; natural <= end + 1; natural++) {
          for (const resets of subsets) {
            const state = {start: 0, end, natural, period, expiries};
            if (resets.length) state.resets = resets;
            const plans = solve(state);
            const actual = plans.map(plan => plan && {count: plan.count, balance: plan.balance, times: plan.times});
            const expected = brute(state);
            assert.deepEqual(actual, expected, JSON.stringify(state));
            for (const plan of plans) if (plan) assert.equal(plan.gain, plan.count - expected[0].count);
            if (resets.length) checkedExtra++;
            else checked++;
          }
        }
      }
    }
  }
}
console.log(`exact timing, all card counts: ${checked} exhaustive scenarios + ${checkedExtra} with extra resets`);

let seed = 31415926;
function random(limit) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % limit;
}

function checkWindows(state, threshold) {
  const accepted = [];
  for (let at = state.start; at < Math.min(state.end, Math.max(...state.expiries)); at++) {
    const plan = evaluate(state, [at]);
    if (plan.gain > 0 && plan.balance >= threshold) accepted.push([at, plan.gain]);
  }
  const expanded = windows(state, threshold).flatMap(({start, end, gain}) =>
    Array.from({length: end - start + 1}, (_, index) => [start + index, gain]));
  assert.deepEqual(expanded, accepted, JSON.stringify({state, threshold}));
}

for (let index = 0; index < 2000; index++) {
  const start = random(20) - 10, end = start + random(15) + 1;
  const state = {start, end, period: random(12) + 1, natural: start + random(20),
    expiries: [start + random(20)]};
  checkWindows(state, random(6));
}
for (let index = 0; index < 2000; index++) {
  const start = random(20) - 10, end = start + random(19) + 2;
  const resets = Array.from(new Set(Array.from({length: random(5) + 1}, () => start + 1 + random(end - start - 1))));
  const expiries = Array.from({length: random(5)}, () => start + random(24));
  checkWindows({start, end, period: random(12) + 1, natural: start + random(24), resets, expiries}, random(12) / 2);
}
console.log('single-card timing windows: 2000 seeded scenarios + 2000 with extra resets');

const large = {start: 0, natural: 40, period: 1000, end: 33000, expiries: Array(128).fill(33000),
  resets: Array.from({length: 32}, (_, index) => (index + 1) * 1000)};
const plans = solve(large);
assert.equal(plans.length, 129);
for (const [size, plan] of plans.entries()) {
  assert.equal(plan.times.length, size);
  assert.equal(plan.gaps.length, size + 33);
  assert.deepEqual(plan, evaluate(large, plan.times));
}
console.log('128 cards, 32 extra resets: all plans replayed');
for(const remaining of [0,0.01,20,80,100,null,undefined]) {
 const input={...sample,remaining,short:{remaining,reset:sample.start+1}};
 assert.deepEqual(solve(input),cases);
 assert.deepEqual(windows(input),windows(sample));
 assert.deepEqual(evaluate(input,cases[2].times),cases[2]);
}
console.log('PASS unchanged recommendations, windows and replay at all tested balances including absent');
