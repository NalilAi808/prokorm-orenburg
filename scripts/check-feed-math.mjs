import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const feeding = JSON.parse(readFileSync(path.join(root, 'content/feeding.json'), 'utf8'));
const cases = JSON.parse(readFileSync(path.join(root, 'scripts/fixtures/feeding-cases.json'), 'utf8')).cases;
const context = vm.createContext({});
vm.runInContext(readFileSync(path.join(root, 'src/feed-math.js'), 'utf8'), context);
const math = context.ProKormFeed;
const before = JSON.stringify(feeding);
const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} != ${expected}`);

// Expected values were calculated separately from the source rows during research.
for (const example of cases) {
  const profile = feeding.profiles.find((p) => p.id === example.profileId);
  assert.ok(profile, example.profileId);
  const args = { heads: example.input.heads, age: example.input.ageDays, days: example.input.periodDays };
  if (example.expectedError) { assert.throws(() => math.program(profile, args), example.id); continue; }
  const expected = example.expected;
  const result = math.program(profile, args);
  close(result.totalKg, expected.totalKg, example.id);
  assert.equal(result.firstDay, expected.startDay);
  assert.equal(result.lastDay, expected.endDay);
  assert.equal(result.rows.length, expected.selectedDays);
  assert.equal(result.items.length, expected.phaseTotals.length);
  for (const phase of expected.phaseTotals) {
    const item = result.items.find((p) => p.id === phase.feedId);
    assert.ok(item, phase.feedId); close(item.totalKg, phase.kg, example.id);
    assert.equal(item.days, phase.days);
  }
  assert.equal(result.bags, null);
  assert.equal(result.leftoverKg, null);
}

const broiler = feeding.profiles.find((p) => p.id === 'broiler');
const transition = math.program(broiler, { heads: 10, age: 14, days: 2, bagKg: 25 });
assert.equal(transition.totalKg, 1.5);
assert.equal(transition.bags, 2, 'Two different feeds need two packages');
assert.equal(transition.leftoverKg, 48.5);
assert.equal(math.program(broiler, { heads: 10, age: 15, days: 1 }).totalKg, 0.77);
for (const [total, bag, expectedBags, leftover] of [
  [25, 25, 1, 0], [25.001, 25, 2, 24.999], [24.999, 25, 1, 0.001],
  [0.03, 0.01, 3, 0], [0.031, 0.01, 4, 0.009]
]) {
  const result = math.manual({ heads: 1, days: 1, rateGrams: total * 1000, bagKg: bag });
  assert.equal(result.bags, expectedBags); close(result.leftoverKg, leftover, 'Bag boundary');
}
const tiny = math.manual({ heads: 1, days: 1, rateGrams: 0.001, bagKg: 5000 });
assert.equal(tiny.totalKg, 0.000001); assert.equal(tiny.bags, 1);
const large = math.manual({ heads: 1_000_000, days: 1000, rateGrams: 1_000_000, bagKg: 0.001 });
assert.equal(large.totalKg, 1_000_000_000_000);
assert.equal(large.bags, 1_000_000_000_000_000, 'Do not undercount large exact multiples');
assert.equal(large.leftoverKg, 0);

// The same feed appearing twice still shares the same purchase total.
const repeatedFeed = { minDay: 1, maxDay: 3, feeds: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], daily: [
  { day: 1, grams: 500, feedId: 'a' }, { day: 2, grams: 500, feedId: 'b' }, { day: 3, grams: 500, feedId: 'a' }
] };
const repeated = math.program(repeatedFeed, { heads: 1, age: 1, days: 3, bagKg: 1 });
assert.equal(repeated.items.length, 2); assert.equal(repeated.bags, 2);
assert.equal(repeated.leftoverKg, 0.5);
const incomplete = { ...repeatedFeed, daily: repeatedFeed.daily.filter((row) => row.day !== 2) };
assert.throws(() => math.program(incomplete, { heads: 1, age: 1, days: 3 }), 'Never substitute missing days');
for (const bad of [0, -1, 1.5, NaN, Infinity]) {
  assert.throws(() => math.program(broiler, { heads: bad, age: 1, days: 1 }));
  assert.throws(() => math.program(broiler, { heads: 1, age: bad, days: 1 }));
  assert.throws(() => math.program(broiler, { heads: 1, age: 1, days: bad }));
}
for (const bad of [0, -1, NaN, Infinity]) {
  assert.throws(() => math.manual({ heads: 1, days: 1, rateGrams: bad }));
  assert.throws(() => math.manual({ heads: 1, days: 1, rateGrams: 100, bagKg: bad }));
}
assert.equal(JSON.stringify(feeding), before, 'Calculations do not mutate the source data');
console.log(`PASS: ${cases.length} independent Mega fixtures across ${new Set(cases.map((c) => c.profileId)).size} programs; age/phase boundaries, per-feed bags, tiny and large quantities, repeated feeds, missing data and invalid numbers.`);
