// Alerts, and the pages that put several things together: a trip, a day and the next spec.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Alerts, cleanAlert } from '../src/alerts.js';
import { cityIndex } from '../src/config.js';
import { Books } from '../src/depth.js';
import * as day from '../src/finders/day.js';
import * as gather from '../src/finders/gather.js';
import { price, readNext, spend } from '../src/finders/nextspec.js';
import * as nextspec from '../src/finders/nextspec.js';
import { Taken } from '../src/finders/shared.js';
import * as trip from '../src/finders/trip.js';
import { clean } from '../src/settings.js';
import { game, market, near, NOW, pricing, settings } from './helpers.mjs';

const set = (m, id, city, v) => m.set(id, city, { now: NOW, ...v });
const c = cityIndex;
const known = (id) => game.byId.has(id);
/** Order books that hold what they are given, for tests that need depth. */
function booksOf(list) {
  const at = new Date(NOW).toISOString().slice(0, 19);
  const books = new Books(async () => list.map(([item_id, city, side, levels, quality = 1]) => ({ item_id, city, quality, [side]: levels.map(([p, amount]) => ({ price: p, amount, updated_at: at })) })));
  return { books, ready: async (ids) => { await books.load('europe', ids); return true; } };
}
const context = (m, extra, books) => ({ game, market: m, settings: settings(extra), books, now: NOW });

/* ---------- Alerts ---------- */

const alert = (x) => ({ id: 'a', server: 'europe', kind: 'price', item: 'T4_BAG', when: 'below', amount: 4000, ...x });

test('alerts: only what makes sense is kept', () => {
  assert.deepEqual(cleanAlert(alert(), known), { id: 'a', server: 'europe', on: true, amount: 4000, kind: 'price', item: 'T4_BAG', q: 1, when: 'below', city: '' });
  for (const bad of [{ item: 'NO_SUCH' }, { amount: 0 }, { when: 'maybe' }, { q: 9 }, { id: 'A B' }, { kind: 'x' }, { kind: 'page', view: 'nope', query: '' }, { kind: 'page', view: 'flips', query: 'x'.repeat(700) }]) assert.equal(cleanAlert(alert(bad), known), null, JSON.stringify(bad));
  assert.equal(cleanAlert({ id: 'b', kind: 'page', view: 'flips', query: 'tiers=6', amount: 5e5 }, known).view, 'flips');
});

test('alerts: told once, not again while it lasts, and again after it was over', () => {
  const a = new Alerts('unused');
  const m = market();
  a.list = [cleanAlert(alert({ city: 'Martlock' }), known), cleanAlert(alert({ id: 'b', when: 'above', amount: 9000, item: 'T4_MAIN_SWORD', q: 3 }), known)];
  const look = (now = NOW) => { a.checkPrices(game, m, settings(), now); return a.news.map((x) => x.text); };
  assert.deepEqual(look(), []);
  set(m, 'T4_BAG', 'Thetford', { ask: 100 }); // Another city than asked for.
  assert.deepEqual(look(), []);
  set(m, 'T4_BAG', 'Martlock', { ask: 3900 });
  set(m, 'T4_MAIN_SWORD', 'Black Market', { bid: 9500 }); // It also takes better quality.
  assert.deepEqual(look(), ['Someone in Black Market pays 9,500.', 'For sale in Martlock for 3,900.']);
  assert.equal(look().length, 2);
  set(m, 'T4_BAG', 'Martlock', { ask: 5000 });
  look();
  set(m, 'T4_BAG', 'Martlock', { ask: 3500 });
  assert.equal(look().length, 3);
  assert.equal(a.news[0].link, 'prices/T4_BAG');
  // An old price is no news, and neither is one on another server.
  const b = new Alerts('unused');
  b.list = [cleanAlert(alert(), known), cleanAlert(alert({ id: 'x', server: 'asia', amount: 1e6 }), known)];
  b.checkPrices(game, m, settings(), NOW + 4 * 3_600_000);
  assert.equal(b.news.length, 0);
});

test('alerts: a page tells about good results that the order book agrees with', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apf-'));
  const a = new Alerts(path.join(dir, 'alerts.json'));
  const good = { id: 'p', kind: 'page', view: 'flips', query: 'tiers=6', amount: 5e5, server: 'europe' };
  assert.equal(await a.set([good], known), true);
  assert.equal(await a.set([good, { id: 'q', kind: 'price' }], known), false);
  assert.equal(await a.set(null, known), false);
  assert.equal(a.list.length, 1, 'a mistake does not take the others along');
  const row = { key: 'k', id: 'T6_BAG', q: 1, name: 'Bag', tier: 6, ench: 0, from: 'Martlock', to: 'Black Market', units: 4, profit: 200_000, total: 8e5, checked: true };
  const asked = [];
  const find = (rows) => async (view, query) => { asked.push([view, query.tiers]); return { rows }; };
  await a.checkPages(find([{ ...row, total: 4e5 }, { ...row, key: 'u', unchecked: true }, { ...row, key: 'n', checked: false }]), 'europe', 1000);
  assert.equal(a.news.length, 0);
  await a.checkPages(find([row]), 'europe', 1000);
  await a.checkPages(find([row]), 'europe', 2000);
  assert.deepEqual(a.news.map((x) => [x.title, x.text]), [['Bag 6.0: 800,000 silver', 'Martlock to Black Market, 4 at 200,000 each.']]);
  assert.deepEqual(asked[0], ['flips', '6']);
  const again = new Alerts(path.join(dir, 'alerts.json'));
  await again.load(known);
  assert.deepEqual(again.list, a.list);
  await fs.rm(dir, { recursive: true });
});

/* ---------- Gathering ---------- */

test('gathering: a full load, held back by what sells, with the journal that earns most', () => {
  const m = market();
  set(m, 'T5_ORE', 'Thetford', { ask: 900, avg: 500, vol: 1000 });
  const w = game.items[game.byId.get('T5_ORE')].w;
  const [plain] = gather.find(pricing(m, { carry: 100 * w }));
  assert.deepEqual([plain.units, plain.load], [100, 100]);
  near(assert, plain.total, 100 * 500 * 0.935);
  assert.equal(gather.find(pricing(m, { carry: 1000 * w }))[0].units, 200, 'a fifth of what sells in a day');
  set(m, 'T5_JOURNAL_ORE_EMPTY', 'Thetford', { ask: 1000 });
  set(m, 'T5_JOURNAL_ORE_FULL', 'Thetford', { avg: 9000, vol: 500 });
  set(m, 'T3_JOURNAL_ORE_EMPTY', 'Thetford', { ask: 500 });
  set(m, 'T3_JOURNAL_ORE_FULL', 'Thetford', { avg: 700, vol: 500 });
  const [row] = gather.find(pricing(m, { carry: 160 * w }));
  assert.equal(row.units, 160); // 160 tier 5 ore fill one tier 5 journal.
  near(assert, row.total, 160 * 500 * 0.935 + 9000 * 0.935 - 1000, 0.01);
  near(assert, row.lines().reduce((s, l) => s + l.silver, 0), row.profit, 0.01);
});

/* ---------- The trip planner ---------- */

test('trip: goods share the mount on the stretches they are carried, and the silver', async () => {
  const m = market();
  set(m, 'T4_BAG', 'Lymhurst', { ask: 1000 });
  set(m, 'T4_BAG', 'Martlock', { bid: 3000 });
  set(m, 'T4_CAPE', 'Martlock', { ask: 1000 });
  set(m, 'T4_CAPE', 'Thetford', { bid: 2500 });
  const { books, ready } = booksOf([['T4_BAG', 'Lymhurst', 'sell', [[1000, 10], [2900, 50]]], ['T4_BAG', 'Martlock', 'buy', [[3000, 30]]], ['T4_CAPE', 'Martlock', 'sell', [[1000, 4]]], ['T4_CAPE', 'Thetford', 'buy', [[2500, 30]]]]);
  const extra = { cities: ['Lymhurst', 'Martlock', 'Thetford'], carry: 1000, budget: 1e6 };
  const { trips } = await trip.find(context(m, extra, books), trip.readTrip({ stops: '2', sell: 'now' }), ready);
  const [t] = trips;
  assert.deepEqual(t.route, ['Lymhurst', 'Martlock', 'Thetford'].map(c));
  // Ten bags at 1,000 pay, the dearer ones do not after taxes. Four capes are all there are.
  assert.deepEqual(t.goods.map((g) => [game.items[g.i].id, g.units]).sort(), [['T4_BAG', 10], ['T4_CAPE', 4]]);
  near(assert, t.total, 10 * (3000 * 0.96 - 1000) + 4 * (2500 * 0.96 - 1000), 0.01);
  const w = (id) => game.items[game.byId.get(id)].w;
  assert.deepEqual(t.loads.map((x) => Number(x.toFixed(3))), [Number((10 * w('T4_BAG')).toFixed(3)), Number((4 * w('T4_CAPE')).toFixed(3))]);
  const small = await trip.find(context(m, { ...extra, carry: 3.5 * w('T4_BAG') }, books), trip.readTrip({ stops: '1', sell: 'now', start: 'Lymhurst' }), ready);
  assert.equal(small.trips[0].goods[0].units, 3);
  const poor = await trip.find(context(m, { ...extra, budget: 2500 }, books), trip.readTrip({ stops: '1', sell: 'now', start: 'Lymhurst' }), ready);
  assert.equal(poor.trips[0].goods[0].units, 2);
});

test('trip: the risk counts on every stretch through Caerleon, and so does your gear', async () => {
  const m = market();
  set(m, 'T4_BAG', 'Lymhurst', { ask: 1000 });
  set(m, 'T4_BAG', 'Black Market', { bid: 9000 });
  set(m, 'T4_CAPE', 'Lymhurst', { ask: 1000 });
  set(m, 'T4_CAPE', 'Martlock', { bid: 3000 });
  const extra = { cities: ['Lymhurst', 'Caerleon', 'Martlock'], risk: 10, budget: 1000 };
  const find = (q, more) => trip.find(context(m, { ...extra, ...more }), trip.readTrip({ sell: 'now', ...q }));
  const [a] = (await find({ stops: '1', start: 'Lymhurst' })).trips;
  near(assert, a.total, 9000 * 0.96 * 0.9 - 1000);
  assert.equal(a.goods[0].stop, c('Caerleon'));
  near(assert, (await find({ stops: '1', start: 'Lymhurst', gear: '20000' })).trips[0].total, 9000 * 0.96 * 0.9 - 1000 - 2000);
  const safe = (await find({ stops: '2', start: 'Lymhurst', avoid: '1' })).trips;
  assert.deepEqual(safe.map((t) => t.route), [[c('Lymhurst'), c('Martlock')]]);
  near(assert, safe[0].total, 3000 * 0.96 - 1000);
});

/* ---------- Today's plan ---------- */

test('what one step takes is gone for the next', () => {
  const books = new Books();
  books.byId.set('T4_BAG', { at: 1, rows: [{ city: 'Martlock', quality: 1, sell: [{ price: 10, amount: 5, updated_at: '2026-12-22T18:00:00' }, { price: 12, amount: 5, updated_at: '2026-12-22T18:00:00' }] }] });
  const t = new Taken(books);
  const side = () => t.side('T4_BAG', c('Martlock'), 1, 'sell', 0).map((l) => [l.price, l.amount]);
  t.take({ units: 1, buys: [{ id: 'T4_BAG', city: c('Martlock'), q: 1, amount: 3 }] });
  assert.deepEqual(side(), [[10, 2], [12, 5]]);
  t.take({ units: 1, buys: [{ id: 'T4_BAG', city: c('Martlock'), q: 1, amount: 4 }] });
  assert.deepEqual(side(), [[12, 3]]);
});

test('day: silver, focus and trips are never used twice', async () => {
  const m = market();
  const cities = ['Lymhurst', 'Martlock', 'Thetford'];
  for (const [id, p] of [['T4_ORE', 100], ['T3_METALBAR', 60], ['T4_WOOD', 100], ['T3_PLANKS', 60]]) for (const x of cities) set(m, id, x, { ask: p, avg: p, vol: 1e5 });
  for (const [id, p] of [['T4_METALBAR', 330], ['T4_PLANKS', 320]]) for (const x of cities) set(m, id, x, { avg: p, vol: 20_000 });
  set(m, 'T4_BAG', 'Lymhurst', { ask: 1000 });
  set(m, 'T4_BAG', 'Martlock', { avg: 3000, vol: 100 });
  set(m, 'T4_CAPE', 'Martlock', { ask: 1000 });
  set(m, 'T4_CAPE', 'Thetford', { avg: 3000, vol: 100 });
  const plan = async (q, extra) => day.find(context(m, { cities, budget: 1e6, focusPerDay: 10_000, carry: 2000, ...extra }), day.readDay(q));
  const d = await plan({ trips: '2' });
  assert.ok(d.steps.length >= 3 && d.total > 0);
  assert.ok(d.silver <= 1e6 && d.focus <= 10_000 && d.route.length <= 3);
  near(assert, d.silver, d.steps.reduce((s, r) => s + r.spent, 0), 0.01);
  near(assert, d.focus, d.steps.reduce((s, r) => s + (r.focusCost || 0) * r.units, 0), 0.01);
  assert.equal(d.kg.length, d.route.length - 1);
  for (const x of d.kg) assert.ok(x <= 2000 + 1e-6);
  // Every step falls on the route in the order it is done: bought or made before it is sold.
  for (const r of d.steps) assert.ok(r.stops.every((k, n) => d.route[k] === r.path[n] && (!n || k > r.stops[n - 1])));
  assert.equal(new Set(d.steps.map((r) => r.i)).size, d.steps.length, 'each thing once');
  const home = await plan({ trips: '0' });
  assert.deepEqual([home.route.length, home.steps.every((r) => r.from === r.to && r.from === home.route[0])], [1, true]);
  assert.ok(home.total <= d.total);
  assert.equal((await plan({ trips: '2', focus: '0' })).focus, 0);
  assert.ok((await plan({ trips: '2' }, { budget: 50_000 })).silver <= 50_000);
});

/* ---------- Which spec next ---------- */

test('day: each kind and tier of labourer gets a line of its own', async () => {
  const m = market();
  const j = game.journals.find((x) => x.id === 'T4_JOURNAL_WOOD');
  set(m, 'T4_JOURNAL_WOOD_FULL', 'Martlock', { ask: 1000, vol: 1e5 });
  for (const [id] of j.loot) set(m, id, 'Martlock', { avg: 200, vol: 1e7 });
  const crew = [{ kind: 'WOOD', tier: 4, n: 3, yield: 100 }, { kind: 'WOOD', tier: 5, n: 2, yield: 100 }, { kind: 'ORE', tier: 8, n: 4, yield: 100 }];
  const { islands } = clean({ islands: [{ id: 'a', city: 'Martlock', level: 6, crew }] });
  const got = await day.find(context(m, { islands, focusPerDay: 0 }), day.readDay({}));
  const lines = got.steps.filter((r) => r.view === 'labour').map((r) => [r.crew.name, r.crew.tier, r.units, r.tag]).sort((x, y) => x[1] - y[1]);
  assert.deepEqual(lines, [['Lumberjack', 4, 3, '100% yield'], ['Lumberjack', 5, 2, '150% yield']]);
});

test('day: journals from another city take a trip, and what is there already fills the rest', async () => {
  const m = market();
  const j = game.journals.find((x) => x.id === 'T4_JOURNAL_WOOD');
  set(m, 'T4_JOURNAL_WOOD_FULL', 'Martlock', { ask: 2000, vol: 1e5 });
  set(m, 'T4_JOURNAL_WOOD_FULL', 'Thetford', { ask: 1000, vol: 15 });
  for (const [id] of j.loot) set(m, id, 'Martlock', { avg: 200, vol: 1e7 });
  const { islands } = clean({ islands: [{ id: 'a', city: 'Martlock', level: 6, crew: [{ kind: 'WOOD', tier: 4, n: 5, yield: 100 }] }] });
  const got = async (q, extra) => {
    const d = await day.find(context(m, { islands, focusPerDay: 0, carry: 1000, ...extra }), day.readDay(q));
    const steps = d.steps.filter((r) => r.view === 'labour');
    for (const r of steps) near(assert, r.spent, r.units * r.cost);
    return [steps.map((r) => [r.supply || 'here', r.units]).sort(), d.route.length - 1];
  };
  assert.deepEqual(await got({}), [[['Thetford', 3], ['here', 2]], 1]);
  assert.deepEqual(await got({ trips: '0' }), [[['here', 5]], 0]);
  assert.deepEqual(await got({}, { carry: 1 }), [[['Thetford', 2], ['here', 3]], 1], 'three journals weigh more than a kilo');
  assert.deepEqual((await got({}, { budget: 2500 }))[0], [['Thetford', 2]]);
});

test('focus goes where a point earns most, and no further than what sells', () => {
  const rows = [{ perFocus: 2, focusCost: 100, room: 1000 }, { perFocus: 5, focusCost: 50, room: 40 }, { perFocus: -1, focusCost: 1, room: 1e9 }];
  assert.equal(spend(rows, 1000), 1000 * 5);
  assert.equal(spend(rows, 5000), 2000 * 5 + 3000 * 2);
  assert.equal(spend([rows[1]], 5000), 2000 * 5);
});

test('levels: the fame of the game files, and the cheapest way to it for as long as that sells', () => {
  const way = (x) => ({ i: 1, how: 'craft', tier: 4, fame: 100, cost: 10, room: 10, ...x });
  const step = Object.assign([{ fame: 15_000, from: 4, to: 8, tier: 8 }], { fame: 15_000 });
  // 15,000 fame is 100 crafts with premium, ten a day.
  assert.deepEqual([price([way()], step, true)].map((x) => [x.days, x.cost]), [[10, 1000]]);
  assert.equal(price([way()], step, false).days, 15);
  // One that earns silver is not counted as less than free, and the dear one is left alone while there is no hurry.
  const both = price([way({ cost: -500 }), way({ i: 2, cost: 90 })], step, true, 800);
  assert.deepEqual([both.cost, both.days], [0, 10]);
  // A day is worth more than the dearer one costs, so it helps out.
  const fast = price([way({ cost: -500 }), way({ i: 2, cost: 90 })], step, true, 1000);
  assert.deepEqual([fast.days, fast.cost], [5, 50 * 90]);
  assert.equal(price([way({ tier: 3 })], step, true), null, 'nothing of the right tier');
  const { nodes, curves } = game.specs;
  const total = (id) => { const n = nodes.find((x) => x.id === id); return curves[n.curve].fame.reduce((s, x) => s + x, 0) * n.times; };
  assert.deepEqual(['CRAFT_SWORDS', 'CRAFT_SWORDS_SWORD', 'CRAFT_BAG_BAG', 'CRAFT_REFINE_ORE_T8', 'FARM_COOK', 'FARM_COOK_OMELETTE'].map(total), [12_879_472, 25_758_944, 19_319_208, 21_915_828, 458_628, 4_035_884]);
});

test('next spec: the one whose item the focus should go to', async () => {
  const m = market();
  for (const [id, p] of [['T4_METALBAR', 300], ['T4_LEATHER', 300]]) set(m, id, 'Lymhurst', { ask: p, avg: p, vol: 1e6 });
  set(m, 'T4_MAIN_SWORD', 'Lymhurst', { ask: 9000, avg: 8300, vol: 5000 });
  const r = await nextspec.find(context(m, { cities: ['Lymhurst'], focusPerDay: 10_000 }), readNext({}));
  const swords = r.specs.find((x) => x.node.id === 'CRAFT_SWORDS_SWORD');
  assert.ok(swords && swords.gain > 0);
  assert.equal(game.items[swords.item.i].id, 'T4_MAIN_SWORD');
  assert.ok(r.specs.every((x) => /SWORD/.test(x.node.id)), 'nothing else is for sale');
  assert.equal(r.specs[0], swords, 'its own spec helps it most');
  const done = await nextspec.find(context(m, { cities: ['Lymhurst'], characters: [{ id: 'a', name: '', points: {}, levels: Object.fromEntries(game.specs.nodes.map((n) => [n.id, 100])) }] }), readNext({}));
  assert.equal(done.specs.length, 0);
});
