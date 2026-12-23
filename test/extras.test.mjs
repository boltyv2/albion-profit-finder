// Better quality, journals filled by crafting, and what is lost on the road.
import assert from 'node:assert/strict';
import test from 'node:test';
import { cityIndex } from '../src/config.js';
import { beyond, Books, check, fill } from '../src/depth.js';
import * as craft from '../src/finders/craft.js';
import * as flips from '../src/finders/flips.js';
import * as trade from '../src/finders/trade.js';
import { clean } from '../src/settings.js';
import { qualityShares } from '../public/calc.js';
import { game, market, near, NOW, pricing } from './helpers.mjs';

const set = (m, id, city, v) => m.set(id, city, { now: NOW, ...v });
const ledger = (row) => row.lines(row.actual).reduce((s, l) => s + l.silver, 0);
const recipe = (id) => game.recipes.find((r) => r.out === id);
const L = (price, amount) => ({ price, amount });

test('quality: the published chances for a Broadsword at 750 and 800 points', () => {
  const at = (points) => qualityShares(points, game.constants.quality).map((x) => Number((x * 100).toFixed(4)));
  assert.deepEqual(at(0), [68.9, 25, 5, 1, 0.1]);
  assert.deepEqual(at(750), [4.289, 54.3076, 32.4314, 8.1252, 0.8468]);
  assert.deepEqual(at(800), [3.4992, 53.254, 33.7714, 8.579, 0.8964]);
  for (const p of [0, 33, 1234]) near(assert, qualityShares(p, game.constants.quality).reduce((s, x) => s + x, 0), 1, 1e-9);
});

test('quality points come from the specs: 75 + 75 + 600, and focus adds 50', () => {
  const p = pricing(market(), { characters: [{ id: 'a', name: '', levels: { CRAFT_SWORDS: 100, CRAFT_SWORDS_SWORD: 100 }, points: {} }] });
  assert.deepEqual(p.qualityOf(recipe('T4_MAIN_SWORD'), false), qualityShares(750, game.constants.quality));
  assert.deepEqual(p.qualityOf(recipe('T4_MAIN_SWORD'), true), qualityShares(800, game.constants.quality));
  assert.deepEqual(pricing(market()).qualityOf(recipe('T4_MAIN_SWORD'), false), qualityShares(0, game.constants.quality));
});

test('crafting fame: the published figures, artefacts and enchantments included', () => {
  const fame = Object.fromEntries(['T4_2H_CROSSBOW', 'T4_MAIN_MACE', 'T4_MAIN_ROCKMACE_KEEPER', 'T5_CAPE', 'T5_BAG', 'T8_MAIN_SWORD', 'T8_2H_CLAYMORE@4', 'T6_PLANKS'].map((id) => [id, recipe(id).fame]));
  assert.deepEqual(fame, { T4_2H_CROSSBOW: 720, T4_MAIN_MACE: 540, T4_MAIN_ROCKMACE_KEEPER: 594, T5_CAPE: 720, T5_BAG: 1440, T8_MAIN_SWORD: 33_480, 'T8_2H_CLAYMORE@4': 714_240, T6_PLANKS: 270 });
  assert.equal(game.recipes.find((r) => r.group === 'transmute').fame, 0);
  const j = (id) => game.journals[recipe(id).journal]?.id;
  assert.deepEqual([j('T4_2H_CROSSBOW'), j('T5_BAG'), j('T6_PLANKS')], ['T4_JOURNAL_WARRIOR', 'T5_JOURNAL_TOOLMAKER', undefined]);
  assert.equal(game.journals[recipe('T4_2H_CROSSBOW').journal].fame / 720, 5, 'five crossbows fill one');
});

function forge(extra = {}) {
  const m = market();
  for (const id of ['T4_METALBAR', 'T4_LEATHER']) set(m, id, 'Lymhurst', { ask: 300 });
  set(m, 'T4_MAIN_SWORD', 'Lymhurst', { ask: 20_000, avg: 9000, vol: 500 });
  return [m, (o, s) => craft.find(pricing(m, { ...extra, ...s }), { groups: ['gear'], sellWhere: 'city', ...o })[0]];
}

test('better quality is sold for more, and never for less than Normal', () => {
  const [m, find] = forge();
  const plain = find();
  set(m, 'T4_MAIN_SWORD', 'Lymhurst', { q: 2, avg: 12_000, vol: 5000 });
  set(m, 'T4_MAIN_SWORD', 'Lymhurst', { q: 3, avg: 5000, vol: 5000 }); // Dumped cheaply: an Outstanding one is sold as a Good one.
  const row = find();
  near(assert, row.profit - plain.profit, 0.311 * 3000 * 0.935, 0.01);
  near(assert, ledger(row), row.profit, 0.01);
  near(assert, find({ quality: false }).profit, plain.profit);
  assert.ok(row.lines().some((l) => l.text.startsWith('31.1% come out as Good or better')));
  set(m, 'T4_MAIN_SWORD', 'Lymhurst', { q: 4, avg: 40_000, vol: 5000 });
  near(assert, find().profit - plain.profit, (0.3 * 3000 + 0.011 * 31_000) * 0.935, 0.01);
});

test('better ones only sell as many as the market takes', () => {
  const [m, find] = forge({ budget: 1e9, carry: 1e6 });
  const plain = find();
  assert.equal(plain.units, 100);
  set(m, 'T4_MAIN_SWORD', 'Lymhurst', { q: 2, avg: 12_000, vol: 50 }); // Ten a day, and a hundred crafts give 31.
  const row = find();
  near(assert, row.total - plain.total, 10 * 3000 * 0.935, 0.5);
  near(assert, ledger(row), row.profit, 0.01);
});

test('journals: five crafts fill one, bought empty and sold full, and only while they sell', () => {
  const [m, find] = forge();
  const plain = find({ journals: false });
  set(m, 'T4_JOURNAL_WARRIOR_EMPTY', 'Lymhurst', { ask: 1000 });
  set(m, 'T4_JOURNAL_WARRIOR_FULL', 'Lymhurst', { avg: 5000, vol: 5000 });
  const row = find();
  const share = 540 / 3600;
  near(assert, row.profit - plain.profit, share * (5000 * 0.935 - 1000), 0.01);
  near(assert, ledger(row), row.profit, 0.01);
  assert.deepEqual([row.journals.name, row.journals.each], ["Adept Blacksmith's Journal (Empty)", share]);
  set(m, 'T4_JOURNAL_WARRIOR_FULL', 'Lymhurst', { avg: 900, vol: 5000 });
  near(assert, find().profit, plain.profit, 0.01, 'one that costs more than it brings is left at home');
});

test('order book: extra income goes as far as its levels, checked against trying every amount', () => {
  assert.equal(beyond([L(50, 2), L(40, 9), L(10, 5)], 5, 20), 2 * 30 + 3 * 20);
  let seed = 11;
  const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  for (let round = 0; round < 200; round++) {
    let p = 40;
    const needs = [{ levels: Array.from({ length: 1 + rnd(5) }, () => L(p += rnd(20), 1 + rnd(9))), n: 1 }];
    const extras = [{ levels: [L(150 + rnd(50), 1 + rnd(4)), L(130, 1 + rnd(9))], n: 0.31, over: 100, keep: 0.9 }, { levels: [L(60, 1 + rnd(3))], n: 0.2, over: 0, keep: 1 }];
    const opt = { needs, net: 90, extras, cap: 1 + rnd(40) };
    let best = 0;
    for (let k = 1; k <= opt.cap; k++) {
      const have = needs[0].levels.reduce((s, l) => s + l.amount, 0);
      if (k > have) break;
      let left = k;
      const cost = needs[0].levels.reduce((s, l) => { const t = Math.min(left, l.amount); left -= t; return s + t * l.price; }, 0);
      best = Math.max(best, k * 90 + extras.reduce((s, x) => s + beyond(x.levels, k * x.n, x.over) * x.keep, 0) - cost);
    }
    near(assert, fill(opt).profit, best, 1e-6);
  }
});

test('order book: a better one goes to the buy orders for it, as long as there are any', async () => {
  const m = market();
  for (const id of ['T4_METALBAR', 'T4_LEATHER']) set(m, id, 'Caerleon', { ask: 300 });
  set(m, 'T4_MAIN_SWORD', 'Black Market', { bid: 9000 });
  set(m, 'T4_MAIN_SWORD', 'Black Market', { q: 2, bid: 12_000 });
  const [row] = craft.find(pricing(m), { groups: ['gear'], sell: 'now', sellWhere: 'bm', city: 'Caerleon' });
  const level = (city, quality, side, levels) => ({ city, quality, [side]: levels.map(([price, amount]) => ({ price, amount, updated_at: new Date(NOW).toISOString().slice(0, 19) })) });
  const ids = { T4_METALBAR: [level('Caerleon', 1, 'sell', [[300, 99_999]])], T4_LEATHER: [level('Caerleon', 1, 'sell', [[300, 99_999]])],
    T4_MAIN_SWORD: [level('Black Market', 1, 'buy', [[9000, 20]]), level('Black Market', 2, 'buy', [[12_000, 2]])] };
  const books = new Books(async (s, path) => Object.keys(ids).filter((id) => path.includes(id)).flatMap((id) => ids[id].map((r) => ({ item_id: id, ...r }))));
  await books.load('europe', Object.keys(ids));
  const done = check(pricing(m), books, row);
  assert.equal(done.units, 20);
  near(assert, done.earned, (20 * 9000 + 2 * 3000) * 0.96, 0.01);
  near(assert, ledger(done), done.profit, 0.01);
});

test('risk: goods on the way to the Black Market are lost now and then, and not inside Caerleon', () => {
  const m = market();
  set(m, 'T4_MAIN_SWORD', 'Martlock', { ask: 5000 });
  set(m, 'T4_MAIN_SWORD', 'Caerleon', { ask: 5500 });
  set(m, 'T4_MAIN_SWORD', 'Black Market', { bid: 9000 });
  const best = (risk) => flips.find(pricing(m, { risk }), { enchant: false })[0];
  assert.equal(best(0).from, cityIndex('Martlock'));
  const low = best(2);
  near(assert, low.profit, 9000 * 0.96 * 0.98 - 5000);
  near(assert, ledger(low), low.profit);
  assert.equal(best(20).from, cityIndex('Caerleon'), 'at one in five, buying on the spot is better');
  near(assert, best(20).profit, 9000 * 0.96 - 5500);
});

test('risk: between the other cities nothing is lost, and to a hideout and back it counts twice', () => {
  const m = market();
  set(m, 'T4_WOOD', 'Lymhurst', { ask: 100 });
  set(m, 'T4_WOOD', 'Martlock', { avg: 180, vol: 10_000 });
  near(assert, trade.find(pricing(m, { risk: 50 }))[0].profit, 180 * 0.935 - 100);
  const p = pricing(m, { risk: 10 });
  assert.deepEqual([p.safe(1, 2), p.safe(3, 0), p.safe(0, 3), p.safe(2, 3), p.safe(2, null), p.safe(null, 0)], [1, 1, 1, 0.9, 0.9, 0.9]);
  const [f] = forge();
  const extra = { risk: 10, hideouts: [{ id: 'a', name: '', zone: 'Deathwisp Bog', power: 9, fee: 500, craft: true }] };
  const [row] = craft.find(pricing(f, extra), { groups: ['gear'], city: 'hideout:a' });
  near(assert, row.net, 9000 * 0.935 * 0.81);
  near(assert, ledger(row), row.profit, 0.01);
  assert.equal(clean({ risk: 400 }).risk, 100);
});

test('enchanting: runes from Caerleon only for what is sold there', () => {
  const m = market();
  set(m, 'T4_MAIN_SWORD', 'Martlock', { ask: 5000 });
  set(m, 'T4_RUNE', 'Caerleon', { ask: 10 });
  set(m, 'T4_MAIN_SWORD@1', 'Martlock', { avg: 30_000, vol: 100 });
  const find = () => flips.find(pricing(m), { only: true, sell: 'any', sellWhere: 'any' });
  assert.equal(find().length, 0, 'the runes are a trip away');
  set(m, 'T4_MAIN_SWORD@1', 'Black Market', { bid: 12_000 });
  assert.deepEqual(find().map((r) => [r.to, r.profit]), [[0, 12_000 * 0.96 - 5000 - 2880]]);
  set(m, 'T4_RUNE', 'Martlock', { ask: 20 });
  assert.equal(find()[0].to, cityIndex('Martlock'));
  near(assert, find()[0].profit, 30_000 * 0.935 - 5000 - 5760);
});
