// A whole day on one route: where to ride, and what to buy, make and sell at every stop, with the silver, the focus and the
// room on the mount there is. Everything the other pages find competes for the same listings and buyers.
import { CITIES, FRESH_HOURS } from '../config.js';
import { booksFor } from '../depth.js';
import { Pricing } from '../pricing.js';
import { lawless, loadsOf, pathOf, roadTime } from '../road.js';
import * as craft from './craft.js';
import * as farm from './farm.js';
import * as flips from './flips.js';
import { judge, oldPrices } from './index.js';
import * as labour from './labour.js';
import { fit, Taken } from './shared.js';
import * as trade from './trade.js';
import * as transmute from './transmute.js';

const KEEP = 7; // Results of each kind looked at for each way from city to city, by total, by return and by what focus gives.
const STEPS = 12;
const WORTH = 0.01; // A step that earns a smaller part of the day than this is not worth the trouble.
const RIDE = 0.015; // Neither is a ride that adds less than this.
const MOST_RIDES = 8;
const LOOKS = 12; // Old prices to look at first, and the most of them in one city.
const LOOKS_IN = 4;
const PROMISING = 0.05; // A deal outside the plan has to be worth this part of it before its prices are worth a look.
const WAYS_ON = 120; // Routes that are followed one ride further.
const ROUTES = 20; // Routes that are checked against the order book.
const IN_REACH = 250; // Results that take part in filling a route. A day has far fewer steps, so the rest never gets its turn.
// How much each limit counts when two results compete. The best of these is taken, since what runs out first differs from day to day:
// the silver, the focus, the room on the mount, or, in the last two, the number of steps.
const MIXES = [{ silver: 1, focus: 0, room: 0.2 }, { silver: 1, focus: 0.05, room: 0.05 }, { silver: 1, focus: 1, room: 0.5 }, { silver: 1, focus: 0.3, room: 0.2 }, { silver: 0.4, focus: 1, room: 1 }, { silver: 0.1, focus: 0.3, room: 1 },
  { silver: 0.2, focus: 0.1, room: 0.1 }, { silver: 0.05, focus: 0.05, room: 0.05 }];
const GLANCES = [MIXES[1], MIXES[3], MIXES[4]]; // The ones a route is judged by before the order books are in.

export function readDay(q) {
  const trips = Number(q.trips);
  return {
    trips: q.trips !== undefined && q.trips !== '' && Number.isFinite(trips) ? Math.min(MOST_RIDES, Math.max(0, Math.round(trips))) : 3,
    start: CITIES.indexOf(q.start) > 0 ? CITIES.indexOf(q.start) : null, sell: ['now', 'order'].includes(q.sell) ? q.sell : 'any',
    avoid: q.avoid === '1', focus: q.focus !== '0', taxed: q.tax !== '0', going: q.going !== '0', maxAgeHours: 12,
  };
}

/** Lets other requests in between. */
const rest = () => new Promise((r) => { setImmediate(r); });

/** Everything there is to do, each as a result of the page it comes from, with the places it takes you to in `path`. */
async function candidates(p, q, learned) {
  const s = p.s;
  const { sell } = q;
  const out = [];
  const put = (r, view, query, more) => {
    const path = pathOf(r);
    if (r.total > 0 && !p.hides(r.i) && !(q.avoid && path.some(lawless))) out.push({ ...r, view, query, trust: learned[view]?.factor ?? 1, path, loads: loadsOf(r, path), thing: `${r.i}`, ...more });
  };
  /** The best for every way from place to place. */
  const add = (view, rows, query = {}) => {
    const ways = new Map();
    for (const r of rows) {
      if (!(r.total > 0) || (r.how === 'order' && r.vol < 1)) continue;
      const key = `${r.supply} ${r.from >= 0 ? r.from : r.where} ${r.to}`;
      if (!ways.has(key)) ways.set(key, []);
      ways.get(key).push(r);
    }
    for (const list of ways.values()) {
      const by = (of) => [...list].sort((a, b) => p.weigh(of(b), b.at) - p.weigh(of(a), a.at)).slice(0, KEEP);
      for (const r of new Set([...by((x) => x.total), ...by((x) => x.profit / Math.max(1, x.cost)), ...(query.focus ? by((x) => x.perFocus || 0) : [])])) put(r, view, query);
    }
  };
  for (const [view, groups] of [['refine', ['refining']], ['craft', ['gear', 'mounts', 'other']], ['food', ['food']]]) {
    add(view, craft.find(p, { groups, sell, apart: true }));
    await rest();
    if (q.focus && s.focusPerDay > 0) add(view, craft.find(p, { groups, sell, focus: true, apart: true }), { focus: '1' });
    await rest();
  }
  add('flips', flips.find(p, { enchant: false, sell: 'now', apart: true }));
  add('enchant', flips.find(p, { only: true, sell, sellWhere: 'any', apart: true }));
  await rest();
  add('trade', trade.find(p, { sell: 'now', route: 'travel', apart: true }), { sell: 'now' });
  if (sell !== 'now') {
    add('trade', trade.find(p, { sell: 'order', route: 'travel', apart: true }));
    add('trade', trade.find(p, { sell: 'order', route: 'same', apart: true }), { route: 'same' });
  }
  add('transmute', transmute.find(p, { sell, apart: true }));
  await rest();
  if (s.islands.length) {
    // Journals can come from any city on the way. Those from the island's own city are there for the labourers nothing better is brought for.
    const work = (buyWhere) => labour.plan(p, labour.find(p, { sell, buyWhere, avoid: q.avoid }));
    const mine = (view, r, thing, more) => { if (r.ground.mine) put(r, view, {}, { fixed: true, thing: `${view} ${r.ground.id} ${thing}`, ...more }); };
    for (const r of farm.plan(p, farm.find(p, { sell }))) mine('farm', r, r.i);
    for (const [rows, instead] of [[work('any'), false], [work('city'), true]]) {
      for (const r of rows) mine('labour', r, `${r.crew.id} ${r.i} ${r.b.city}`, { hands: `${r.ground.id} ${r.crew.id}`, instead });
    }
  }
  return out;
}

/**
 * Where on a route the places of a path fall, as close together as they can be, or null when they do not come by in that order.
 * Goods are not taken through a full-loot zone they don't have to be in when the player counts on losing some there.
 */
export function placeOn(route, path, risk = 0) {
  let best = null;
  const go = (k, at) => {
    if (k === path.length) { if (!best || at.at(-1) - at[0] < best.at(-1) - best[0]) best = at; return; }
    for (let i = k ? at.at(-1) + 1 : 0; i < route.length; i++) {
      if (route[i] === path[k]) go(k + 1, [...at, i]);
      else if (k && risk && lawless(route[i])) return;
    }
  };
  go(0, []);
  return best;
}

/** What is left of the silver, the focus and the room on every ride while a route fills up. */
class Room {
  constructor(p, route) {
    this.silver = p.s.budget;
    this.focus = p.s.focusPerDay;
    this.left = Array(Math.max(0, route.length - 1)).fill(p.s.carry);
    this.hands = new Map(); // How many of each kind of labourer have a journal.
  }

  /** How many of a result still fit. `at` says where on the route its places are. */
  most(x, at) {
    let n = x.focusCost && !x.fixed ? Math.floor(this.focus / x.focusCost + 1e-9) : Infinity;
    x.loads.forEach((kg, k) => { if (kg > 0) for (let i = at[k]; i < at[k + 1]; i++) n = Math.min(n, Math.floor(this.left[i] / kg + 1e-9)); });
    if (x.hands) n = Math.min(n, x.crew.n - (this.hands.get(x.hands) || 0));
    return n;
  }

  take(x, at, units, spent) {
    this.silver -= spent;
    if (!x.fixed) this.focus -= (x.focusCost || 0) * units;
    x.loads.forEach((kg, k) => { for (let i = at[k]; i < at[k + 1]; i++) this.left[i] -= kg * units; });
    if (x.hands) this.hands.set(x.hands, (this.hands.get(x.hands) || 0) + units);
  }
}

/** What a result counts for against the others: old prices count for less, and so does a page that promised too much before. */
const value = (p, r) => p.weigh(r.total, r.at) * r.trust;
/** How much of the limits it takes. */
const use = (p, mix, r, spent, units) => mix.silver * spent / Math.max(1, p.s.budget) + (r.fixed ? 0 : mix.focus * (r.focusCost || 0) * units / Math.max(1, p.s.focusPerDay))
  + mix.room * r.loads.reduce((s, kg) => s + kg, 0) * units / p.s.carry + 0.02;

/** A quick look at what a route is good for, going by the lowest prices alone. `list` has the best results first, and `spots` where the places of each way fall. */
function guess(p, route, list, spots) {
  const room = new Room(p, route);
  const used = new Set();
  let worth = 0;
  for (const x of list) {
    const at = spots[x.way];
    if (!at || used.has(x.thing)) continue;
    const n = Math.min(x.units, room.most(x, at), Math.floor(room.silver / (x.spentEach || 1e-9)));
    if (n < (x.fixed && !x.hands ? x.units : 1)) continue;
    used.add(x.thing);
    room.take(x, at, n, x.spentEach * n);
    worth += x.worthEach * n;
    if (used.size >= STEPS) break;
  }
  return worth;
}

/** Fills one route for one way of weighing the limits against each other, checked against the order books. */
function fillRoute(p, { route, rows }, taken, mix) {
  const room = new Room(p, route);
  const used = new Set();
  const given = new Map(); // How many of each journal from each city the labourers have.
  const attempt = ({ x, at }) => {
    if (!x.hands && used.has(x.thing)) return null;
    let most = room.most(x, at);
    let row = x;
    if (x.hands) {
      most = Math.min(x.units - (given.get(x.thing) || 0), most, Math.floor(room.silver / x.cost));
      if (most < 1) return null;
      if (most < x.units) row = labour.fewer(x, most);
    }
    const got = fit(p, taken, row, { silver: room.silver, most });
    return got && got.total > 0 ? { got, score: value(p, got) / use(p, mix, got, got.spent, got.units) } : null;
  };
  let queue = rows.map(({ x, at }) => ({ x, at, score: value(p, x.first) / use(p, mix, x, x.first.spent, x.first.units) })).sort((a, b) => b.score - a.score).filter(({ x }, k) => k < IN_REACH || x.hands);
  // What the island's own city has is for the labourers who are left once no better journal can be brought for them.
  const waits = (x) => x.instead && queue.some((y) => !y.x.instead && y.x.hands === x.hands);
  const steps = [];
  let worth = 0;
  while (queue.length && steps.length < STEPS) {
    // What a result can still earn only goes down as the day fills up, so the one on top is right once a fresh look leaves it there.
    let top;
    for (const y of queue) if (!(top?.score >= y.score) && !waits(y.x)) top = y;
    const now = attempt(top);
    if (!now || value(p, now.got) < WORTH * worth) { queue = queue.filter((y) => y !== top); continue; }
    if (now.score < top.score - 1e-6) { top.score = now.score; continue; }
    const { got } = now;
    const { x, at } = top;
    room.take(x, at, got.units, got.spent);
    taken.take(got);
    used.add(x.thing);
    worth += value(p, got);
    const same = x.hands ? steps.findIndex((y) => y.thing === x.thing) : -1;
    if (same >= 0) steps[same] = { ...labour.both(steps[same], got), stops: at };
    else steps.push({ ...got, stops: at });
    if (x.hands) given.set(x.thing, (given.get(x.thing) || 0) + got.units);
    queue = queue.filter((y) => y !== top);
  }
  return { route, steps, worth };
}

/** Leaves out the stops where nothing happens, and says what is carried on every ride. */
function tidy(p, { route, steps }, start) {
  const busy = new Set(steps.flatMap((x) => x.stops));
  if (start !== null && steps.length) busy.add(0);
  const kept = route.map((_, k) => k).filter((k) => busy.has(k));
  // Two stops in the same place, with only an idle one between them, are one.
  const now = [];
  const place = new Map();
  kept.forEach((k) => { if (now.at(-1) !== route[k]) now.push(route[k]); place.set(k, now.length - 1); });
  const out = steps.map((x) => ({ ...x, stops: x.stops.map((k) => place.get(k)) }));
  const kg = Array(Math.max(0, now.length - 1)).fill(0);
  for (const x of out) x.loads.forEach((one, k) => { for (let i = x.stops[k]; i < x.stops[k + 1]; i++) kg[i] += one * x.units; });
  return { route: now, steps: out, kg };
}

/**
 * The old prices that decide most: those the plan rests on, and those of deals that could be in it if they still hold.
 * Each is { ref, row, used }, with `ref` the price and `row` the deal it matters most for.
 */
function looksOf(p, steps, others, total) {
  const old = (r) => p.now - r.at > FRESH_HOURS * 60;
  const seen = new Set(steps.map((r) => r.thing));
  const rows = [
    ...steps.filter(old).map((row) => ({ row, used: true })),
    ...others.filter((r) => old(r) && r.total >= PROMISING * total && !seen.has(r.thing)).map((row) => ({ row, used: false })),
  ].sort((a, b) => b.used - a.used || b.row.total - a.row.total);
  const out = new Map();
  const inCity = new Map();
  for (const { row, used } of rows) {
    for (const ref of oldPrices(p, row)) {
      const key = `${ref.side} ${ref.i} ${ref.q} ${ref.city}`;
      if (out.has(key) || out.size >= LOOKS || (inCity.get(ref.city) || 0) >= LOOKS_IN) continue;
      out.set(key, { ref, row: judge(p, row), used });
      inCity.set(ref.city, (inCity.get(ref.city) || 0) + 1);
    }
  }
  return [...out.values()];
}

/**
 * The best day. `ready(ids)` fetches the order books and says whether they came in time. `learned` is what the log says about each page,
 * and `going` what the player has in deals that are not finished.
 */
export async function find({ game, market, settings, books, now, learned = {}, going }, q, ready = async () => true) {
  const mine = q.going ? going : null;
  const p = new Pricing(game, market, { ...settings, budget: Math.max(0, settings.budget - (mine?.silver || 0)) }, { maxAgeHours: q.maxAgeHours, now, taxed: q.taxed });
  const sales = (mine?.sales || []).filter((x) => game.byId.has(x.item));
  const none = { has: () => false };
  const limits = (x) => ({ silver: p.s.budget, most: new Room(p, [0, 0, 0, 0]).most(x, x.path.map((_, k) => k)) });

  // First by the lowest prices, to see which routes are any good.
  const bare = new Taken(none, sales);
  const list = (await candidates(p, q, learned)).filter((x) => { x.first = fit(p, bare, x, limits(x)); return x.first; });
  const ways = new Map(); // Every path there is, with its number.
  for (const x of list) {
    const key = x.path.join('>');
    if (!ways.has(key)) ways.set(key, { path: x.path, way: ways.size });
    Object.assign(x, { way: ways.get(key).way, spentEach: x.first.spent / x.first.units, worthEach: value(p, x.first) / x.first.units });
  }
  const sorted = GLANCES.map((mix) => {
    const score = new Map(list.map((x) => [x, value(p, x.first) / use(p, mix, x, x.first.spent, x.first.units)]));
    return [...list].sort((a, b) => score.get(b) - score.get(a));
  });
  const spotsOn = (route) => [...ways.values()].map(({ path }) => (path.length <= route.length ? placeOn(route, path, p.risk) : null));
  const look = (route) => { const spots = spotsOn(route); return { route, worth: Math.max(...sorted.map((x) => guess(p, route, x, spots))) * (1 - RIDE * (route.length - 1)) }; };
  const places = [...new Set(list.flatMap((x) => x.path))].filter((x) => typeof x === 'string' || p.cities.includes(x));
  let level = (q.start === null ? places.filter((x) => typeof x === 'number') : [q.start]).map((x) => look([x]));
  let routes = [...level];
  for (let k = 0; k < q.trips; k++) {
    const next = [];
    for (const { route } of level) for (const x of places) if (x !== route.at(-1)) next.push(look([...route, x]));
    level = next.sort((a, b) => b.worth - a.worth).slice(0, WAYS_ON);
    routes.push(...level);
    await rest();
  }
  routes = routes.filter((x) => x.worth > 0).sort((a, b) => b.worth - a.worth).slice(0, ROUTES)
    .map(({ route }) => { const spots = spotsOn(route); return { route, rows: list.filter((x) => spots[x.way]).map((x) => ({ x, at: spots[x.way] })) }; });

  // Then with the order books, for everything on those routes.
  const rows = new Set(routes.flatMap((x) => x.rows.map((y) => y.x)));
  const inTime = !books || await ready([...new Set([...rows].flatMap(booksFor))]);
  const taken = () => new Taken(books || none, sales);
  const fresh = taken();
  for (const x of rows) x.first = fit(p, fresh, x, limits(x));
  await rest();
  let best = { route: [], steps: [], worth: 0 };
  for (const on of routes) {
    const good = { route: on.route, rows: on.rows.filter((y) => y.x.first) };
    for (const mix of MIXES) {
      const day = fillRoute(p, good, taken(), mix);
      day.worth *= 1 - RIDE * (day.route.length - 1);
      if (day.worth > best.worth) best = day;
    }
    await rest();
  }
  const { route, steps, kg } = tidy(p, best, q.start);
  for (const r of steps) { judge(p, r); r.roi = r.spent > 0 ? r.total / r.spent : 0; }
  const sum = (some, of) => some.reduce((s, r) => s + of(r), 0);
  const checked = [...rows].map((x) => x.first).filter((r) => r && !r.unchecked && r.total > 0);
  return {
    p, steps, route, kg, looks: looksOf(p, steps, checked, sum(steps, (r) => r.total)), total: sum(steps, (r) => r.total), sure: sum(steps.filter((r) => r.fresh && !r.unchecked), (r) => r.total), expected: sum(steps, (r) => r.total * r.trust),
    silver: sum(steps, (r) => r.spent), focus: sum(steps.filter((r) => !r.fixed), (r) => (r.focusCost || 0) * r.units),
    minutes: roadTime(p.s, route) + steps.length * p.s.timeDeal, going: mine, looked: list.length, pending: inTime ? 0 : steps.filter((r) => r.unchecked).length,
  };
}
