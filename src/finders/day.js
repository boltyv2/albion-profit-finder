// A whole day: what to craft, refine and trade with the silver, the focus and the number of trips there is.
// Everything the other pages find competes for the same silver, listings, buyers and room on the mount.
import { BLACK_MARKET, CAERLEON } from '../config.js';
import { booksFor } from '../depth.js';
import { Pricing } from '../pricing.js';
import * as craft from './craft.js';
import * as farm from './farm.js';
import * as flips from './flips.js';
import * as labour from './labour.js';
import { fit, Taken } from './shared.js';
import * as trade from './trade.js';
import * as transmute from './transmute.js';

const KEEP = 40; // Results looked at from each search, by total and by what they earn for their silver.
const STEPS = 12;
const WORTH = 0.01; // A step that earns a smaller part of the day than this is not worth the walk.
// How much each limit counts when two results compete. The best of these is taken, since what runs out first differs from day to day.
const MIXES = [{ silver: 1, focus: 0, trips: 0.2 }, { silver: 1, focus: 0.05, trips: 0.05 }, { silver: 1, focus: 1, trips: 0.5 }, { silver: 1, focus: 0.3, trips: 0.2 }, { silver: 0.4, focus: 1, trips: 1 }, { silver: 1, focus: 1, trips: 0.05 }, { silver: 0.1, focus: 0.3, trips: 1 }];

export function readDay(q) {
  const trips = Number(q.trips);
  return {
    trips: q.trips !== undefined && q.trips !== '' && Number.isFinite(trips) ? Math.min(10, Math.max(0, Math.round(trips))) : 3,
    sell: ['now', 'order'].includes(q.sell) ? q.sell : 'any', avoid: q.avoid === '1', focus: q.focus !== '0', taxed: q.tax !== '0', maxAgeHours: 12,
  };
}

const place = (x) => (x === BLACK_MARKET ? CAERLEON : x); // The Black Market is no trip away from Caerleon.
/** The trips a result needs, each with the weight of one unit. */
function tripsOf(row) {
  const kg = new Map();
  for (const h of row.hauls || []) {
    const key = `${place(h.from)}>${place(h.to)}`;
    if (place(h.from) !== place(h.to)) kg.set(key, (kg.get(key) || 0) + h.kg);
  }
  return kg;
}
const lawless = (row) => row.from === -1 || [row.from, row.to].some((c) => place(c) === CAERLEON) || (row.hauls || []).some((h) => [h.from, h.to].some((c) => typeof c === 'string' || place(c) === CAERLEON));
const roundTrip = (row) => row.from === row.to || [...tripsOf(row).keys()].length === 0;

/** Lets other requests in between. Gives nothing, so it can stand in a list. */
const rest = () => new Promise((r) => { setImmediate(r, []); });

/** Everything there is to do, each as a result of the page it comes from. */
async function candidates(p, q) {
  const s = p.s;
  const top = (rows) => {
    const fine = rows.filter((r) => r.total > 0 && !(r.how === 'order' && r.vol < 1) && !(q.avoid && lawless(r) && !(roundTrip(r) && place(r.from) !== CAERLEON)));
    const by = (of) => [...fine].sort((a, b) => of(b) - of(a)).slice(0, KEEP);
    return [...new Set([...by((r) => r.total), ...by((r) => r.profit / Math.max(1, r.cost)), ...by((r) => r.perFocus || 0)])];
  };
  const add = (view, rows, query = {}) => top(rows).map((r) => ({ ...r, view, query, thing: `${r.i}` }));
  const sell = q.sell;
  const both = async (view, groups) => [
    ...add(view, craft.find(p, { groups, sell })),
    ...await rest(),
    ...(q.focus && s.focusPerDay > 0 ? add(view, craft.find(p, { groups, sell, focus: true }), { focus: '1' }) : []),
  ];
  const mine = [];
  if (s.islands.length) {
    const dig = farm.plan(p, farm.find(p, { sell }));
    const work = labour.plan(p, labour.find(p, { sell }));
    for (const [view, rows] of [['farm', dig], ['labour', work]]) {
      for (const r of rows) if (r.ground.mine && r.total > 0) mine.push({ ...r, view, query: {}, fixed: true, thing: `${view} ${r.ground.id} ${r.i}` });
    }
  }
  return [
    ...await both('refine', ['refining']), ...await rest(), ...await both('craft', ['gear', 'mounts', 'other']), ...await rest(), ...await both('food', ['food']), ...await rest(),
    ...add('flips', flips.find(p, { enchant: false, sell: 'now' })), ...add('enchant', flips.find(p, { only: true, sell, sellWhere: 'any' })), ...await rest(),
    ...(sell === 'now' ? add('trade', trade.find(p, { sell: 'now', route: 'travel' }), { sell: 'now' })
      : [...add('trade', trade.find(p, { sell: 'order', route: 'travel' })), ...add('trade', trade.find(p, { sell: 'now', route: 'travel' }), { sell: 'now' }), ...add('trade', trade.find(p, { sell: 'order', route: 'same' }), { route: 'same' })]),
    ...add('transmute', transmute.find(p, { sell })), ...mine,
  ];
}

/** Fills the day for one way of weighing the limits against each other. */
function fillDay(p, list, books, mix, q) {
  const taken = new Taken(books);
  let silver = p.s.budget;
  let focus = p.s.focusPerDay;
  let trips = q.trips;
  const open = new Map(); // The trips that are made, with the weight that still fits.
  const used = new Set();
  const attempt = (row) => {
    if (used.has(row.thing)) return null;
    const needs = tripsOf(row);
    let most = row.focusCost && !row.fixed ? Math.floor(focus / row.focusCost + 1e-9) : Infinity;
    let fresh = 0;
    for (const [key, kg] of needs) {
      if (!open.has(key)) fresh++;
      if (kg > 0) most = Math.min(most, Math.floor((open.get(key) ?? p.s.carry) / kg + 1e-9));
    }
    if (fresh > trips) return null;
    const got = fit(p, taken, row, { silver, most });
    if (!got || !(got.total > 0)) return null;
    const use = mix.silver * got.spent / Math.max(1, p.s.budget) + mix.focus * (row.fixed ? 0 : (row.focusCost || 0) * got.units / Math.max(1, p.s.focusPerDay)) + mix.trips * fresh / Math.max(1, q.trips);
    return { got, needs, score: got.total / (use + 0.02) };
  };
  let queue = list.map((row) => ({ row, score: Infinity }));
  const steps = [];
  let total = 0;
  while (queue.length && steps.length < STEPS) {
    // What a result can still earn only goes down as the day fills up, so the one on top is right once a fresh look leaves it there.
    let top = queue[0];
    for (const x of queue) if (x.score > top.score) top = x;
    const now = attempt(top.row);
    if (!now || now.got.total < WORTH * total) { queue = queue.filter((x) => x !== top); continue; }
    if (now.score < top.score - 1e-6) { top.score = now.score; continue; }
    const { got, needs } = now;
    for (const [key, kg] of needs) {
      if (!open.has(key)) { open.set(key, p.s.carry); trips--; }
      open.set(key, open.get(key) - kg * got.units);
    }
    silver -= got.spent;
    if (!got.fixed) focus -= (got.focusCost || 0) * got.units;
    taken.take(got);
    used.add(got.thing);
    total += got.total;
    steps.push({ ...got, spent: got.spent ?? got.cost * got.units });
    queue = queue.filter((x) => x !== top);
  }
  return {
    steps, total, silver: p.s.budget - silver, focus: p.s.focusPerDay - focus,
    trips: [...open].map(([key, left]) => { const [from, to] = key.split('>').map((x) => (/^\d+$/.test(x) ? Number(x) : x)); return { from, to, kg: p.s.carry - left }; }),
  };
}

/** The best day. `ready(ids)` fetches the order books and says whether they came in time. */
export async function find({ game, market, settings, books, now }, q, ready = async () => true) {
  const p = new Pricing(game, market, settings, { maxAgeHours: q.maxAgeHours, now, taxed: q.taxed });
  const list = await candidates(p, q);
  const inTime = !books || await ready([...new Set(list.flatMap(booksFor))]);
  const days = [];
  for (const mix of MIXES) { days.push(fillDay(p, list, books || { has: () => false }, mix, q)); await rest(); }
  const day = days.sort((a, b) => b.total - a.total)[0];
  for (const r of day.steps) { r.roi = r.spent > 0 ? r.total / r.spent : 0; r.age = p.age(r.at); }
  return { p, ...day, looked: list.length, pending: inTime ? 0 : day.steps.filter((r) => r.unchecked).length };
}
