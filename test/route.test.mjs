// Fresh and old prices, the way from place to place, and Today's plan as one route.
import assert from 'node:assert/strict';
import test from 'node:test';
import { lasting, oneIn } from '../public/dom.js';
import { cityIndex } from '../src/config.js';
import { Books } from '../src/depth.js';
import * as craft from '../src/finders/craft.js';
import * as day from '../src/finders/day.js';
import * as flips from '../src/finders/flips.js';
import { freshFirst, judge, oldPrices, run } from '../src/finders/index.js';
import * as trade from '../src/finders/trade.js';
import * as trip from '../src/finders/trip.js';
import { trendOf } from '../src/market.js';
import { canLose, loadsOf, minutesOf, pathOf } from '../src/road.js';
import { clean } from '../src/settings.js';
import { game, item, market, near, NOW, pricing, settings } from './helpers.mjs';

const set = (m, id, city, v) => m.set(id, city, { now: NOW, ...v });
const c = cityIndex;
const HOUR = 60;
const context = (m, extra, more) => ({ game, market: m, settings: settings(extra), books: null, now: NOW, ...more });
const id = (r) => game.items[r.i].id;

/* ---------- Fresh before old ---------- */

test('the Black Market: one age limit for its buyers on every page, whatever the page says about other prices', () => {
  const m = market();
  set(m, 'T4_MAIN_SWORD', 'Martlock', { ask: 5000 });
  set(m, 'T4_MAIN_SWORD', 'Black Market', { bid: 9000, bidAge: 4 * HOUR });
  for (const maxAgeHours of [3, 12, 24]) assert.equal(pricing(m, {}, { maxAgeHours }).sellNow(item('T4_MAIN_SWORD'), 0), null, `${maxAgeHours} hours`);
  assert.equal(pricing(m, { bmHours: 6 }, { maxAgeHours: 24 }).sellNow(item('T4_MAIN_SWORD'), 0).price, 9000);
  assert.equal(pricing(m, { bmHours: 6 }, { maxAgeHours: 3 }).sellNow(item('T4_MAIN_SWORD'), 0), null, 'never older than the page allows');
  set(m, 'T4_MAIN_SWORD', 'Lymhurst', { bid: 8000, bidAge: 4 * HOUR });
  assert.equal(pricing(m, {}, { maxAgeHours: 24 }).sellNow(item('T4_MAIN_SWORD'), c('Lymhurst')).price, 8000, 'a city is something else');
});

test('fresh results come first, and old ones keep a place in the list', () => {
  const rows = [['a', 900, false], ['b', 800, true], ['c', 700, false], ['d', 600, true]].map(([k, total, fresh]) => ({ k, total, fresh }));
  const names = (n, list = rows) => freshFirst(list, n).map((r) => r.k).join('');
  assert.equal(names(4), 'bdac');
  assert.equal(names(2), 'ba', 'a glance has room for one that beats everything fresh');
  assert.equal(names(2, rows.slice(1)), 'bd');
  assert.equal(names(3, rows.filter((r) => !r.fresh)), 'ac');
  const many = Array.from({ length: 60 }, (_, k) => ({ k: `${k} `, total: 100 - k, fresh: k >= 30 }));
  const some = freshFirst(many, 30);
  assert.deepEqual([some.length, some.filter((r) => r.fresh).length, some[0].fresh], [30, 20, true]);
});

test('for the same item, a fresh price goes before an old one that promises a little more', () => {
  const m = market();
  set(m, 'T4_BAG', 'Lymhurst', { ask: 1000 });
  set(m, 'T4_BAG', 'Martlock', { bid: 3000 });
  set(m, 'T4_BAG', 'Thetford', { bid: 3500, bidAge: 5 * HOUR });
  const best = () => trade.find(pricing(m, {}, { maxAgeHours: 12 }), { sell: 'now' }).find((r) => id(r) === 'T4_BAG');
  assert.equal(best().to, c('Martlock'));
  set(m, 'T4_BAG', 'Thetford', { bid: 9000, bidAge: 5 * HOUR });
  assert.equal(best().to, c('Thetford'), 'when it is more than twice as good it is worth a look');
});

test('an old price only counts when it matters: a cheap ingredient does not make a deal old', async () => {
  const m = market();
  const r = game.recipes.find((x) => x.out === 'T4_MAIN_SWORD');
  const [[big], [small]] = r.res;
  set(m, big, 'Lymhurst', { ask: 300 });
  set(m, small, 'Lymhurst', { ask: 5, askAge: 10 * HOUR });
  set(m, 'T4_MAIN_SWORD', 'Lymhurst', { ask: 20_000, avg: 9000, vol: 500 });
  const find = async () => (await run('craft', { city: 'Lymhurst', quality: '0', journals: '0' }, context(m))).rows[0];
  assert.equal((await find()).fresh, true);
  set(m, small, 'Lymhurst', { ask: 300, askAge: 10 * HOUR });
  const row = await find();
  assert.deepEqual([row.fresh, row.age, row.old.map((x) => [x.id, x.age])], [false, 600, [[small, 600]]]);
  const p = pricing(m, {}, { maxAgeHours: 24 });
  const [raw] = craft.find(p, { groups: ['gear'], city: 'Lymhurst' });
  assert.equal(oldPrices(p, judge(p, raw)).length, 1);
});

test('hidden items are in no list and no plan', async () => {
  const m = market();
  set(m, 'T4_BAG', 'Lymhurst', { ask: 1000 });
  set(m, 'T4_BAG', 'Martlock', { bid: 3000 });
  const all = async (hidden) => {
    const x = context(m, { hidden });
    return [(await run('trade', { sell: 'now' }, x)).rows.length, (await trip.find(x, trip.readTrip({}))).trips.length, (await day.find(x, day.readDay({}))).steps.length];
  };
  assert.deepEqual(await all([]), [1, 1, 1]);
  assert.deepEqual(await all(['T4_BAG']), [0, 0, 0]);
  assert.deepEqual(clean({ hidden: ['T4_BAG', 'T4_BAG', 'no such', 7, 'T8_2H_BOW@3'] }).hidden, ['T4_BAG', 'T8_2H_BOW@3']);
});

/* ---------- Falling prices ---------- */

test('falling prices: the last two days against the ones before, and not from a handful of sales', () => {
  const days = (list) => list.map(([avg_price, item_count], k) => ({ avg_price, item_count, timestamp: `2026-12-1${k}T00:00:00` }));
  near(assert, trendOf(days([[1000, 10], [1000, 10], [1000, 10], [800, 10], [700, 10]])), -0.25, 1e-9);
  near(assert, trendOf(days([[1000, 10], [1000, 10], [1100, 10], [1300, 10]])), 0.2, 1e-9);
  assert.equal(trendOf(days([[1000, 10], [1000, 10], [500, 2], [500, 2]])), 0, 'too few sold');
  assert.equal(trendOf(days([[1000, 10], [500, 10], [500, 10]])), 0, 'too few days');
  near(assert, trendOf(days([[1000, 10], [90_000, 1], [1000, 10], [900, 10], [900, 10]])), -0.1, 1e-9);
  assert.equal(trendOf([]), 0);
});

test('falling prices: a warning for what is sold there, from a tenth down', async () => {
  const m = market();
  set(m, 'T4_BAG', 'Lymhurst', { ask: 1000 });
  set(m, 'T4_BAG', 'Martlock', { avg: 3000, vol: 100, trend: -0.18 });
  const find = async () => (await run('trade', {}, context(m))).rows[0].falling;
  assert.equal(await find(), -0.18);
  set(m, 'T4_BAG', 'Martlock', { avg: 3000, vol: 100, trend: -0.05 });
  assert.equal(await find(), undefined);
});

/* ---------- The way there ---------- */

test('the way of a result: where it takes you, what is carried, and how long that is', () => {
  const [L, M, C] = ['Lymhurst', 'Martlock', 'Caerleon'].map(c);
  const swamp = { from: -1, where: 'Swamp', to: 0, supply: 'Lymhurst', hauls: [{ from: L, to: 'Swamp', kg: 3 }, { from: L, to: 'Swamp', kg: 1 }, { from: 'Swamp', to: 0, kg: 2 }] };
  assert.deepEqual([pathOf(swamp), loadsOf(swamp)], [[L, 'Swamp', C], [4, 2]]);
  assert.deepEqual(pathOf({ from: C, to: 0, hauls: [{ from: C, to: 0, kg: 1 }] }), [C], 'the Black Market stands in Caerleon');
  assert.deepEqual(pathOf({ from: L, to: L, hauls: [{ from: L, to: L, kg: 1 }] }), [L]);
  const s = settings({ timeDeal: 5, timeRide: 10, timeRisky: 15 });
  assert.deepEqual([swamp, { from: L, to: M, hauls: [{ from: L, to: M, kg: 1 }] }, { from: L, to: L }].map((r) => minutesOf(s, r)), [35, 15, 5]);
  assert.equal(minutesOf(s, { from: L, to: -1 }), undefined);
});

test('lost trips: the profit is gone at exactly the part that is said', () => {
  const m = market();
  set(m, 'T4_MAIN_SWORD', 'Martlock', { ask: 5000 });
  set(m, 'T4_MAIN_SWORD', 'Black Market', { bid: 9000 });
  const best = (risk) => flips.find(pricing(m, { risk }), { enchant: false })[0];
  const x = canLose(best(0));
  near(assert, x, 1 - 5000 / (9000 * 0.96), 1e-9);
  near(assert, best(x * 100 - 0.001).profit, 0, 1);
  near(assert, canLose(best(10)), x, 1e-9, 'whatever the player loses now');
  assert.equal(canLose({ from: c('Lymhurst'), to: c('Martlock'), cost: 1, net: 2, profit: 1, hauls: [] }), undefined);
  // To a hideout and back out: both rides can go wrong.
  const twice = { from: -1, where: 'Swamp', to: 0, cost: 64, net: 100, profit: 36, hauls: [{ from: 5, to: 'Swamp', kg: 1 }, { from: 'Swamp', to: 0, kg: 1 }] };
  near(assert, canLose(twice), 0.2, 1e-9);
  assert.deepEqual([0.209, 0.2, 0.49, 0.5, 0.7, 0.95, 0.001].map(oneIn), ['1 in 5', '1 in 5', '1 in 3', '1 in 2', '2 in 3', '9 in 10', 'none']);
  assert.deepEqual([5, 60, 100, 121].map(lasting), ['5 minutes', '1 hour', '1 hour 40 minutes', '2 hours 1 minute']);
});

test('per hour: a short deal can beat a bigger one that takes longer', async () => {
  const m = market();
  set(m, 'T4_BAG', 'Caerleon', { ask: 1000 });
  set(m, 'T4_BAG', 'Black Market', { bid: 2000 });
  set(m, 'T4_CAPE', 'Martlock', { ask: 1000 });
  set(m, 'T4_CAPE', 'Black Market', { bid: 2400 });
  const order = async (sort) => (await run('flips', { sort }, context(m, { budget: 1000, timeDeal: 5, timeRisky: 15 }))).rows.map((r) => [r.id, r.minutes]);
  assert.deepEqual(await order('total'), [['T4_CAPE', 20], ['T4_BAG', 5]]);
  assert.deepEqual(await order('perHour'), [['T4_BAG', 5], ['T4_CAPE', 20]]);
});

/* ---------- One route ---------- */

test('where a path falls on a route: in order, close together, and around full-loot zones when some are lost there', () => {
  const [a, b, C] = [1, 2, c('Caerleon')];
  assert.deepEqual(day.placeOn([a, b, a, 4], [a, 4]), [2, 3]);
  assert.equal(day.placeOn([b, a], [a, b]), null);
  assert.deepEqual(day.placeOn([a, C, b], [a, b]), [0, 2]);
  assert.equal(day.placeOn([a, C, b], [a, b], 0.1), null);
  assert.deepEqual(day.placeOn([a, C, b], [a, C], 0.1), [0, 1]);
});

/** Bags go from Lymhurst to Martlock, capes from Martlock to Thetford. */
function chain() {
  const m = market();
  set(m, 'T4_BAG', 'Lymhurst', { ask: 1000 });
  set(m, 'T4_BAG', 'Martlock', { avg: 3000, vol: 50 });
  set(m, 'T4_CAPE', 'Martlock', { ask: 1000 });
  set(m, 'T4_CAPE', 'Thetford', { avg: 3000, vol: 50 });
  return m;
}
const names = (d) => d.route.map((x) => ['Lymhurst', 'Martlock', 'Thetford', 'Caerleon'].find((n) => c(n) === x));

test('day: every ride counts, also the one between two deals', async () => {
  const m = chain();
  const plan = (q, extra, more) => day.find(context(m, { focusPerDay: 0, ...extra }, more), day.readDay(q));
  const two = await plan({ trips: '2' });
  assert.deepEqual([names(two), two.steps.length], [['Lymhurst', 'Martlock', 'Thetford'], 2]);
  assert.equal(two.minutes, 2 * 10 + 2 * 5);
  const w = (x) => game.items[item(x)].w;
  two.kg.forEach((x, k) => near(assert, x, 10 * w(['T4_BAG', 'T4_CAPE'][k])));
  assert.equal((await plan({ trips: '1' })).steps.length, 1, 'one ride is one of the two');
  // From Thetford it takes three rides to do both.
  const from = await plan({ trips: '2', start: 'Thetford' });
  assert.deepEqual([names(from).slice(0, 1), from.steps.length], [['Thetford'], 1]);
  assert.deepEqual(names(await plan({ trips: '3', start: 'Thetford' })), ['Thetford', 'Lymhurst', 'Martlock', 'Thetford']);
  assert.equal(day.readDay({ trips: '99' }).trips, 8);
});

test('day: runes from Caerleon are bought on the way to the Black Market', async () => {
  const m = market();
  set(m, 'T4_MAIN_SWORD', 'Martlock', { ask: 5000 });
  set(m, 'T4_RUNE', 'Caerleon', { ask: 10 });
  set(m, 'T4_MAIN_SWORD@1', 'Black Market', { bid: 30_000 });
  const d = await day.find(context(m), day.readDay({ trips: '1' }));
  assert.deepEqual([names(d), d.steps.map((r) => [r.view, r.path])], [['Martlock', 'Caerleon'], [['enchant', [c('Martlock'), c('Caerleon')]]]]);
  assert.equal((await day.find(context(m), day.readDay({ trips: '1', avoid: '1' }))).steps.length, 0);
});

test('day: what is sure and what needs checking are kept apart, with the prices to look at', async () => {
  const m = chain();
  set(m, 'T4_CAPE', 'Martlock', { ask: 1000, askAge: 5 * HOUR });
  const at = new Date(NOW).toISOString().slice(0, 19);
  const old = new Date(NOW - 5 * 3_600_000).toISOString().slice(0, 19);
  const books = new Books(async () => [['T4_BAG', 'Lymhurst', at], ['T4_CAPE', 'Martlock', old]].map(([item_id, city, updated_at]) => ({ item_id, city, quality: 1, sell: [{ price: 1000, amount: 50, updated_at }] })));
  const find = (q) => day.find(context(m, { focusPerDay: 0 }, { books }), day.readDay(q), async (ids) => { await books.load('europe', ids); return true; });
  const d = await find({ trips: '2' });
  const each = 10 * (3000 * 0.935 - 1000);
  near(assert, d.sure, each, 0.01);
  near(assert, d.total, 2 * each, 0.01);
  assert.deepEqual(d.looks.map((x) => [x.ref.side, game.items[x.ref.i].id, x.ref.city, x.used]), [['ask', 'T4_CAPE', c('Martlock'), true]]);
  const one = await find({ trips: '1' });
  assert.deepEqual([one.steps.map(id), one.sure === one.total], [['T4_BAG'], true], 'with one ride, the fresh one goes first');
  assert.deepEqual(one.looks.map((x) => [game.items[x.ref.i].id, x.used]), [['T4_CAPE', false]], 'and the other is worth a look');
});

test('day: silver and sales in unfinished deals are not used again', async () => {
  const m = chain();
  const going = { count: 1, silver: 980_000, sales: [{ item: 'T4_BAG', q: 1, city: 'Martlock', how: 'order', amount: 7 }] };
  const plan = (q) => day.find(context(m, { focusPerDay: 0, budget: 1e6 }, { going }), day.readDay({ trips: '2', ...q }));
  const d = await plan({});
  assert.ok(d.silver <= 20_000);
  assert.equal(d.steps.find((r) => id(r) === 'T4_BAG')?.units, 3, 'ten sell in a day, and seven are listed already');
  const all = await plan({ going: '0' });
  assert.deepEqual([all.steps.map((r) => r.units), all.going], [[10, 10], null]);
});

test('day: a page that promised too much before has to be better now', async () => {
  const m = market();
  set(m, 'T4_BAG', 'Lymhurst', { ask: 1000 });
  set(m, 'T4_BAG', 'Martlock', { avg: 3000, vol: 50 });
  set(m, 'T4_MAIN_SWORD', 'Lymhurst', { ask: 1000 });
  set(m, 'T4_MAIN_SWORD', 'Black Market', { bid: 2900, vol: 50 });
  const first = async (learned) => { const d = await day.find(context(m, { focusPerDay: 0 }, { learned }), day.readDay({ trips: '1' })); return [d.steps.map((r) => r.view), Math.round(d.expected / d.total * 100)]; };
  assert.deepEqual(await first({}), [['trade'], 100]);
  assert.deepEqual((await first({ trade: { factor: 0.05 } }))[0], ['flips']);
});
