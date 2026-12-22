import assert from 'node:assert/strict';
import test from 'node:test';
import { chunkIds, waitTime } from '../src/api.js';
import { CITIES } from '../src/config.js';
import { Books, check, checkPlaces, fill, walk } from '../src/depth.js';
import * as flips from '../src/finders/flips.js';
import { run } from '../src/finders/index.js';
import * as meld from '../src/finders/meld.js';
import { readFestivities } from '../src/market.js';
import { clean, DEFAULTS } from '../src/settings.js';
import { game, market, near, NOW, pricing, settings } from './helpers.mjs';

const L = (price, amount) => ({ price, amount });

test('walking a book: cheapest first, and nothing when it runs out', () => {
  assert.equal(walk([L(100, 2), L(150, 5)], 4), 500);
  assert.equal(walk([L(100, 2)], 1.5), 150);
  assert.ok(Number.isNaN(walk([L(100, 2)], 3)));
});

test('buys cheap listings first and stops when the profit is gone', () => {
  const r = fill({ needs: [{ levels: [L(100, 2), L(150, 5), L(300, 9)], n: 1 }], bids: [L(250, 3), L(200, 10)], keep: 0.96 });
  assert.equal(r.units, 7);
  near(assert, r.spent, 2 * 100 + 5 * 150);
  near(assert, r.earned, (3 * 250 + 4 * 200) * 0.96);
});

test('respects the budget and the unit limit', () => {
  const base = { needs: [{ levels: [L(100, 50)], n: 1 }], bids: [L(200, 50)] };
  assert.equal(fill({ ...base, budget: 1050 }).units, 10);
  assert.equal(fill({ ...base, cap: 7 }).units, 7);
  assert.equal(fill({ ...base, bids: [L(90, 50)] }).units, 0);
});

test('every material has to be there: dearer runes end the plan before the swords run out', () => {
  const swords = { levels: [L(5000, 50)], n: 1 };
  const r = fill({ needs: [swords, { levels: [L(10, 600), L(40, 9999)], n: 288 }], net: 10_000 });
  assert.equal(r.units, 2, 'two at 10 a rune; the third would cost 288 at up to 40');
  assert.equal(fill({ needs: [swords, { levels: [L(10, 600)], n: 288 }], net: 10_000 }).units, 2);
  near(assert, r.spent, 2 * 5000 + 576 * 10);
});

test('materials that come back still have to be there for the first craft', () => {
  const need = (amount) => ({ needs: [{ levels: [L(100, amount)], n: 8.5, first: 7.5 }], net: 5000 });
  assert.equal(fill(need(15)).units, 0, 'one craft takes 16');
  assert.equal(fill(need(16)).units, 1);
  assert.equal(fill(need(25)).units, 2);
});

test('agrees with trying every amount one by one', () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  for (let round = 0; round < 200; round++) {
    const side = (dir, from) => { let p = from; return Array.from({ length: 1 + rnd(5) }, () => L(p += dir * rnd(20), 1 + rnd(9))); };
    const needs = [{ levels: side(1, 50), n: 1 }, { levels: side(1, 10), n: 1 + rnd(3) }];
    const bids = side(-1, 220);
    const opt = { needs, bids, made: 1, keep: 0.96, fixed: rnd(10), budget: 200 + rnd(3000), cap: 1 + rnd(30) };
    let best = 0;
    for (let k = 1; k <= opt.cap; k++) {
      const cost = k * opt.fixed + needs.reduce((s, x) => s + walk(x.levels, k * x.n), 0);
      const gain = walk(bids, k) * 0.96 - cost;
      if (cost <= opt.budget && gain > best) best = gain;
    }
    near(assert, fill(opt).profit, best, 1e-6);
  }
});

test('listing instead: a fixed income, and relisting stays under the next listing', () => {
  const levels = [L(100, 5), L(160, 5), L(400, 5)];
  near(assert, fill({ needs: [{ levels, n: 1 }], net: 200 }).profit, 5 * 100 + 5 * 40);
  near(assert, fill({ needs: [{ levels: levels.slice(0, 2), n: 1 }], relist: 200, cap: 5 }).profit, 5 * 59);
});

test('checking a flip drops listings that are older than the last scan', () => {
  const m = market();
  m.set('T4_MAIN_SWORD', 'Martlock', { ask: 5000, now: NOW });
  m.set('T4_MAIN_SWORD', 'Black Market', { bid: 9000, now: NOW });
  const p = pricing(m);
  const [row] = flips.find(p, { enchant: false });
  const at = (min) => new Date(NOW - min * 60_000).toISOString().slice(0, 19);
  const books = new Books();
  const book = (sellAge) => [
    { item_id: 'T4_MAIN_SWORD', city: 'Martlock', quality: 1, buy: [], sell: [{ price: 4000, amount: 9, updated_at: at(sellAge) }, { price: 5000, amount: 2, updated_at: at(0) }] },
    { item_id: 'T4_MAIN_SWORD', city: 'Black Market', quality: 1, sell: [], buy: [{ price: 9000, amount: 8, updated_at: at(0) }] },
  ];
  books.byId.set('T4_MAIN_SWORD', { at: 0, rows: book(600) });
  const old = check(p, books, row);
  assert.equal(old.units, 2);
  near(assert, old.total, 2 * (9000 * 0.96 - 5000));
  near(assert, old.lines(old.actual).reduce((s, l) => s + l.silver, 0), old.profit);
  books.byId.set('T4_MAIN_SWORD', { at: 0, rows: book(3) });
  const fresh = check(p, books, row);
  assert.equal(fresh.units, 8);
  near(assert, fresh.lines(fresh.actual).reduce((s, l) => s + l.silver, 0), fresh.profit);
  books.byId.set('T4_MAIN_SWORD', { at: 0, rows: [] });
  assert.equal(check(p, books, row).checked, false);
});

test('melding goes to the next city when the cheapest has too few fragments', () => {
  const m = market();
  const { pool } = game.melds.find((x) => x.material === 'T4_RELIC' && x.aspect === 'Mage');
  m.set('T4_RELIC', 'Bridgewatch', { ask: 100, now: NOW });
  m.set('T4_RELIC', 'Caerleon', { ask: 110, now: NOW });
  for (const [id] of pool) m.set(id, 'Caerleon', { avg: 10_000, vol: 100, now: NOW });
  const p = pricing(m);
  const row = meld.find(p).find((r) => r.name === 'Relic artefact, Mage');
  const updated_at = new Date(NOW).toISOString().slice(0, 19);
  const side = (city, price, amount) => ({ item_id: 'T4_RELIC', city, quality: 1, buy: [], sell: [{ price, amount, updated_at }] });
  const books = new Books();
  const result = (...rows) => { books.byId.set('T4_RELIC', { at: 0, rows }); return checkPlaces(p, books, row); };
  assert.equal(CITIES[result(side('Bridgewatch', 100, 5000), side('Caerleon', 110, 5000)).from], 'Bridgewatch');
  const next = result(side('Bridgewatch', 100, 49), side('Caerleon', 110, 200));
  assert.deepEqual([CITIES[next.from], next.units, next.cost], ['Caerleon', 4, 5500]);
  const none = result(side('Bridgewatch', 100, 49), side('Caerleon', 110, 49));
  assert.deepEqual([none.units, none.total], [0, 0]);
  assert.match(none.note, /can't buy enough/);
});

test('a meld that moved to another city shows the age of the prices there', async () => {
  const m = market();
  const { pool } = game.melds.find((x) => x.material === 'T4_RELIC' && x.aspect === 'Mage');
  m.set('T4_RELIC', 'Bridgewatch', { ask: 100, askAge: 5, now: NOW });
  m.set('T4_RELIC', 'Caerleon', { ask: 110, askAge: 90, now: NOW });
  for (const [id] of pool) m.set(id, 'Caerleon', { avg: 10_000, vol: 100, now: NOW });
  const books = new Books();
  books.load = async () => {};
  const side = (city, price, amount, age) => ({ item_id: 'T4_RELIC', city, quality: 1, buy: [], sell: [{ price, amount, updated_at: new Date(NOW - age * 60_000).toISOString().slice(0, 19) }] });
  books.byId.set('T4_RELIC', { at: 0, rows: [side('Bridgewatch', 100, 10, 5), side('Caerleon', 110, 500, 90)] });
  const { rows } = await run('meld', { shop: 'Mage' }, { game, market: m, settings: settings(), books, now: NOW });
  assert.deepEqual([rows[0].from, rows[0].age], ['Caerleon', 90]);
});

test('the request limiter stays under both of the API limits', () => {
  const now = 1_000_000_000;
  assert.equal(waitTime([], now), 0);
  assert.equal(waitTime(Array(84).fill(now - 1000), now), 0);
  assert.equal(waitTime(Array(85).fill(now - 1000), now), 59_000);
  assert.equal(waitTime(Array(280).fill(now - 100_000), now), 200_000);
});

test('ids are split into addresses short enough for the API', () => {
  const ids = Array.from({ length: 900 }, (_, k) => `T4_SOME_LONG_ITEM_NAME_${k}`);
  const chunks = chunkIds(ids);
  assert.deepEqual(chunks.flat(), ids);
  assert.ok(chunks.every((c) => c.join(',').length <= 3600));
});

test('festivity times are read from .NET ticks', () => {
  const [f] = readFestivities({ Events: [{ Kind: 2, UniqueName: 'COMMON_CAPE', StartTime: 621355968000000000 + 86_400_000 * 10_000, EndTime: 621355968000000000 }, { Kind: 1 }] });
  assert.equal(f.start, 86_400_000);
  assert.equal(f.end, 0);
});

test('settings: bad values are ignored or limited', () => {
  assert.deepEqual(clean({ server: '__proto__', premium: 'yes', budget: 'x', cities: ['Nowhere'] }), DEFAULTS);
  const s = clean({ server: 'asia', marketShare: 900, cities: ['Martlock', 'Black Market'], specs: { sword: '1200', 'x y': 3, axe: -4 } });
  assert.equal(s.server, 'asia');
  assert.equal(s.marketShare, 100);
  assert.deepEqual(s.cities, ['Martlock']);
  assert.deepEqual(s.specs, { sword: 1200 });
});
