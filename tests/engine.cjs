'use strict';

const assert = require('node:assert/strict');
require('../web/engine.js');
const {solve, evaluate, windows} = globalThis.Planner;
const HOUR = 3600, DAY = 86400;
const time = stamp => Date.parse(stamp + '+08:00') / 1000;
const sample = {
  start: time('2026-12-17T00:00'), natural: time('2026-12-22T07:00:27'), end: time('2027-01-01T13:20'),
  period: 7 * DAY, expiries: [time('2026-12-25T19:53:16'), time('2026-12-28T12:00')]
};
const single = {...sample, expiries: sample.expiries.slice(0, 1)};
const cases = solve(sample);
assert.deepEqual(cases.map(plan => [plan.count, plan.times, plan.gaps]), [
  [2, [], [281973]],
  [3, [time('2026-12-23T22:10:13')], [140986, 140987]],
  [4, [time('2026-12-23T09:06:58'), time('2026-12-24T11:13:29')], [93991, 93991, 93991]]
]);
assert.deepEqual(cases[2].segments.map(item => item.kind), ['base', 'auto', 'card', 'card', 'auto']);
assert.equal(cases[2].segments.at(-1).start, time('2026-12-31T11:13:29'));
assert.deepEqual(windows(single, 36 * HOUR).map(item => [item.start, item.end]),
  [[time('2026-12-23T19:00:27'), time('2026-12-24T01:20')]]);
assert.deepEqual(evaluate(single, [single.natural, single.natural + 1]).skipped, [single.natural]);
assert.equal(evaluate(single, [time('2026-12-25T13:19:59')]).gain, 1);
assert.equal(evaluate(single, [time('2026-12-25T13:20')]).gain, 0);
assert.throws(() => evaluate(single, single.expiries), RangeError);
assert.throws(() => evaluate(single, [single.start, single.start]), RangeError);
assert.throws(() => evaluate(single, [single.end]), RangeError);
assert.throws(() => evaluate(single, [single.start + 0.1]), RangeError);
assert.throws(() => solve({...single, period: 0}), RangeError);
assert.throws(() => solve({...single, period: 1}), RangeError);
assert.throws(() => solve({...single, expiries: [null]}), RangeError);
assert.throws(() => solve({...single, expiries: Array(129).fill(single.end)}), RangeError);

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

let checked = 0;
for (let end = 1; end <= 7; end++) {
  for (let size = 0; size <= 3; size++) {
    for (const expiries of inventories(size, 0, end + 1)) {
      for (let period = 1; period <= 5; period++) {
        for (let natural = 0; natural <= end + 1; natural++) {
          const state = {start: 0, end, natural, period, expiries};
          const actual = solve(state).map(plan => plan && {count: plan.count, balance: plan.balance, times: plan.times});
          assert.deepEqual(actual, brute(state), JSON.stringify(state));
          checked++;
        }
      }
    }
  }
}
console.log(`exact timing, all card counts: ${checked} exhaustive scenarios`);

let seed = 20261217;
function random(limit) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % limit;
}

function expand(intervals) {
  return intervals.flatMap(({start, end}) => Array.from({length: end - start + 1}, (_, index) => start + index));
}

for (let index = 0; index < 2000; index++) {
  const start = random(20) - 10, end = start + random(15) + 1;
  const state = {start, end, period: random(12) + 1, natural: start + random(20),
    expiries: [start + random(20)]};
  const threshold = random(6);
  const accepted = [];
  for (let at = start; at < Math.min(end, state.expiries[0]); at++) {
    const plan = evaluate(state, [at]);
    if (plan.gain > 0 && plan.balance >= threshold) accepted.push(at);
  }
  assert.deepEqual(expand(windows(state, threshold)), accepted);
}
console.log('single-card timing windows: 2000 seeded scenarios');
for(const remaining of [0,0.01,20,80,100,null,undefined]) {
 const input={...sample,remaining,short:{remaining,reset:sample.start+1}};
 assert.deepEqual(solve(input),cases);
 assert.deepEqual(windows(input),windows(sample));
 assert.deepEqual(evaluate(input,cases[2].times),cases[2]);
}
console.log('PASS unchanged recommendations, windows and replay at all tested balances including absent');
