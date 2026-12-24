import assert from 'node:assert/strict';
import test from 'node:test';
import { cityIndex, mostLabourers, plotsOf } from '../src/config.js';
import * as craft from '../src/finders/craft.js';
import * as farm from '../src/finders/farm.js';
import { fill } from '../src/finders/fill.js';
import { run } from '../src/finders/index.js';
import * as labour from '../src/finders/labour.js';
import { grounds, hideouts, islands, islandSummary, placesFor } from '../src/places.js';
import { clean, DEFAULTS, migrate } from '../src/settings.js';
import { game, market, near, NOW, pricing, settings } from './helpers.mjs';

const set = (m, id, city, v) => m.set(id, city, { now: NOW, ...v });
const isle = (id, city, more) => ({ id, name: '', guild: false, city, level: 6, farm: 16, labourers: 0, crew: [], yield: 150, fee: 500, craft: false, ...more });
const context = (m, extra) => ({ game, market: m, settings: settings(extra), books: null, now: NOW });

/** Burdock and carrots that can be grown and sold everywhere, in any amount. */
function fields(vol = 1e6) {
  const m = market();
  for (const c of ['Lymhurst', 'Martlock']) {
    set(m, 'T4_FARM_BURDOCK_SEED', c, { ask: 3000, bid: 1000 });
    set(m, 'T4_BURDOCK', c, { avg: 500, vol });
    set(m, 'T1_FARM_CARROT_SEED', c, { ask: 100 });
    set(m, 'T1_CARROT', c, { avg: 100, vol });
  }
  return m;
}

test('plots by level, from the upgrade texts of the game', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((level) => plotsOf({ level })), [1, 3, 6, 9, 12, 16]);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((level) => plotsOf({ level, guild: true })), [4, 7, 10, 13, 16, 20]);
  assert.equal(mostLabourers({ level: 6 }), 48);
  assert.equal(mostLabourers({ level: 1, guild: true }), 24);
});

test('settings: islands and hideouts are checked one by one', () => {
  const { islands: out } = clean({ islands: [
    isle('a', 'Martlock', { level: 3, farm: 99, labourers: 99, yield: 900, fee: -1, name: '  My\n\u0000 farm  ' }),
    isle('b', 'Brecilien', { guild: true, farm: 5, labourers: 30 }), isle('a', 'Lymhurst'), isle('../x', 'Lymhurst'), isle('c', 'Atlantis', { level: 'x', farm: null }), null, 'x', 7,
  ] });
  assert.deepEqual(out.map((x) => [x.id, x.name, x.city, x.level, x.farm, x.labourers, x.yield, x.fee]), [
    ['a', 'My farm', 'Martlock', 3, 6, 18, 150, 0], ['b', '', 'Bridgewatch', 6, 0, 30, 150, 500], ['c', '', 'Brecilien', 1, 0, 0, 150, 500],
  ], 'a guild island cannot be in Brecilien and has no farming plots');
  const { hideouts: ho } = clean({ hideouts: [{ id: 'h', zone: 'Deathwisp Bog', power: 12, craft: 'yes', extra: 1 }, { id: 'i', zone: '<b>', power: 0 }] });
  assert.deepEqual(ho, [{ id: 'h', name: '', zone: 'Deathwisp Bog', power: 9, fee: 500, craft: true }, { id: 'i', name: '', zone: '', power: 1, fee: 500, craft: true }]);
  assert.equal(clean({ islands: Array.from({ length: 99 }, (_, k) => isle(`i${k}`, 'Martlock')) }).islands.length, 30);
  const before = clean({ islands: [isle('a', 'Martlock')] });
  assert.equal(clean({ budget: 5 }, before).islands.length, 1, 'saving something else keeps them');
  assert.deepEqual(clean({ islands: [] }, before).islands, []);
  assert.deepEqual(clean({ alsoCraftAt: ['island', "Arthur's Rest", 'Atlantis'] }).alsoCraftAt, ["Arthur's Rest"]);
});

test('settings: kinds of labourers fit the island and raise how many there are', () => {
  const crewOf = (more) => { const [x] = clean({ islands: [isle('a', 'Martlock', { level: 3, ...more })] }).islands; return [x.labourers, x.crew.map((w) => [w.kind, w.tier, w.n, w.yield])]; };
  assert.deepEqual(crewOf({ labourers: 15, crew: [{ kind: 'MAGE', tier: 7, n: 5, yield: 113 }] }), [15, [['MAGE', 7, 5, 113]]], 'ten have no kind yet');
  assert.deepEqual(crewOf({ labourers: 2, crew: [{ kind: 'MAGE', tier: 7, n: 5, yield: 113 }] }), [5, [['MAGE', 7, 5, 113]]]);
  assert.deepEqual(crewOf({ crew: [{ kind: 'WOOD', tier: 99, n: 12, yield: 1 }, { kind: 'ORE', tier: 1, n: 12, yield: 999 }, { kind: 'HIDE', tier: 5, n: 1 }] }),
    [18, [['WOOD', 8, 12, 50], ['ORE', 2, 6, 150]]], 'level 3 has room for 18');
  assert.deepEqual(crewOf({ labourers: 3, crew: [{ kind: 'COOK', tier: 5, n: 1 }, { kind: 'toString', n: 1 }, null, 'x', { kind: 'FIBER', tier: 5, n: 0 }] }), [3, []]);
  assert.deepEqual(crewOf({ labourers: 3, crew: 'x' }), [3, []]);
  assert.deepEqual(clean({ islands: [{ ...isle('a', 'Martlock', { labourers: 4 }), crew: undefined }] }).islands[0].crew, [], 'an island from before this was asked');
});

test('settings from version 1.3 keep their hideout and island', () => {
  const old = { hideoutZone: 'Deathwisp Bog', hideoutPower: 7, hideoutFee: 200, islandCity: 'Caerleon', islandFee: 50, labourYield: 140, alsoCraftAt: ['island', "Arthur's Rest"], budget: 9 };
  const s = clean(migrate(old));
  assert.deepEqual(s.hideouts, [{ id: 'first', name: '', zone: 'Deathwisp Bog', power: 7, fee: 200, craft: true }]);
  assert.deepEqual(s.islands, [{ id: 'first', name: '', guild: false, city: 'Caerleon', level: 1, farm: 1, labourers: 0, crew: [], yield: 140, fee: 50, craft: true }]);
  assert.deepEqual([s.alsoCraftAt, s.budget, 'hideoutZone' in s, 'islandCity' in s], [["Arthur's Rest"], 9, false, false]);
  const none = clean(migrate({ hideoutZone: '', islandCity: 'best', alsoCraftAt: [] }));
  assert.deepEqual([none.hideouts, none.islands], [[], []]);
  const again = clean(migrate(JSON.parse(JSON.stringify({ ...s, islands: [], islandCity: 'Martlock' }))));
  assert.deepEqual(again.islands, [], 'only once: a list that was emptied stays empty');
  assert.deepEqual(clean(migrate(null)), DEFAULTS);
});

test('names: from where it is, the player\'s own, and never the same twice', () => {
  const s = settings({ islands: [isle('a', 'Martlock'), isle('b', 'Martlock'), isle('c', 'Martlock', { guild: true }), isle('d', 'Thetford', { name: 'Alt' }), isle('e', 'Thetford', { name: 'alt' })],
    hideouts: [{ id: 'a', name: '', zone: 'Deathwisp Bog', power: 1, fee: 0, craft: true }, { id: 'b', name: '', zone: '', power: 1, fee: 0, craft: true }] });
  assert.deepEqual(islands(s).map((x) => x.name), ['Martlock island', 'Martlock island 2', 'Martlock guild island', 'Alt', 'alt 2']);
  assert.deepEqual(hideouts(game, s).map((x) => [x.name, x.here]), [['Deathwisp Bog', true], ['New hideout', false]]);
});

test('several hideouts and islands are compared at once, each with its own numbers', () => {
  const zones = Object.keys(game.hideouts).filter((z) => /quality 6/.test(game.hideouts[z].what)).slice(0, 2);
  const extra = { hideouts: zones.map((zone, k) => ({ id: `h${k}`, name: '', zone, power: k ? 9 : 1, fee: k * 100, craft: true })),
    islands: [isle('a', 'Martlock', { craft: true, fee: 7 }), isle('b', 'Thetford', { craft: true, guild: true, farm: 0 }), isle('c', 'Lymhurst')] };
  const spots = placesFor(pricing(market(), extra));
  assert.deepEqual(spots.slice(7).map((x) => [x.name, x.fee]), [['Martlock island', 7], ['Thetford guild island', 500], [zones[0], 0], [zones[1], 100]]);
  assert.ok(spots.at(-1).power.all > spots.at(-2).power.all);
  assert.deepEqual(placesFor(pricing(market(), extra), 'island:c').map((x) => x.name), ['Lymhurst island'], 'one that is not ticked can still be picked');
  assert.deepEqual(placesFor(pricing(market(), { ...extra, cities: ['Thetford'] })).map((x) => x.name), ['Thetford', 'Thetford guild island', ...zones], 'a city that is off takes its islands along');
  assert.deepEqual(placesFor(pricing(market(), extra), 'island:nope'), []);
});

test('crafting on an own island uses that island\'s fee and is shown under its name', () => {
  const m = market();
  set(m, 'T4_METALBAR', 'Lymhurst', { ask: 300 });
  set(m, 'T4_LEATHER', 'Lymhurst', { ask: 300 });
  set(m, 'T4_MAIN_SWORD', 'Lymhurst', { avg: 9000, vol: 50 });
  const [row] = craft.find(pricing(m, { islands: [isle('a', 'Lymhurst', { fee: 0, name: 'Base' })] }), { groups: ['gear'], city: 'island:a' });
  assert.deepEqual([row.where, row.flag], ['Base', 'Lymhurst']);
  near(assert, row.profit, 9000 * 0.935 - 7200 * (1 - 0.15 / 1.15), 0.5);
});

test('farming: an island multiplies one plot by its plots', () => {
  const m = fields();
  const one = farm.find(pricing(m), { city: 'Martlock' }).find((r) => r.key === 'T4_FARM_BURDOCK_SEED-plant');
  const all = farm.find(pricing(m, { islands: [isle('a', 'Martlock', { level: 4, farm: 7 })] })).find((r) => r.key === one.key);
  assert.deepEqual([one.units, all.units, all.where], [1, 7, 'Martlock island']);
  near(assert, all.profit, one.profit);
  near(assert, all.total, one.total * 7);
  near(assert, all.earned - all.spent, all.total);
  assert.match(all.note, /Filling all 7 plots the first time costs about 189,000 silver/);
});

test('farming: every island has the bonus of its own city, and the best one is shown', async () => {
  const { rows } = await run('farm', {}, context(fields(), { islands: [isle('a', 'Martlock'), isle('b', 'Lymhurst')] }));
  const burdock = rows.find((r) => r.id === 'T4_BURDOCK');
  assert.equal(burdock.from, 'Lymhurst island', 'burdock grows 10% better there');
  assert.equal(rows.filter((r) => r.id === 'T4_BURDOCK').length, 1);
  near(assert, burdock.makes, 9 * 4.5 * 2 * 1.1, 0.01);
});

test('farming: no more plots than the market takes', () => {
  const p = pricing(fields(2000), { islands: [isle('a', 'Martlock')] }); // 20% of 2,000 a day, at 81 a plot
  const row = farm.find(p).find((r) => r.key === 'T1_FARM_CARROT_SEED-plant');
  assert.equal(row.units, 4);
  assert.match(row.note, /Martlock island has 16 plots, but you can't expect to sell more than what 4 of them give/);
});

test('farming with focus: only as many plots as there is focus for, the rest without', () => {
  const m = fields();
  const s = { islands: [isle('a', 'Martlock')], focusPerDay: 20_000 };
  const key = 'T4_FARM_BURDOCK_SEED-plant';
  const plain = farm.find(pricing(m, s)).find((r) => r.key === key);
  const row = farm.find(pricing(m, s), { focus: true }).find((r) => r.key === key);
  assert.deepEqual([row.units, row.focused], [16, 2], '9,000 focus a plot');
  near(assert, row.total, 2 * row.boosted.profit + 14 * plain.profit, 0.01);
  assert.match(row.note, /enough for 2 of the 16 plots/);
  const poor = farm.find(pricing(m, { ...s, focusPerDay: 100 }), { focus: true }).find((r) => r.key === key);
  assert.deepEqual([poor.focused, poor.focusCost], [0, 0]);
  near(assert, poor.total, plain.total);
});

test('guild islands are never farmed, and a list with only those falls back to one plot by each city', () => {
  const s = { islands: [isle('g', 'Martlock', { guild: true, farm: 0, labourers: 5 })] };
  assert.equal(grounds(pricing(market(), s), 'farm').length, 7);
  assert.deepEqual(grounds(pricing(market(), s), 'labourers').map((x) => [x.name, x.places]), [['Martlock guild island', 5]]);
  assert.deepEqual(grounds(pricing(market(), s), 'farm', 'island:g'), []);
});

test('the farming plan fills every plot once and spreads over what the markets take', async () => {
  const m = fields(2000);
  const { plan } = await run('farm', { shop: 'plant' }, context(m, { islands: [isle('a', 'Martlock'), isle('b', 'Lymhurst', { level: 2, farm: 2 })] }));
  const on = (name) => plan.filter((r) => r.from === name).reduce((n, r) => n + r.units, 0);
  assert.ok(on('Martlock island') <= 16 && on('Lymhurst island') === 2);
  const sold = new Map();
  for (const r of plan) sold.set(`${r.id} ${r.to}`, (sold.get(`${r.id} ${r.to}`) || 0) + r.units * r.makes / r.days);
  for (const [k, n] of sold) assert.ok(n <= 400 + 0.01, `${k}: ${n} a day is more than 20% of 2,000`);
  for (const r of plan) near(assert, r.earned - r.spent, r.total, 1);
  assert.equal((await run('farm', { key: 'T4_FARM_BURDOCK_SEED-plant' }, context(m, { islands: [isle('a', 'Martlock')] }))).plan, undefined);
  assert.equal((await run('farm', {}, context(m))).plan, undefined, 'nothing to plan without an island');
});

test('labourers: jobs a day, the yield of each island, and the silver there is', async () => {
  const m = market();
  const j = game.journals.find((x) => x.tier === 4 && x.type === 'WOOD');
  set(m, `${j.id}_FULL`, 'Martlock', { ask: 1000, vol: 1000 });
  set(m, `${j.id}_FULL`, 'Thetford', { ask: 1000, vol: 1000 });
  for (const [id] of j.loot) for (const c of ['Martlock', 'Thetford']) set(m, id, c, { avg: 300, vol: 1e5 });
  const s = { islands: [isle('a', 'Martlock', { farm: 0, labourers: 10, yield: 100 }), isle('b', 'Thetford', { farm: 0, labourers: 4 })] };
  const { rows, plan } = await run('labour', {}, context(m, s));
  assert.equal(rows.length, 1);
  const all = labour.find(pricing(m, s));
  const [low, high] = ['Martlock island', 'Thetford island'].map((n) => all.find((r) => r.where === n));
  assert.ok(high.profit > low.profit);
  assert.deepEqual([low.units, high.units], [10, 4]);
  assert.equal(rows[0].from, low.total > high.total ? 'Martlock island' : 'Thetford island');
  assert.deepEqual(plan.map((r) => [r.from, r.units]).sort(), [['Martlock island', 10], ['Thetford island', 4]]);
  const poor = await run('labour', {}, context(m, { ...s, budget: 6000 }));
  assert.equal(poor.plan.reduce((n, r) => n + r.units, 0), 6, 'six journals at 1,000');
  assert.equal(labour.find(pricing(m)).find((r) => r.where === 'Martlock').units, 1);
});

test('labourers: what they bring back only sells as fast as the markets take it', () => {
  const m = market();
  const j = game.journals.find((x) => x.tier === 4 && x.type === 'WOOD');
  const [[id, n]] = j.loot;
  const each = n * 1.5;
  set(m, `${j.id}_FULL`, 'Martlock', { ask: 1000, vol: 1e5 });
  // The best city takes what two jobs give, the next one what three give, and there is no third.
  set(m, id, 'Martlock', { avg: 300, vol: each * 2 * 5 });
  set(m, id, 'Thetford', { avg: 100, vol: each * 3 * 5 });
  const s = { islands: [isle('a', 'Martlock', { farm: 0, labourers: 9 })] };
  const row = labour.find(pricing(m, s)).find((r) => r.key === j.id);
  const best = each * 300 * 0.935 - 1000;
  const next = each * 100 * 0.935 - 1000;
  near(assert, row.profit, best, 0.5);
  assert.equal(row.units, 5, 'the sixth would bring back what nobody buys');
  near(assert, row.total, 2 * best + 3 * next, 1);
  near(assert, row.earned - row.spent, row.total);
  assert.match(row.note, /sold for less in others/);
  // Two islands share the same markets, so together they do no more than one.
  const two = { islands: [isle('a', 'Martlock', { farm: 0, labourers: 4 }), isle('b', 'Martlock', { farm: 0, labourers: 4 })] };
  const rows = labour.find(pricing(m, two));
  const planned = labour.plan(pricing(m, two), rows);
  assert.equal(planned.reduce((k, r) => k + r.units, 0), 5);
  near(assert, planned.reduce((k, r) => k + r.total, 0), 2 * best + 3 * next, 1);
});

/** Every journal of these kinds for 1,000, with `back` silver after taxes at 100% yield. */
function desk(back) {
  const m = market();
  for (const [key, silver] of Object.entries(back)) {
    const [type, tier] = key.split(' ');
    const j = game.journals.find((x) => x.type === type && x.tier === Number(tier));
    set(m, `${j.id}_FULL`, 'Martlock', { ask: 1000, vol: 1e5 });
    const n = j.loot.reduce((sum, [, x]) => sum + x, 0);
    for (const [id] of j.loot) set(m, id, 'Martlock', { avg: silver / 0.935 / n, vol: 1e7 });
  }
  return m;
}
const helper = (kind, tier, n, more) => ({ kind, tier, n, yield: 100, ...more });

test('labourers: each kind only takes its own journals, up to its own tier', async () => {
  const m = desk({ 'WOOD 4': 4000, 'WOOD 6': 9000, 'ORE 4': 3000, 'HIDE 4': 20_000 });
  const on = (crew, labourers = 0) => ({ islands: [clean({ islands: [isle('a', 'Martlock', { farm: 0, labourers, crew })] }).islands[0]] });
  const got = async (s) => (await run('labour', {}, context(m, s))).plan.map((r) => [r.id, r.units, r.crew?.name, r.crew?.tier, r.tag]).sort();
  assert.deepEqual(await got(on([helper('WOOD', 5, 3), helper('ORE', 4, 2, { yield: 120 })])), [
    ['T4_JOURNAL_ORE_FULL', 2, 'Prospector', 4, '120% yield'], ['T4_JOURNAL_WOOD_FULL', 3, 'Lumberjack', 5, '150% yield'],
  ], 'no hide, and the tier 6 journal is above the lumberjacks');
  assert.deepEqual(await got(on([helper('WOOD', 6, 3)])), [['T6_JOURNAL_WOOD_FULL', 3, 'Lumberjack', 6, '100% yield']]);
  assert.deepEqual(await got(on([helper('ORE', 4, 2)], 5)), [['T4_JOURNAL_HIDE_FULL', 3, undefined, undefined, '150% yield'], ['T4_JOURNAL_ORE_FULL', 2, 'Prospector', 4, '100% yield']], 'three without a kind get what pays best');
  assert.deepEqual(await got(on([helper('FISHING', 8, 4)])).catch(() => 'none'), 'none', 'nothing on offer for a fisherman');
  const { rows } = await run('labour', {}, context(m, on([helper('ORE', 8, 2)])));
  assert.deepEqual(rows.map((r) => r.id), ['T4_JOURNAL_ORE_FULL'], 'the list leaves out what nobody can take');
  const loses = labour.find(pricing(desk({ 'ORE 4': 300 }), on([helper('ORE', 4, 2)])))[0];
  assert.deepEqual([loses.units, loses.total === loses.profit, loses.note], [1, true, 'If you fill the journal yourself, compare with selling it full instead.'], 'a journal that loses silver says nothing about full markets');
  const beside = await run('labour', { city: 'Martlock' }, context(m, on([helper('ORE', 8, 2)])));
  assert.equal(beside.rows.length, 4, 'one labourer beside a city can be of any kind');
});

test('labourers: two tiers of one kind share a journal, each with the yield of their own', async () => {
  const m = desk({ 'WOOD 4': 4000 });
  const s = clean({ islands: [isle('a', 'Martlock', { farm: 0, crew: [helper('WOOD', 4, 3), helper('WOOD', 5, 2), helper('WOOD', 3, 4)] })] });
  const { rows: [row], plan } = await run('labour', {}, context(m, { islands: s.islands }));
  assert.deepEqual([row.units, row.places, row.tag], [5, 9, '150% yield'], 'the four of tier 3 cannot take it');
  const logs = game.journals.find((x) => x.id === 'T4_JOURNAL_WOOD').loot.reduce((n, [, x]) => n + x, 0);
  const back = logs * Math.round(4000 / 0.935 / logs) * 0.935; // Prices are whole silver.
  near(assert, row.total, 2 * (back * 1.5 - 1000) + 3 * (back - 1000), 2);
  near(assert, row.earned - row.spent, row.total, 1);
  assert.match(row.note, /150% yield. Some of yours bring back less/);
  assert.deepEqual(plan.map((r) => [r.crew.tier, r.units, Math.round(r.total / 100)]).sort(), [[4, 3, 90], [5, 2, 100]]);
  near(assert, plan.reduce((n, r) => n + r.total, 0), row.total, 2);
});

test('labourers: journals come from the cheapest city, and from the next one when that runs out', async () => {
  const m = desk({ 'WOOD 4': 4000 });
  const full = 'T4_JOURNAL_WOOD_FULL';
  set(m, full, 'Martlock', { ask: 1500, vol: 1e5 });
  set(m, full, 'Thetford', { ask: 1000, vol: 15 }); // A fifth of 15 a day is 3.
  set(m, full, 'Caerleon', { ask: 1200, vol: 10 });
  const s = { islands: clean({ islands: [isle('a', 'Martlock', { farm: 0, crew: [helper('WOOD', 4, 4), helper('WOOD', 5, 3)] })] }).islands };
  const { rows: [row], plan } = await run('labour', {}, context(m, s));
  assert.deepEqual([row.units, row.supply, row.cost], [7, 'Thetford', 1000]);
  assert.deepEqual(row.buys.map((b) => [b.city, b.amount, b.top]), [['Thetford', 3, 1000], ['Caerleon', 2, 1200], ['Martlock', 2, 1500]]);
  assert.deepEqual([row.spent, plan.reduce((n, r) => n + r.spent, 0)], [8400, 8400]);
  near(assert, row.earned - row.spent, row.total, 1);
  near(assert, plan.reduce((n, r) => n + r.total, 0), row.total, 3);
  assert.match(row.note, /cheapest journals/);
  assert.match(row.lines[0].text, /bought in Thetford/);
  const at = (r, x) => r.rows[0].buys.map((b) => b.city).join() === x;
  assert.ok(at(await run('labour', { buyWhere: 'city' }, context(m, s)), 'Martlock'));
  assert.ok(at(await run('labour', {}, context(m, { ...s, cities: ['Martlock', 'Caerleon'] })), 'Caerleon,Martlock'), 'a city that is switched off sells nothing');
  const safe = labour.find(pricing(m, s), { avoid: true })[0];
  assert.deepEqual(safe.buys.map((b) => cityIndex('Caerleon') === b.city), [false, false]);
});

test('labourers: a journal lost on the way brings nothing back', () => {
  const m = desk({ 'WOOD 4': 4000 });
  set(m, 'T4_JOURNAL_WOOD_FULL', 'Martlock', { ask: 5000, vol: 1e5 });
  set(m, 'T4_JOURNAL_WOOD_FULL', 'Caerleon', { ask: 1000, vol: 1e5 });
  const { islands: list } = clean({ islands: [isle('a', 'Martlock', { farm: 0, crew: [helper('WOOD', 4, 1)] })] });
  const [free, risky] = [0, 25].map((risk) => labour.find(pricing(m, { islands: list, risk }))[0]);
  near(assert, risky.net, free.net * 0.75, 1);
  for (const r of [free, risky]) near(assert, r.lines().reduce((n, l) => n + l.silver, 0), r.profit, 0.5);
  const silver = market();
  set(silver, 'T4_JOURNAL_MERCENARY_FULL', 'Caerleon', { ask: 100, vol: 1e5 });
  const paid = labour.find(pricing(silver, { islands: clean({ islands: [isle('a', 'Martlock', { farm: 0, crew: [helper('MERCENARY', 4, 1)] })] }).islands, risk: 25 }))[0];
  near(assert, paid.net, game.journals.find((x) => x.id === 'T4_JOURNAL_MERCENARY').silver * 0.75, 0.01);
});

test('labourers: without an island each journal is shown where it is for sale', async () => {
  const m = desk({ 'WOOD 4': 4000 });
  const { rows: [row] } = await run('labour', {}, context(m, {}));
  assert.deepEqual([row.from, row.supply, row.units], ['Martlock', undefined, 1]);
});

test('labourers: with little silver the journals that return most on it win', () => {
  const m = market();
  const [dear, cheap] = ['WOOD', 'ORE'].map((type) => game.journals.find((x) => x.tier === 4 && x.type === type));
  for (const [j, ask, back] of [[dear, 10_000, 14_000], [cheap, 1000, 4000]]) {
    set(m, `${j.id}_FULL`, 'Martlock', { ask, vol: 1e5 });
    set(m, j.loot[0][0], 'Martlock', { avg: back / 0.935 / (j.loot[0][1] * 1.5), vol: 1e7 });
  }
  const s = { budget: 10_000, islands: [isle('a', 'Martlock', { farm: 0, labourers: 8 })] };
  const p = pricing(m, s);
  assert.deepEqual(labour.plan(p, labour.find(p)).map((r) => [r.key, r.units]), [[cheap.id, 8]]);
});

test('sharing out: focus where it adds most, then the best of the rest', () => {
  const o = (ground, name, worth, boosted, extra = {}) => ({ name, ground, places: 3, worth, boosted, focus: 100, sale: name, room: 100, each: 1, ...extra });
  const got = (list, limits) => fill(list, limits).map((x) => [x.option.ground, x.option.name, x.units, x.focused]).sort();
  assert.deepEqual(got([o('a', 'x', 10, 12), o('a', 'y', 5, 40)], { focus: 250 }), [['a', 'x', 1, 0], ['a', 'y', 2, 2]]);
  assert.deepEqual(got([o('a', 'x', 10, 0), o('b', 'x', 9, 0), o('b', 'z', 1, 0)].map((x) => ({ ...x, room: x.name === 'x' ? 4 : 100 }))), [['a', 'x', 3, 0], ['b', 'x', 1, 0], ['b', 'z', 2, 0]]);
  assert.deepEqual(got([o('a', 'x', 10, 0, { room: 0.2 }), o('a', 'y', -1, 0)]), [['a', 'x', 1, 0]], 'one always fits, and nothing that loses silver');
});

test('what the islands of a city are good for', () => {
  const x = islandSummary(game, 'Martlock');
  assert.deepEqual(x.farm.map((f) => f.name).sort(), ["Cow's Milk", 'Elusive Foxglove', 'Potatoes', 'Sheaf of Wheat']);
  assert.deepEqual(x.refine, ['hide']);
  assert.ok(x.craft.includes('axe'));
  assert.equal(cityIndex('Martlock') > 0, true);
});
