import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { cityIndex } from '../src/config.js';
import { Books, check } from '../src/depth.js';
import { run, VIEWS } from '../src/finders/index.js';
import * as craft from '../src/finders/craft.js';
import * as farm from '../src/finders/farm.js';
import * as flips from '../src/finders/flips.js';
import * as labour from '../src/finders/labour.js';
import * as meld from '../src/finders/meld.js';
import * as trade from '../src/finders/trade.js';
import * as transmute from '../src/finders/transmute.js';
import { cleanPrice, OwnPrices, withOwn } from '../src/own.js';
import { game, item, market, near, NOW, pricing, settings } from './helpers.mjs';

const set = (m, id, city, v) => m.set(id, city, { now: NOW, ...v });
const ledger = (row) => row.lines().reduce((s, l) => s + l.silver, 0);
const own = (m, ...prices) => withOwn(m, prices.map(([side, id, city, price, q = 1]) => cleanPrice({ side, id, city, price, q })));

/** Prices that give every way to earn something to sell. */
function busy() {
  const m = market();
  const sell = (id, price) => set(m, id, 'Caerleon', { ask: price, bid: price * 0.8, avg: price, vol: 500 });
  set(m, 'T4_MAIN_SWORD', 'Caerleon', { ask: 1000, bid: 900, avg: 1000, vol: 500 });
  set(m, 'T4_MAIN_SWORD', 'Black Market', { bid: 9000, avg: 9000, vol: 500 });
  set(m, 'T4_MAIN_SWORD', 'Martlock', { ask: 9000, bid: 8000, avg: 8500, vol: 500 });
  set(m, 'T4_MAIN_SWORD@1', 'Caerleon', { avg: 20_000, vol: 500 });
  for (const id of ['T4_METALBAR', 'T4_LEATHER', 'T4_RUNE', 'T4_SOUL']) sell(id, 10);
  sell('T4_HIDE', 10); sell('T5_HIDE', 5000);
  for (const [id] of game.melds.find((x) => x.material === 'T4_RUNE' && x.aspect === 'Warrior').pool) sell(id, 9000);
  sell('T4_FARM_BURDOCK_SEED', 3000); sell('T4_BURDOCK', 500);
  const j = game.journals.find((x) => x.loot.length && x.tier === 4);
  sell(`${j.id}_FULL`, 10); sell(`${j.id}_EMPTY`, 50);
  for (const [id] of j.loot) sell(id, 3000);
  return m;
}
const FINDERS = { flips: [flips, {}], enchant: [flips, { only: true, sell: 'any', sellWhere: 'any' }], trade: [trade, {}], craft: [craft, { groups: ['gear'] }],
  transmute: [transmute, {}], meld: [meld, { losing: false }], farm: [farm, {}], labour: [labour, {}] };

test('taxes: every way to earn counts them, shows them, and can leave them out', () => {
  const m = busy();
  for (const [name, [finder, options]] of Object.entries(FINDERS)) {
    const taxed = finder.find(pricing(m), options);
    const free = finder.find(pricing(m, {}, { taxed: false }), options);
    assert.ok(taxed.length, `${name} finds something`);
    for (const row of taxed) {
      near(assert, ledger(row), row.profit, 0.01);
      assert.ok(row.lines().some((l) => /^Sales tax 4%$/.test(l.text) && l.silver < 0), `${name} shows the sales tax`);
    }
    for (const row of free) {
      near(assert, ledger(row), row.profit, 0.01);
      assert.ok(row.lines().some((l) => l.text === 'Market taxes are not counted'), `${name} says that taxes are left out`);
      assert.ok(!row.lines().some((l) => /^(Sales tax|Setup fee \d)/.test(l.text)));
    }
    const best = (rows) => Math.max(...rows.map((r) => r.profit));
    assert.ok(best(free) > best(taxed), `${name} earns more without taxes`);
  }
});

test('taxes: the exact difference on a plain trade, with and without premium', () => {
  const m = market();
  set(m, 'T4_BAG', 'Martlock', { ask: 1000, vol: 100 });
  set(m, 'T4_BAG', 'Lymhurst', { avg: 2000, vol: 100 });
  const profit = (s, o) => trade.find(pricing(m, s, o))[0].profit;
  near(assert, profit({ premium: true }), 2000 * 0.935 - 1000);
  near(assert, profit({ premium: false }), 2000 * 0.895 - 1000);
  near(assert, profit({}, { taxed: false }), 1000);
});

test('taxes: a buy order keeps its setup fee, because that is paid on buying', () => {
  const m = market();
  set(m, 'T4_BAG', 'Martlock', { bid: 999, avg: 1000, vol: 100 });
  set(m, 'T4_BAG', 'Lymhurst', { avg: 2000, vol: 100 });
  const row = trade.find(pricing(m, {}, { taxed: false }), { buy: 'order' })[0];
  near(assert, row.cost, 1000 * 1.025);
  near(assert, row.net, 2000);
});

test('taxes: the page can ask for them to be left out', async () => {
  const context = { game, market: busy(), settings: settings(), books: null, now: NOW };
  for (const view of ['flips', 'craft', 'meld', 'labour']) {
    const [a, b] = await Promise.all([run(view, {}, context), run(view, { tax: '0' }, context)]);
    assert.ok(b.rows[0].profit > a.rows[0].profit, view);
  }
  assert.ok(Object.keys(VIEWS).length >= 10);
});

test('own prices: each kind replaces the right number', () => {
  const m = market();
  const id = 'T4_BAG';
  set(m, id, 'Martlock', { ask: 1000, askAge: 6000, bid: 700, bidAge: 6000, avg: 1100, vol: 100 });
  const i = item(id);
  const c = cityIndex('Martlock');
  const p = (...x) => pricing(own(m, ...x));
  const at = m.slot(i, c, 1);
  assert.equal(p().buy(i, c), null, 'the market price is too old');
  assert.equal(p(['ask', id, 'Martlock', 800]).buy(i, c).cost, 800, 'an own price never is');
  assert.equal(p(['ask', id, 'Martlock', 800]).age(p(['ask', id, 'Martlock', 800]).buy(i, c).at), 0);
  assert.equal(p(['bid', id, 'Martlock', 950]).sellNow(i, c).price, 950);
  assert.equal(p(['avg', id, 'Martlock', 5000]).sellOrder(i, c).price, 5000);
  assert.equal(p(['ask', id, 'Martlock', 900]).sellOrder(i, c).price, 899, 'one under the lowest listing');
  assert.equal(p(['ask', id, 'Martlock', 900], ['list', id, 'Martlock', 1500]).sellOrder(i, c).price, 1500, 'my own sell order wins');
  near(assert, p(['place', id, 'Martlock', 600]).buy(i, c, 'order').cost, 615);
  assert.equal(p(['place', id, 'Martlock', 600]).buy(i, c, 'now'), null);
  assert.equal(m.ask[at], 1000, 'the market itself is untouched');
  assert.equal(withOwn(m, []), m);
});

test('own prices: the merchant, a quality, and an item nobody has sold', () => {
  const seed = Object.keys(game.npc).find((x) => item(x) !== undefined);
  const m = market();
  assert.equal(pricing(own(m, ['npc', seed, '', 77])).buy(item(seed), 3).price, 77);
  const p = pricing(own(m, ['ask', 'T4_MAIN_SWORD', 'Martlock', 4000, 3], ['avg', 'T4_BAG', 'Lymhurst', 2000]));
  assert.equal(p.buy(item('T4_MAIN_SWORD'), cityIndex('Martlock'), 'now', 3).cost, 4000);
  assert.equal(p.buy(item('T4_MAIN_SWORD'), cityIndex('Martlock'), 'now', 1), null);
  assert.equal(p.sellOrder(item('T4_BAG'), cityIndex('Lymhurst')).price, 2000);
});

test('own prices: lines say which price they stand for and whether it is the player\'s', async () => {
  const m = busy();
  const context = (market) => ({ game, market, settings: settings(), books: null, now: NOW });
  const before = (await run('trade', {}, context(m))).rows.find((r) => r.id === 'T4_MAIN_SWORD');
  const [buy, sell] = before.lines.filter((l) => l.ref).map((l) => l.ref);
  assert.deepEqual([buy.side, buy.city, buy.price, buy.own], ['ask', 'Caerleon', 1000, []]);
  assert.deepEqual([sell.side, sell.city, sell.price, sell.own], ['list', 'Martlock', 8500, []]);
  // What the page sends back after typing 1,200 and 8,000 has to land on exactly those two numbers.
  const mine = own(m, [buy.side, buy.id, buy.city, 1200, buy.q], [sell.side, sell.id, sell.city, 8000, sell.q]);
  const after = (await run('trade', { key: before.key }, context(mine))).rows;
  assert.equal(after.length, 1, 'only the row that was asked for');
  near(assert, after[0].profit, 8000 * 0.935 - 1200, 0.01);
  assert.deepEqual(after[0].lines.filter((l) => l.ref).map((l) => l.ref.own), [['ask'], ['list']]);
});

test('own prices: every price in every calculation can be changed', async () => {
  const m = busy();
  const context = (market) => ({ game, market, settings: settings(), books: null, now: NOW });
  for (const view of Object.keys(VIEWS)) {
    const row = (await run(view, {}, context(m))).rows[0];
    if (!row) continue;
    const refs = row.lines.filter((l) => l.ref);
    assert.ok((view === 'gather' || refs.some((l) => l.silver < 0)) && refs.some((l) => l.silver > 0), `${view} has a price to buy and one to sell`);
    for (const { ref, silver } of refs) {
      const price = silver < 0 ? 7 : 123_456; // A dearer purchase could rightly lose to the merchant.
      const p = pricing(own(m, [ref.side, ref.id, ref.city, price, ref.q]));
      const c = cityIndex(ref.city);
      const got = { ask: () => p.buy(item(ref.id), c, 'now', ref.q), npc: () => p.buy(item(ref.id), 1), place: () => p.buy(item(ref.id), c, 'order', ref.q),
        bid: () => p.sellNow(item(ref.id), c, ref.q), list: () => p.sellOrder(item(ref.id), c, ref.q) }[ref.side]();
      assert.equal(got.price, price, `${view}: ${ref.side} ${ref.id}`);
    }
  }
});

test('own prices and the order book: the typed price counts, not old listings', () => {
  const m = market();
  set(m, 'T4_MAIN_SWORD', 'Martlock', { ask: 5000 });
  set(m, 'T4_MAIN_SWORD', 'Black Market', { bid: 9000, vol: 50 });
  const p = pricing(own(m, ['ask', 'T4_MAIN_SWORD', 'Martlock', 6000]));
  const [row] = flips.find(p, { enchant: false });
  const books = new Books();
  const updated_at = new Date(NOW).toISOString().slice(0, 19);
  books.byId.set('T4_MAIN_SWORD', { at: 0, rows: [
    { item_id: 'T4_MAIN_SWORD', city: 'Martlock', quality: 1, buy: [], sell: [{ price: 5000, amount: 1, updated_at }] },
    { item_id: 'T4_MAIN_SWORD', city: 'Black Market', quality: 1, sell: [], buy: [{ price: 9000, amount: 4, updated_at }] },
  ] });
  const r = check(p, books, row);
  assert.deepEqual([r.checked, r.units, r.cost], [true, 4, 6000]);
  near(assert, r.lines(r.actual).reduce((s, l) => s + l.silver, 0), r.profit);
  // A dearer-than-the-book price does not make the buyers' side any smaller, even when few are sold in a day.
  assert.equal(check(p, books, { ...row, units: 1 }).units, 4);
  // With both typed in there is no book to go by, so the daily sales set the number: 20% of 50.
  const both = pricing(own(m, ['ask', 'T4_MAIN_SWORD', 'Martlock', 6000], ['bid', 'T4_MAIN_SWORD', 'Black Market', 9500]), { budget: 1e9 });
  const [free] = flips.find(both, { enchant: false });
  assert.equal(check(both, books, free).units, 10);
});

test('own prices and relisting: an own sell order is used as it is', () => {
  const m = market();
  set(m, 'T4_BAG', 'Martlock', { ask: 1000, avg: 2000, vol: 100 });
  const at = (...x) => trade.find(pricing(own(m, ...x)), { route: 'same' })[0];
  near(assert, at().net, 2000 * 0.935);
  near(assert, at(['list', 'T4_BAG', 'Martlock', 1500]).net, 1500 * 0.935);
  assert.equal(at(['list', 'T4_BAG', 'Martlock', 1500]).plan.sale.relist, false);
});

test('own prices: only sane ones are kept, per server, and they survive a restart', async () => {
  const ok = { side: 'ask', id: 'T4_BAG', q: 1, city: 'Martlock', price: 1234.4 };
  assert.equal(cleanPrice(ok).price, 1234);
  for (const bad of [null, 'x', { ...ok, side: '__proto__' }, { ...ok, id: '../x' }, { ...ok, q: 6 }, { ...ok, city: 'Nowhere' }, { ...ok, price: 0 }, { ...ok, price: -5 }, { ...ok, price: 'abc' }, { ...ok, price: 1e12 }, { ...ok, price: undefined }]) {
    assert.equal(cleanPrice(bad), null, JSON.stringify(bad));
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'albion-own-'));
  const file = path.join(dir, 'my-prices.json');
  try {
    const a = new OwnPrices(file);
    await a.load();
    assert.equal(await a.set('europe', [ok, { ...ok, city: 'Nowhere' }, { ...ok, price: 2000 }]), 2);
    await a.set('asia', [{ ...ok, price: 5 }]);
    const b = new OwnPrices(file);
    await b.load();
    assert.deepEqual(b.list('europe').map((x) => x.price), [2000]);
    assert.deepEqual(b.list('asia').map((x) => x.price), [5]);
    assert.deepEqual(b.list('americas'), []);
    await b.set('europe', [{ ...ok, price: null }]);
    assert.deepEqual(b.list('europe'), []);
    await fs.writeFile(file, '{"europe":[{"side":"ask"},7],"nope":[1]}');
    const c = new OwnPrices(file);
    await c.load();
    assert.deepEqual(c.list('europe'), []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
