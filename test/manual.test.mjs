import assert from 'node:assert/strict';
import test from 'node:test';
import { amounts, calculate, focusEach, returnRate } from '../public/calc.js';
import { returnRate as serverRate } from '../src/pricing.js';
import { makeable, manual } from '../src/manual.js';
import { game, item, market, near, NOW, settings } from './helpers.mjs';

const data = (id, m = market(), extra) => manual({ game, market: m, settings: settings(extra) }, id);
const steel = (extra = {}) => {
  const d = data('T4_METALBAR');
  const at = d.places.find((x) => x.pick === 'Thetford');
  return calculate({ recipe: d.recipes[0], runs: 10, bonus: at.base + at.specialty + at.power, stationFee: 300, taxed: true, tax: 0.04, setup: 0.025,
    buys: [{ price: 136 }, { price: 144 }], sell: { price: 256, order: true }, ...extra });
};

test('ten steel bars in Thetford come out as on albionfreemarket.com, to the silver', () => {
  const r = steel();
  near(assert, r.rate, 0.3671, 0.0001);
  assert.deepEqual(r.inputs.map((x) => [x.need, x.left, x.total]), [[14, 1, 1904], [7, 0, 1008]]);
  assert.deepEqual([r.inputs[0].back.setup, r.inputs[0].back.tax, r.inputs[0].back.net], [4, 6, 126]);
  assert.deepEqual([r.output.gross, r.output.setup, r.output.tax, r.output.net], [2560, 64, 103, 2393]);
  assert.deepEqual([r.craftFee, r.expenses, r.income, r.profit], [54, 3143, 2696, -447]);
  near(assert, r.roi * 100, -14.22);
  assert.deepEqual([Math.round(r.weightIn), Math.round(r.weightOut)], [10, 5]);
});

test('each choice changes only its own part', () => {
  const r = steel();
  assert.equal(steel({ leftovers: false }).profit, r.profit - 126);
  assert.equal(steel({ taxed: false }).profit, r.profit + 64 + 103 + 10);
  assert.equal(steel({ other: 1000 }).profit, r.profit - 1000);
  assert.equal(steel({ sell: { price: 256, order: false } }).profit, r.profit + 64, 'selling to a buy order has no setup fee');
  const orders = steel({ buys: [{ price: 136, order: true }, { price: 144, order: true }] });
  assert.deepEqual(orders.inputs.map((x) => x.setup), [48, 26], 'a buy order costs 2.5%, rounded up');
  assert.equal(steel({ taxed: false, buys: [{ price: 136, order: true }, { price: 144 }] }).inputs[0].setup, 48, 'also without market taxes on the sale');
});

test('what to buy is just enough: every run has its full amount in hand', () => {
  for (const [each, runs, rate] of [[2, 10, 0.3671], [1, 10, 0.3671], [16, 1, 0.248], [24, 7, 0.479], [5, 300, 0.153], [3, 40, 0]]) {
    const { need, left } = amounts(each, runs, rate);
    const lasts = (n) => { let have = n; for (let k = 0; k < runs; k++) { if (have < each - 1e-6) return -1; have -= each * (1 - rate); } return have; };
    assert.ok(lasts(need) >= -1e-6, `${need} lasts ${runs} runs`);
    assert.equal(lasts(need - 1), -1, `${need - 1} does not`);
    assert.equal(left, Math.floor(lasts(need) + 1e-6));
  }
});

test('materials that never come back, and recipes that give more of the product instead', () => {
  const recipe = { n: 1, product: false, nutrition: 0, silver: 0, weight: 1, materials: [{ n: 1, back: false, weight: 1 }, { n: 10, back: true, weight: 1 }] };
  const base = { recipe, runs: 10, bonus: 1, stationFee: 0, taxed: false, tax: 0, setup: 0, buys: [{ price: 1 }, { price: 1 }], sell: { price: 1 } };
  assert.deepEqual(calculate(base).inputs.map((x) => x.need), [10, 55]);
  const meat = calculate({ ...base, recipe: { ...recipe, n: 18, product: true } });
  assert.deepEqual([meat.inputs[1].need, meat.output.count], [100, 270]);
  assert.equal(calculate({ ...base, recipe: { ...recipe, silver: 12.5 } }).silverFee, 125);
});

test('the page counts bonuses and focus the way the searches do', () => {
  for (const b of [0, 0.18, 0.58, 1.17]) assert.equal(returnRate(b), serverRate(b));
  near(assert, focusEach(54, 10_000, game.constants.focusBase), 27, 0.05);
  assert.equal(focusEach(54, 0, game.constants.focusBase), 54);
});

test('every place is offered, with the bonuses for this item', () => {
  const d = data('T4_METALBAR', market(), { cities: ['Martlock'], alsoCraftAt: [], islands: [{ id: 'a', name: 'Home', guild: false, city: 'Thetford', level: 6, farm: 0, labourers: 0, crew: [], yield: 150, fee: 70, craft: false }],
    hideouts: [{ id: 'h', name: '', zone: 'Deathwisp Bog', power: 9, fee: 20, craft: false }, { id: 'x', name: '', zone: '', power: 9, fee: 20, craft: true }] });
  const by = (pick) => d.places.find((x) => x.pick === pick);
  const kinds = d.places.reduce((o, x) => ({ ...o, [x.kind]: (o[x.kind] || 0) + 1 }), {});
  assert.deepEqual(kinds, { Cities: 7, 'Your islands': 1, 'Your hideouts': 1, Rests: 3, 'Any island beside': 7 }, 'also cities that are switched off');
  assert.deepEqual([by('Thetford').base, by('Thetford').specialty, by('Thetford').market], [0.18, 0.4, 'Thetford']);
  assert.deepEqual([by('island:a').name, by('island:a').base, by('island:a').specialty, by('island:a').fee], ['Home', 0, 0.4, 70]);
  assert.deepEqual([by('hideout:h').name, by('hideout:h').market, by('hideout:h').fee], ['Deathwisp Bog', null, 20]);
  assert.equal(by('beside:Thetford').specialty, 0.4);
});

test('prices: every city and quality, with the orders the player would place', () => {
  const m = market();
  m.set('T4_MAIN_SWORD', 'Martlock', { ask: 5000, askAge: 9000, bid: 3000, avg: 4800, vol: 10, now: Date.now() });
  m.set('T4_MAIN_SWORD', 'Lymhurst', { q: 3, ask: 7000, now: Date.now() });
  const { items, graded, recipes } = data('T4_MAIN_SWORD', m);
  const { cells } = items.T4_MAIN_SWORD;
  assert.equal(graded, true);
  assert.equal(cells.length, 8 * 5, 'with the Black Market');
  const cell = (city, q) => cells.find((c) => c.city === city && c.q === q);
  assert.deepEqual([cell('Martlock', 1).list, cell('Martlock', 1).place, cell('Martlock', 1).askAge], [4800, 3360, 9000], 'old prices are shown too, with their age');
  assert.deepEqual([cell('Lymhurst', 3).list, cell('Lymhurst', 3).place], [6999, 0], 'without sales: one under the listing');
  m.set('T4_MAIN_SWORD', 'Black Market', { bid: 9000, now: Date.now() });
  m.set('T4_MAIN_SWORD', 'Black Market', { q: 4, bid: 8000, now: Date.now() });
  const bm = data('T4_MAIN_SWORD', m).items.T4_MAIN_SWORD.cells.filter((c) => c.city === 'Black Market').map((c) => c.bid);
  assert.deepEqual(bm, [9000, 9000, 9000, 9000, 9000], 'the Black Market takes better quality than it asks for');
  assert.equal(items.T4_METALBAR.cells.length, 7, 'the Black Market takes no bars');
  assert.deepEqual(recipes[0].materials.map((x) => [x.id, x.n, x.back]), [['T4_METALBAR', 16, true], ['T4_LEATHER', 8, true]]);
});

test('other tiers and enchantments of the same item, and what has no recipe', () => {
  assert.deepEqual(data('T4_METALBAR').tiers.map(([t]) => t), [2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(data('T5_METALBAR_LEVEL2@2').enchants.map(([, id]) => id).slice(0, 3), ['T5_METALBAR', 'T5_METALBAR_LEVEL1@1', 'T5_METALBAR_LEVEL2@2']);
  assert.deepEqual(data('T6_MAIN_SWORD@1').tiers.map(([, id]) => id), ['T4_MAIN_SWORD@1', 'T5_MAIN_SWORD@1', 'T6_MAIN_SWORD@1', 'T7_MAIN_SWORD@1', 'T8_MAIN_SWORD@1']);
  for (const id of ['T4_ORE', 'NOPE', '__proto__', 'T4_RUNE']) assert.equal(data(id), null, id);
  const all = makeable(game);
  assert.ok(all.has('T4_METALBAR') && !all.has('T4_ORE'));
  const empty = market(); // One for all of them: making it is the slow part.
  for (const id of all) if (item(id) !== undefined) assert.ok(data(id, empty).recipes[0].materials.length, id);
});

test('today\'s bonus comes from the game\'s events', () => {
  const [name, day] = Object.entries(game.daily).find(([, x]) => x.cat === 'ore') || [];
  assert.ok(name, 'there is an event for metal bars');
  const m = market();
  assert.equal(data('T4_METALBAR', m).daily, 0);
  m.festivities = [{ name, start: Date.now() - 1000, end: Date.now() + 60_000 }];
  assert.equal(data('T4_METALBAR', m).daily, day.value);
  assert.equal(data('T4_PLANKS', m).daily, 0);
  assert.ok(NOW > 0);
});
