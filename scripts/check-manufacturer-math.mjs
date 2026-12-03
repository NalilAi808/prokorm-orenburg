import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(readFileSync(path.join(root, 'content/feeding.json'), 'utf8'));
const cases = JSON.parse(readFileSync(path.join(root, 'scripts/fixtures/manufacturer-feeding-cases.json'), 'utf8')).cases;
const context = vm.createContext({});
vm.runInContext(readFileSync(path.join(root, 'src/feed-math.js'), 'utf8'), context);
const math = context.ProKormFeed;
const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-8, `${message}: ${a} != ${b}`);
for (const c of cases) {
  const profile = data.profiles.find((p) => p.id === c.profileId);
  assert.ok(profile, c.profileId);
  const result = math.program(profile, c.input);
  near(result.totalKg, c.expected.minKg, c.id);
  near(result.totalKgMax, c.expected.maxKg, c.id);
  assert.equal(result.isRange, c.expected.minKg !== c.expected.maxKg);
  assert.equal(result.periodDays, c.input.days * (profile.ageUnit === 'week' ? 7 : 1));
  if (c.perFeedKg) for (const [feedId, kg] of Object.entries(c.perFeedKg)) near(result.items.find((p) => p.id === feedId).totalKg, kg, feedId);
}
for (const profile of data.profiles) {
  math.validateProfile(profile);
  const b = math.bounds(profile);
  if (b.unit !== 'none') {
    assert.throws(() => math.program(profile, { heads: 1, age: b.min - 1, days: 1 }), profile.id);
    if (b.max !== null) {
      assert.throws(() => math.program(profile, { heads: 1, age: b.max, days: 2 }), profile.id);
      const last = math.program(profile, { heads: 1, age: b.max, days: 1 });
      assert.equal(last.lastDay, b.max);
    }
  }
}
const get = (id) => data.profiles.find((p) => p.id === id);
const quail = math.program(get('ramenskiy_quail_mixed_lph'), { heads: 20, age: 4, days: 2, bagKg: 25 });
near(quail.totalKg, 3.5); near(quail.totalKgMax, 6.58);
assert.equal(quail.bags, 2, 'Separate feeds each need their own bag');
near(quail.leftoverKg, 43.42); near(quail.leftoverKgMax, 46.5);
const adults = math.program(get('ramenskiy_turkey_adult_layers'), { heads: 10, days: 30, bagKg: 25 });
assert.equal(adults.bags, 4, 'Round for 90 kg, not for midpoint');
assert.equal(adults.leftoverKg, 10); assert.equal(adults.leftoverKgMax, 19);
const goose = math.program(get('glazovskiy-geese-industrial-1-8'), { heads: 20, age: 3, days: 2, bagKg: 25 });
assert.equal(goose.rows.length, 2); assert.equal(goose.periodDays, 14);
assert.equal(goose.items.length, 2, 'Week 4 changes goose feed');
assert.equal(goose.items[0].days, 7); assert.equal(goose.items[1].days, 7);
const invalidBands = { ...get('ramenskiy_turkey_young'), bands: [
  { minAge: 1, maxAge: 8, gramsMin: 49, gramsMax: 52, feedId: get('ramenskiy_turkey_young').feeds[0].id },
  { minAge: 8, maxAge: 17, gramsMin: 208, gramsMax: 214, feedId: get('ramenskiy_turkey_young').feeds[1].id }
] };
assert.throws(() => math.validateProfile(invalidBands), 'Reject overlapping source intervals');
assert.throws(() => math.program(invalidBands, { heads: 1, age: 8, days: 1 }), 'Do not silently choose among conflicting norms');
assert.equal(data.profiles.filter((p) => p.manufacturerId === 'ramenskiy').length, 5);
assert.ok(data.profiles.filter((p) => p.manufacturerId === 'ramenskiy').every((p) => !p.id.includes('_js_')));
assert.ok(data.profiles.filter((p) => p.manufacturerId === 'glazovskiy').every((p) => !p.id.includes('household-finish')));
console.log(`PASS: ${cases.length} independent manufacturer examples; ${data.profiles.length} program boundaries, weekly factors, ranges, per-feed upper-bound bags and conflicting-interval rejection.`);
