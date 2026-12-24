import assert from 'node:assert/strict';
import test from 'node:test';
import { cityIndex } from '../src/config.js';
import { fill } from '../src/depth.js';
import * as craft from '../src/finders/craft.js';
import * as farm from '../src/finders/farm.js';
import * as flips from '../src/finders/flips.js';
import * as labour from '../src/finders/labour.js';
import * as meld from '../src/finders/meld.js';
import * as trade from '../src/finders/trade.js';
import * as transmute from '../src/finders/transmute.js';
import { run, VIEWS } from '../src/finders/index.js';
import { bonusAt, hideoutSummary, placesFor } from '../src/places.js';
import { returnRate, saleNet } from '../src/pricing.js';
import { clean } from '../src/settings.js';
import { game, item, market, near, NOW, pricing, settings } from './helpers.mjs';

const set = (m, id, city, v) => m.set(id, city, { now: NOW, ...v });
const ledger = (row) => row.lines().reduce((s, l) => s + l.silver, 0);

test('fees: a sell order at 86 silver leaves 79 with premium', () => {
  assert.equal(saleNet(86, { tax: 0.04, setup: 0.025, lot: 1 }), 79);
  near(assert, saleNet(1000, { tax: 0.08 }), 920);
});

test('return rates match the published ones', () => {
  near(assert, returnRate(0.33) * 100, 24.812, 0.001);
  near(assert, returnRate(0.92) * 100, 47.9167, 0.001);
  near(assert, returnRate(1.12) * 100, 52.8302, 0.001);
  near(assert, returnRate(0.77) * 100, 43.5028, 0.001);
});

test('station fee: a Broadsword costs 216 silver at 500 per 100 nutrition', () => {
  const p = pricing(market(), { stationFee: 500 });
  const r = game.recipes.find((x) => x.out === 'T4_MAIN_SWORD');
  near(assert, p.stationFee(r.iv, 1, 4), 216);
  assert.equal(p.stationFee(r.iv, 1, 2), 0, 'tier 2 and below are free');
});

test('focus cost halves for every 10,000 efficiency points', () => {
  near(assert, pricing(market(), { characters: [{ id: 'a', name: '', levels: {}, points: { sword: 10_000 } }] }).focusCost(1286, undefined, 'sword'), 643, 0.5);
  assert.equal(pricing(market()).focusCost(1286, 'sword'), 1286);
});

test('the Black Market takes better quality, a city takes the exact quality', () => {
  const m = market();
  set(m, 'T4_MAIN_SWORD', 'Black Market', { q: 1, bid: 9000 });
  set(m, 'T4_MAIN_SWORD', 'Martlock', { q: 1, bid: 9000 });
  const p = pricing(m);
  assert.equal(p.sellNow(item('T4_MAIN_SWORD'), 0, 3).price, 9000);
  assert.equal(p.sellNow(item('T4_MAIN_SWORD'), cityIndex('Martlock'), 3), null);
});

test('old prices are left out', () => {
  const m = market();
  set(m, 'T4_MAIN_SWORD', 'Martlock', { ask: 5000, askAge: 200 });
  assert.equal(pricing(m, {}, { maxAgeHours: 3 }).buy(item('T4_MAIN_SWORD'), cityIndex('Martlock')), null);
  assert.equal(pricing(m, {}, { maxAgeHours: 4 }).buy(item('T4_MAIN_SWORD'), cityIndex('Martlock')).cost, 5000);
});

test('a sell order is never priced above what the item usually sells for', () => {
  const m = market();
  set(m, 'T4_BAG', 'Martlock', { ask: 90_000, avg: 4000, vol: 50 });
  set(m, 'T4_BAG', 'Thetford', { ask: 3000, avg: 4000, vol: 50 });
  set(m, 'T4_BAG', 'Lymhurst', { ask: 3000, avg: 4000, vol: 0.1 });
  const p = pricing(m);
  assert.equal(p.sellOrder(item('T4_BAG'), cityIndex('Martlock')).price, 4000);
  assert.equal(p.sellOrder(item('T4_BAG'), cityIndex('Thetford')).price, 2999);
  assert.equal(p.sellOrder(item('T4_BAG'), cityIndex('Lymhurst')), null, 'too few sales to know');
});

test('Black Market flip: profit after tax, and the ledger adds up to it', () => {
  const m = market();
  set(m, 'T4_MAIN_SWORD', 'Martlock', { ask: 5000 });
  set(m, 'T4_MAIN_SWORD', 'Black Market', { bid: 9000 });
  const [row, ...rest] = flips.find(pricing(m), { enchant: false });
  assert.equal(rest.length, 0);
  near(assert, row.profit, 9000 * 0.96 - 5000);
  near(assert, ledger(row), row.profit);
});

test('enchanting flip: 288 runes for a one-handed sword, quality kept', () => {
  const m = market();
  set(m, 'T4_MAIN_SWORD', 'Martlock', { q: 2, ask: 5000 });
  set(m, 'T4_RUNE', 'Caerleon', { ask: 10 });
  set(m, 'T4_MAIN_SWORD@1', 'Black Market', { q: 2, bid: 12_000 });
  const [row] = flips.find(pricing(m));
  near(assert, row.profit, 12_000 * 0.96 - 5000 - 2880);
  near(assert, ledger(row), row.profit);
  assert.equal(game.items[row.i].id, 'T4_MAIN_SWORD@1');
});

test('city trade: both fees on a sell order, limited by silver, weight and daily sales', () => {
  const m = market();
  set(m, 'T4_WOOD', 'Lymhurst', { ask: 100 });
  set(m, 'T4_WOOD', 'Martlock', { ask: 200, avg: 180, vol: 10_000 });
  const [row] = trade.find(pricing(m, { carry: 10_000 }));
  near(assert, row.profit, 180 * 0.935 - 100);
  assert.equal(row.units, 2000, '20% of 10,000 a day');
  near(assert, ledger(row), row.profit);
  assert.equal(trade.find(pricing(m, { budget: 5000 }))[0].units, 50);
  const w = game.items[item('T4_WOOD')].w;
  assert.equal(trade.find(pricing(m, { carry: w * 7.5 }))[0].units, 7);
});

test('crafting: returned materials, station fee and specialty city', () => {
  const m = market();
  for (const c of ['Lymhurst', 'Martlock']) {
    set(m, 'T4_METALBAR', c, { ask: 300 });
    set(m, 'T4_LEATHER', c, { ask: 300 });
  }
  set(m, 'T4_MAIN_SWORD', 'Lymhurst', { ask: 20_000, avg: 9000, vol: 50 });
  const [row] = craft.find(pricing(m), { groups: ['gear'], sellWhere: 'city' });
  assert.equal(row.from, cityIndex('Lymhurst'), 'swords are the specialty of Lymhurst');
  near(assert, row.profit, 9000 * 0.935 - 7200 * (1 - 0.33 / 1.33) - 216, 0.5);
  near(assert, ledger(row), row.profit, 0.5);
});

const place = (pick, extra) => placesFor(pricing(market(), extra), pick)[0];
const HO = (zone, power, more) => ({ hideouts: [{ id: 'a', name: '', zone, power, fee: 500, craft: true, ...more }] });
const isle = (city, more) => ({ id: city.toLowerCase().replace(' ', ''), name: '', guild: false, city, level: 6, farm: 16, labourers: 0, crew: [], yield: 150, fee: 500, craft: true, ...more });
const back = (at, group, cat, focus = 0) => {
  const b = bonusAt(at, group, cat);
  return returnRate(b.base + b.specialty + b.power + focus) * 100;
};

test('hideouts: the published rates for a quality 6 swamp at power level 9', () => {
  const at = place('hideout:a', HO('Deathwisp Bog', 9));
  near(assert, back(at, 'gear', 'firestaff'), 45.05);
  near(assert, back(at, 'gear', 'firestaff', 0.59), 58.5, 0.05);
  near(assert, back(at, 'gear', 'sword'), returnRate(0.26) * 100);
  near(assert, back(at, 'refining', 'ore'), 13.04, 0.01);
  const low = place('hideout:a', HO('Deathwisp Bog', 1));
  near(assert, back(low, 'gear', 'firestaff'), returnRate(0.26) * 100);
  assert.equal(back(low, 'gear', 'sword'), 0, 'level 1 gives nothing outside the zone');
});

test('hideouts: an Avalon road refines at 10%, its own resource at 20%', () => {
  const at = place('hideout:a', HO('Quatun-Nusas', 9));
  near(assert, back(at, 'refining', 'hide'), 16.67);
  near(assert, back(at, 'refining', 'ore'), 9.09);
  const mine = hideoutSummary(game, HO('Quatun-Nusas', 9).hideouts[0]);
  assert.equal(mine.resource, 'hide');
  assert.equal(mine.special.length, 5);
});

test('islands keep the specialty of their city but not the city bonus', () => {
  const at = place('island:lymhurst', { islands: [isle('Lymhurst')] });
  near(assert, back(at, 'refining', 'fiber'), 28.57);
  near(assert, back(at, 'refining', 'fiber', 0.59), 49.75);
  near(assert, back(at, 'gear', 'sword'), 13.04);
  assert.equal(back(at, 'gear', 'axe'), 0);
});

test('the Rests craft like a city and refine at 15%', () => {
  const at = place("Arthur's Rest");
  near(assert, back(at, 'gear', 'plate_armor'), 24.81);
  near(assert, back(at, 'gear', 'offhand'), 15.25);
  near(assert, back(at, 'refining', 'ore'), 13.04);
});

test('"best place" looks at the hideout once its zone is known, and at the rest only when ticked', () => {
  const names = (extra) => placesFor(pricing(market(), extra)).map((x) => x.name);
  assert.equal(names({}).length, 7);
  assert.equal(names(HO('No Such Zone', 9)).length, 7);
  assert.equal(names(HO('constructor', 9)).length, 7);
  assert.equal(names(HO('Deathwisp Bog', 9, { craft: false })).length, 7);
  assert.deepEqual(names({ ...HO('Deathwisp Bog', 9), islands: [isle('Martlock')], alsoCraftAt: ["Merlyn's Rest"] }).slice(7), ['Martlock island', "Merlyn's Rest", 'Deathwisp Bog']);
  assert.deepEqual(placesFor(pricing(market()), 'hideout:a'), []);
  assert.equal(placesFor(pricing(market()), 'island').length, 7, 'without an island of their own: one beside each city');
});

test('crafting in a hideout: supplied from a city, its own fee, and the materials have to be carried', () => {
  const m = market();
  set(m, 'T4_METALBAR', 'Lymhurst', { ask: 300 });
  set(m, 'T4_LEATHER', 'Lymhurst', { ask: 300 });
  set(m, 'T4_METALBAR', 'Martlock', { ask: 200 });
  set(m, 'T4_LEATHER', 'Martlock', { ask: 200 });
  set(m, 'T4_MAIN_SWORD', 'Lymhurst', { ask: 20_000, avg: 9000, vol: 5000 });
  const forest = Object.keys(game.hideouts).find((z) => game.hideouts[z].what === 'Forest, quality 6');
  const extra = { ...HO(forest, 9, { fee: 100, name: 'Home' }), budget: 1e9, carry: 1000 };
  const [row] = craft.find(pricing(m, extra), { groups: ['gear'], city: 'hideout:a' });
  assert.deepEqual([row.where, row.flag], ['Home', 'Your hideout']);
  assert.equal(row.supply, 'Martlock');
  near(assert, row.profit, 9000 * 0.935 - 4800 * (1 - 0.82 / 1.82) - 216 / 5, 0.5);
  near(assert, ledger(row), row.profit, 0.5);
  assert.match(row.note, /full-loot/);
  const w = (id) => game.items[item(id)].w;
  const recipe = game.recipes.find((x) => x.out === 'T4_MAIN_SWORD');
  const each = recipe.res.reduce((s, [id, n]) => s + w(id) * n, 0);
  const rate = 0.82 / 1.82;
  assert.equal(row.units, Math.floor(Math.min((1000 - each * rate) / (each * (1 - rate)), 1000 / w('T4_MAIN_SWORD'))));
  const where = (budget) => craft.find(pricing(m, { ...extra, budget }), { groups: ['gear'] })[0].where;
  assert.equal(where(100_000), 'Home', 'the better return wins when silver is the limit');
  assert.equal(where(1e9), 'Lymhurst', 'nothing to carry wins when weight is the limit');
  assert.equal(craft.find(pricing(m, { ...extra, carry: each * 0.99 }), { groups: ['gear'], city: 'hideout:a' }).length, 0, 'the first craft does not fit');
});

test('crafting: an artefact is never returned', () => {
  const r = game.recipes.find((x) => x.res.some(([id]) => /_ARTEFACT_/.test(id)));
  assert.deepEqual(r.res.filter(([id]) => /_ARTEFACT_/.test(id)).map((x) => x[2]), [0]);
});

test('today\'s production bonus counts only while it runs', () => {
  const m = market();
  m.festivities = [{ name: 'COMMON_SWORD', start: NOW - 1000, end: NOW + 1000 }];
  near(assert, pricing(m).dailyBonus('sword'), 0.1);
  assert.equal(pricing(m).dailyBonus('axe'), 0);
  assert.equal(pricing(m, {}, { now: NOW + 2000 }).dailyBonus('sword'), 0);
});

test('transmuting: T5.2 hide to T6.3 in two steps costs 31,157', () => {
  const m = market();
  set(m, 'T5_HIDE_LEVEL2@2', 'Martlock', { ask: 2799 });
  set(m, 'T6_HIDE_LEVEL3@3', 'Martlock', { bid: 40_000 });
  const row = transmute.find(pricing(m, { stationFee: 300 })).find((r) => game.items[r.i].id === 'T6_HIDE_LEVEL3@3');
  near(assert, row.cost, 31_157, 1);
  near(assert, ledger(row), row.profit);
});

test('melding: ten warrior artefacts at the published prices lose about 203 silver', () => {
  const m = market();
  const prices = [190, 213, 145, 135, 1288, 515, 125, 86, 42, 444];
  const pool = game.melds.find((x) => x.material === 'T4_RUNE' && x.aspect === 'Warrior').pool;
  assert.equal(pool.length, 10);
  set(m, 'T4_RUNE', 'Caerleon', { ask: 10 });
  pool.forEach(([id], k) => set(m, id, 'Caerleon', { avg: prices[k], vol: 100 }));
  const row = meld.find(pricing(m)).find((r) => r.aspect === 'Warrior');
  near(assert, row.profit, -203.4, 1.1); // the published figure rounds every single fee up
});

test('melding: an artefact without a price counts as nothing', () => {
  const m = market();
  const pool = game.melds.find((x) => x.material === 'T4_RUNE' && x.aspect === 'Warrior').pool;
  set(m, 'T4_RUNE', 'Caerleon', { ask: 1 });
  set(m, pool[0][0], 'Caerleon', { avg: 10_000, vol: 100 });
  const row = meld.find(pricing(m)).find((r) => r.aspect === 'Warrior');
  near(assert, row.net, 10_000 * 0.935 / 10, 0.01);
  assert.match(row.note, /9 of 10/);
});

test('melding: every choice at the Artifact Foundry is there', () => {
  const choices = new Set(game.melds.map((x) => `${x.material} ${x.aspect}`));
  assert.equal(choices.size, 5 * 4 * 4);
  for (const x of game.melds) {
    assert.equal(x.count, x.aspect === 'Any' ? 36 : 50);
    assert.equal(x.pool.length, { Warrior: 10, Mage: 9, Hunter: 9, Any: 28 }[x.aspect]);
    near(assert, x.pool.reduce((s, [, chance]) => s + chance, 0), 1, 1e-6);
  }
});

test('melding: fragment and class decide the cost and the odds', () => {
  const m = market();
  const pool = (aspect) => game.melds.find((x) => x.material === 'T4_RUNE' && x.aspect === aspect).pool;
  set(m, 'T4_RUNE', 'Caerleon', { ask: 10 });
  set(m, 'T4_SOUL', 'Caerleon', { ask: 100 });
  for (const [id] of pool('Any')) set(m, id, 'Caerleon', { avg: 100, vol: 100 });
  set(m, pool('Warrior')[0][0], 'Caerleon', { avg: 10_000, vol: 100 }); // the one worth having
  const rows = meld.find(pricing(m));
  const row = (name) => rows.find((r) => r.name === name);
  near(assert, row('Rune artefact, Warrior').cost, 500);
  near(assert, row('Rune artefact, any class').cost, 360);
  near(assert, row('Soul artefact, Warrior').cost, 5000);
  near(assert, row('Rune artefact, Warrior').net, (10_000 + 9 * 100) / 10 * 0.935, 0.01);
  near(assert, row('Rune artefact, any class').net, (10_000 + 27 * 100) / 28 * 0.935, 0.01);
  assert.ok(row('Rune artefact, Mage').profit < 0);
  assert.ok(row('Rune artefact, Warrior').lines().some((l) => l.text.startsWith('10% of melds give an artefact worth more')));
  for (const r of rows) near(assert, ledger(r), r.profit);
});

test('melding: the number of melds follows the artefact that carries the profit', () => {
  const m = market();
  const pool = game.melds.find((x) => x.material === 'T4_RUNE' && x.aspect === 'Warrior').pool;
  set(m, 'T4_RUNE', 'Caerleon', { ask: 10 });
  pool.forEach(([id], k) => set(m, id, 'Caerleon', k ? { avg: 100, vol: 1000 } : { avg: 10_000, vol: 20 }));
  const row = meld.find(pricing(m, { marketShare: 20 })).find((r) => r.aspect === 'Warrior');
  assert.equal(row.units, 40); // 20 % of 20 sales is 4, at one in ten melds
});

test('melding: those that lose silver are shown when asked for, and only then', () => {
  const m = market();
  const pool = game.melds.find((x) => x.material === 'T4_RUNE' && x.aspect === 'Warrior').pool;
  set(m, 'T4_RUNE', 'Caerleon', { ask: 1000 });
  for (const [id] of pool) set(m, id, 'Caerleon', { avg: 100, vol: 100 });
  assert.equal(meld.find(pricing(m), { losing: false }).length, 0);
  const row = meld.find(pricing(m), { losing: true }).find((r) => r.aspect === 'Warrior');
  assert.equal(row.units, 1);
  near(assert, row.total, 93.5 - 50_000, 0.01);
});

test('order book: a losing meld is worked out for one, not hidden', () => {
  const levels = [{ price: 10, amount: 30 }, { price: 20, amount: 100 }];
  assert.equal(fill({ needs: [{ levels, n: 50 }], net: 100, cap: 1 }).units, 0);
  const one = fill({ needs: [{ levels, n: 50 }], net: 100, cap: 1, always: true });
  assert.deepEqual([one.units, one.spent, one.profit], [1, 700, -600]);
  assert.equal(fill({ needs: [{ levels, n: 500 }], net: 100, always: true }).units, 0); // not enough for sale
});

test('farming: yields, seeds back and growth times', () => {
  const seed = game.farm.find((f) => f.id === 'T4_FARM_BURDOCK_SEED');
  const plain = farm.cycle(seed, { premium: true, focus: false });
  near(assert, plain.made, 81);
  near(assert, plain.back, 0.7333, 0.001);
  assert.equal(plain.days, 1);
  near(assert, farm.cycle(seed, { premium: true, focus: true }).back, 1.2667, 0.001);
  const foal = farm.cycle(game.farm.find((f) => f.id === 'T4_FARM_HORSE_BABY'), { premium: true, focus: true });
  assert.equal(foal.hours, 46);
  assert.equal(foal.days, 2);
  near(assert, foal.back, 1.053, 0.001);
});

test('labourers: 72 logs from a tier 4 journal at 150%, tier 8 capped', () => {
  const j = game.journals.find((x) => x.id === 'T4_JOURNAL_WOOD');
  near(assert, j.loot.reduce((s, [, n]) => s + n, 0) * labour.yieldFor(j, 150), 72, 0.1);
  assert.equal(labour.yieldFor({ tier: 8, crafting: true }, 150), 1.175);
  assert.equal(labour.yieldFor({ tier: 8, crafting: false }, 120), 1.2);
  // Beds and tables count for the tier of the journal: 112.5% with tier 6 is 150% with tier 5, and that is the most.
  assert.deepEqual([6, 5, 4].map((tier) => labour.yieldFor({ tier, crafting: true }, 112.5, 6)), [1.125, 1.5, 1.5]);
  assert.deepEqual([6, 5, 4].map((tier) => labour.yieldFor({ tier, crafting: true }, 60, 6)), [0.6, 1.1, 1.5]);
});

test('every view runs on an empty market without failing', async () => {
  for (const view of Object.keys(VIEWS)) {
    const r = await run(view, {}, { game, market: market(), settings: settings(), now: NOW });
    assert.deepEqual(r.rows, [], view);
  }
});

test('filters: tier, city, text and return', async () => {
  const m = market();
  set(m, 'T4_MAIN_SWORD', 'Martlock', { ask: 5000 });
  set(m, 'T4_MAIN_SWORD', 'Black Market', { bid: 9000 });
  set(m, 'T5_MAIN_SWORD', 'Thetford', { ask: 5000 });
  set(m, 'T5_MAIN_SWORD', 'Black Market', { bid: 6000 });
  const ids = async (q) => (await run('flips', q, { game, market: m, settings: settings(), now: NOW })).rows.map((r) => r.id);
  assert.deepEqual(await ids({}), ['T4_MAIN_SWORD', 'T5_MAIN_SWORD']);
  assert.deepEqual(await ids({ tiers: '5' }), ['T5_MAIN_SWORD']);
  assert.deepEqual(await ids({ from: 'Martlock' }), ['T4_MAIN_SWORD']);
  assert.deepEqual(await ids({ text: 'expert' }), ['T5_MAIN_SWORD']);
  assert.deepEqual(await ids({ roi: '50' }), ['T4_MAIN_SWORD']);
});
