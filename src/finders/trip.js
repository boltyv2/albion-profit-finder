// One journey with a full mount: which cities to visit, what to buy in each and where on the way to sell it.
import { BLACK_MARKET, CAERLEON, CITIES } from '../config.js';
import { Pricing } from '../pricing.js';
import { roadTime } from '../road.js';
import { judge } from './index.js';
import { fit, Taken } from './shared.js';
import { offer } from './trade.js';

const KEEP = 45; // Goods looked at for each pair of cities.
const ROUTES = 14; // Routes that are checked against the order book.
const SHOWN = 5;
const MOST = 15; // Different goods on one trip.
const WORTH = 0.01; // Goods that earn a smaller part of the trip than this are left behind.

export function readTrip(q) {
  const number = (k, fallback, lo, hi) => (q[k] !== undefined && q[k] !== '' && Number.isFinite(Number(q[k])) ? Math.min(hi, Math.max(lo, Number(q[k]))) : fallback);
  return {
    start: CITIES.indexOf(q.start) > 0 ? CITIES.indexOf(q.start) : null, stops: number('stops', 2, 1, 3), sell: ['now', 'order'].includes(q.sell) ? q.sell : 'any',
    taxed: q.tax !== '0', avoid: q.avoid === '1', gear: number('gear', 0, 0, 1e10), maxAgeHours: number('age', 12, 0.25, 168),
  };
}

/** Every order of cities to visit that is asked for. */
function routes(cities, { start, stops }) {
  const out = [];
  const go = (route) => {
    if (route.length > 1) out.push(route);
    if (route.length <= stops) for (const c of cities) if (!route.includes(c)) go([...route, c]);
  };
  for (const c of start === null ? cities : cities.filter((x) => x === start)) go([c]);
  return out;
}

/** The best goods from each city to each other one, before anything is lost on the way: by total and by what a kilo earns. */
function goods(p, cities, sell) {
  const pairs = new Map(cities.flatMap((a) => cities.filter((b) => b !== a).map((b) => [`${a} ${b}`, []])));
  p.game.items.forEach((it, i) => {
    if (p.hides(i)) return;
    for (let q = 1; q <= it.q; q++) {
      const buys = cities.map((c) => [c, p.buy(i, c, 'now', q)]).filter(([, b]) => b && b.how !== 'npc');
      if (!buys.length) continue;
      const sales = cities.map((c) => {
        const ways = [c, ...(c === CAERLEON && p.game.gear[i] ? [BLACK_MARKET] : [])]
          .flatMap((x) => [sell === 'order' ? null : p.sellNow(i, x, q), sell === 'now' || x === BLACK_MARKET ? null : p.sellOrder(i, x, q)]).filter(Boolean);
        return [c, ways.sort((x, y) => y.net - x.net)[0]];
      }).filter(([, w]) => w);
      for (const [a, b] of buys) {
        for (const [c, w] of sales) {
          const profit = w.net - b.cost;
          if (a === c || profit <= 0) continue;
          const units = p.units({ cost: b.cost, weight: it.w, vol: w.vol, moved: true });
          if (units) pairs.get(`${a} ${c}`).push({ i, q, from: a, to: w.city, stop: c, how: w.how, cost: b.cost, net: w.net, profit, units, w: it.w, id: it.id, at: Math.min(b.at, w.at) });
        }
      }
    }
  });
  for (const [k, list] of pairs) {
    const by = (of) => [...list].sort((x, y) => p.weigh(of(y), y.at) - p.weigh(of(x), x.at)).slice(0, KEEP);
    pairs.set(k, [...new Set([...by((x) => x.profit * x.units), ...by((x) => x.profit / x.w)])]);
  }
  return pairs;
}

/** What part of the goods arrives when every stretch of the way can go wrong. */
const arrives = (p, route, a, b) => { let safe = 1; for (let k = a; k < b; k++) safe *= p.safe(route[k], route[k + 1]); return safe; };

/**
 * Loads the mount for one route. Goods take room from where they are bought to where they are sold, and all of them share the silver.
 * `weigh` says how much room counts against silver when two goods compete. `load` gives { units, total, spent } for one of the goods.
 */
function pack(p, route, pairs, weigh, load) {
  const legs = route.length - 1;
  const left = Array(legs).fill(p.s.carry);
  let silver = p.s.budget;
  const list = [];
  for (let a = 0; a < legs; a++) {
    for (let b = a + 1; b <= legs; b++) {
      const safe = arrives(p, route, a, b);
      for (const x of pairs.get(`${route[a]} ${route[b]}`) || []) {
        const profit = x.net * safe - x.cost;
        if (profit > 0) list.push({ x, a, b, safe, score: p.weigh(profit, x.at) / (weigh * x.w * (b - a) / (p.s.carry * legs) + (1 - weigh) * x.cost / Math.max(1, p.s.budget) + 1e-9) });
      }
    }
  }
  list.sort((x, y) => y.score - x.score);
  const seen = new Set();
  const out = [];
  for (const { x, a, b, safe } of list) {
    if (seen.has(x.id + x.q)) continue; // Each thing once: the same listings and buyers would be counted twice.
    const room = Math.min(...left.slice(a, b));
    const got = load(x, safe, { silver, most: Math.floor(room / x.w + 1e-9) });
    if (!got || !(got.total > 0) || got.total < WORTH * out.reduce((s, x) => s + x.total, 0)) continue;
    seen.add(x.id + x.q);
    for (let k = a; k < b; k++) left[k] -= got.units * x.w;
    silver -= got.spent;
    out.push({ ...got, a, b });
    if (out.length >= MOST) break;
  }
  return { route, goods: out, total: out.reduce((s, x) => s + x.total, 0), worth: out.reduce((s, x) => s + p.weigh(x.total, x.at), 0), spent: p.s.budget - silver, loads: left.map((x) => p.s.carry - x) };
}

/**
 * The best journeys. `ready(ids)` fetches the order books and says whether they came in time.
 * @returns {{trips: object[], pending: number, looked: number}} each trip with its route, its goods as results, the weight on every stretch
 */
export async function find({ game, market, settings, books, now }, q, ready = async () => true) {
  const p = new Pricing(game, market, settings, { maxAgeHours: q.maxAgeHours, now, taxed: q.taxed });
  const cities = p.cities.filter((c) => !q.avoid || c !== CAERLEON);
  const all = routes(cities, q);
  const pairs = goods(p, cities, q.sell);
  // What is lost with the player: their gear and mount, on every trip that goes wrong.
  const toll = (route) => (1 - arrives(p, route, 0, route.length - 1)) * q.gear;
  const guess = (x, safe, { silver, most }) => {
    const units = Math.min(x.units, most, Math.floor(silver / x.cost));
    return units >= 1 ? { units, total: (x.net * safe - x.cost) * units, spent: x.cost * units, at: x.at, x } : null;
  };
  const best = (route, load, weighs = [0.5]) => weighs.map((w) => pack(p, route, pairs, w, load)).sort((a, b) => b.worth - a.worth)[0];
  const top = all.map((r) => best(r, guess, [0.2, 0.8])).filter((t) => t.total - toll(t.route) > 0).sort((a, b) => b.worth - toll(b.route) - a.worth + toll(a.route)).slice(0, ROUTES);

  const rows = new Map();
  const rowOf = (x, safe) => {
    const key = `${x.i} ${x.q} ${x.from} ${x.to} ${x.how} ${safe}`;
    if (!rows.has(key)) {
      const row = offer(p, x.i, x.q, x.from, x.to, { sell: x.how, safe });
      rows.set(key, row && { ...row, units: x.units, stop: x.stop });
    }
    return rows.get(key);
  };
  const ids = new Set();
  for (const { route } of top) {
    for (let a = 0; a < route.length; a++) for (let b = a + 1; b < route.length; b++) for (const x of pairs.get(`${route[a]} ${route[b]}`)) ids.add(x.id);
  }
  const inTime = !books || await ready([...ids]);
  const trips = top.map(({ route }) => {
    const candidates = [0.15, 0.4, 0.65, 0.9].map((w) => {
      const taken = new Taken(books || { has: () => false });
      return pack(p, route, pairs, w, (x, safe, limits) => {
        const row = rowOf(x, safe);
        const got = row && fit(p, taken, row, limits);
        if (got) taken.take(got);
        return got;
      });
    });
    const t = candidates.sort((a, b) => b.worth - a.worth)[0];
    return { ...t, toll: toll(route), total: t.total - toll(route), worth: t.worth - toll(route) };
  }).filter((t) => t.total > 0 && t.goods.length).sort((a, b) => b.worth - a.worth);
  // A longer way round that sells the same goods is not another idea.
  const seen = new Set();
  const shown = trips.filter((t) => { const k = t.goods.map((g) => `${g.i} ${g.q} ${g.from} ${g.to}`).sort().join(); return !seen.has(k) && seen.add(k); }).slice(0, SHOWN);
  for (const t of shown) {
    for (const g of t.goods) { judge(p, g); g.roi = g.spent > 0 ? g.total / g.spent : 0; }
    t.unsure = t.goods.filter((g) => !g.fresh || g.unchecked).reduce((s, g) => s + g.total, 0);
    t.minutes = roadTime(p.s, t.route) + t.goods.length * p.s.timeDeal;
  }
  return { p, trips: shown, pending: inTime ? 0 : shown.reduce((n, t) => n + t.goods.filter((g) => g.unchecked).length, 0), looked: all.length };
}
