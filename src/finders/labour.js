// Handing full journals to labourers. One unit is one job, which takes 22 hours: one a day for each labourer.
import { grounds } from '../places.js';
import { CITIES } from '../config.js';
import { isRisky, lossLines, pct, place, round, saleLine, taxLines } from '../pricing.js';

export const maxAgeHours = 24;
// A tier 8 labourer cannot live a tier above the journal, so tier 8 journals stop below the maximum.
const TIER_8_YIELD = { gathering: 142.5, crafting: 117.5 };

// The most a labourer brings, and how much more for each tier the journal is below theirs. Happiness counts for the tier of the journal.
const MOST = 150;
const PER_TIER = 50;

/** `setting` is what the labourer brings with a journal of their own tier. Without a tier it counts for every journal. */
export function yieldFor(journal, setting, tier = journal.tier) {
  const cap = journal.tier === 8 ? TIER_8_YIELD[journal.crafting ? 'crafting' : 'gathering'] : MOST;
  return Math.min(setting + PER_TIER * (tier - journal.tier), cap) / 100;
}

/** A labourer takes the journals of their own kind, up to their own tier. */
const takes = (crew, journal) => !crew.kind || (crew.kind === journal.type && crew.tier >= journal.tier);

/**
 * Every journal on every island that is looked at and has a labourer for it. The caller keeps the best island for each.
 * Each comes with its `parts`: one for every kind of labourer and every city the journal can come from.
 * `buyWhere` is "city" for journals from the city of the island only, and `avoid` leaves out those that have to go through full-loot zones.
 */
export function find(p, { buy = 'now', buyWhere = 'any', sell = 'any', sellWhere = 'any', city = 'any', avoid = false } = {}) {
  const { game } = p;
  const rows = [];
  const places = grounds(p, 'labourers', city);
  for (const j of game.journals) {
    const full = game.byId.get(`${j.id}_FULL`);
    const empty = game.byId.get(`${j.id}_EMPTY`);
    for (const ground of places) {
      const crews = ground.crews.filter((crew) => takes(crew, j));
      if (!crews.length) continue;
      const c = ground.city;
      const offers = (buyWhere === 'city' ? [c] : p.cities).filter((x) => !(avoid && isRisky(x, c)))
        .map((x) => p.buy(full, x, buy)).filter((b) => b && b.cost <= p.s.budget);
      const bring = new Map(); // By how many of the journals arrive.
      const parts = offers.flatMap((b) => {
        const legs = p.safe(b.city, c);
        if (!bring.has(legs)) bring.set(legs, broughtBack(p, j, { sell, sellWhere, c, legs }));
        const brings = bring.get(legs);
        if (!j.silver && !brings.some((x) => x.i !== empty)) return [];
        return crews.map((crew) => job(p, j, { full, empty, ground, crew, b, legs, sell, brings }));
      }).sort((x, y) => y.profit - x.profit);
      if (!parts.length) continue;
      const [best] = parts;
      const got = ground.mine && best.profit > 0 ? hire(p, parts.filter((r) => r.profit > 0)) : [];
      const all = got.length ? { ...sumOf(got), buys: together(got.flatMap((x) => boughtFor(x.r, x.units))) } : { units: 1, total: best.profit, spent: best.cost, buys: boughtFor(best, 1) };
      const { units, total } = all;
      const able = crews.reduce((n, crew) => n + crew.n, 0);
      rows.push({ ...sized(best, all, [
        'If you fill the journal yourself, compare with selling it full instead.',
        got.length && units < able ? `${ground.name} has ${able} labourers${able < ground.places ? ' who can take this one' : ''}. More than ${units} on this journal does not pay, or takes more silver or more journals than there are.` : '',
        got.some((x) => x.r.y !== best.y) ? `The numbers for one job are for a labourer with ${pct(best.y)} yield. Some of yours bring back less, and the total counts that.` : '',
        got.some((x) => x.r.cost > best.cost + 1) ? 'The numbers for one job are for the cheapest journals. There are not enough of those, so some come from other cities for more, and the total counts that.' : '',
        got.length && total < got.reduce((n, x) => n + x.r.profit * x.units, 0) - 1 ? 'The best cities can\'t take all of what comes back, so part of it is sold for less in others.' : '',
      ]), parts });
    }
  }
  return rows;
}

/** What a labourer brings back at 100% yield and the empty journal, each with the best way to sell it in every city. */
function broughtBack(p, j, { sell, sellWhere, c, legs }) {
  return [...j.loot, [`${j.id}_EMPTY`, 1]].flatMap(([id, n]) => {
    const i = p.game.byId.get(id);
    const ways = i === undefined ? [] : oneByCity(p.waysToSell(i, { how: sell, where: sellWhere, city: c, from: c, legs }));
    return ways.length ? [{ i, n, ways, out: ways[0] }] : [];
  });
}

/** One journal from one city, handed to one kind of labourer. `legs` is how many of a hundred journals reach the island, as a part of one. */
function job(p, j, { full, empty, ground, crew, b, legs, sell, brings }) {
  const { game } = p;
  const c = ground.city;
  const y = yieldFor(j, crew.yield, crew.tier);
  const goods = brings.map((x) => ({ ...x, n: x.i === empty ? x.n : x.n * y }));
  const pay = j.silver * y * legs;
  const net = pay + goods.reduce((sum, x) => sum + x.out.net * x.n, 0);
  return {
    i: full, id: game.items[full].id, q: 1, from: c, where: ground.name, flag: ground.flag, ground, crew, y, b, supply: b.city === c ? undefined : CITIES[b.city], to: -1, how: sell, cost: b.cost, gross: net, net, profit: net - b.cost,
    at: Math.min(b.at, ...goods.filter((x) => x.i !== empty).map((x) => x.out.at)), vol: b.vol, key: j.id, tag: `${pct(y)} yield`, goods, sure: pay - b.cost,
    hauls: b.city === c ? [] : [{ from: b.city, to: c, kg: game.items[full].w }],
    lines: () => [
      { text: `1 × ${game.items[full].name}, ${b.how === 'now' ? 'bought' : 'by buy order'} in ${place(b.city)}`, silver: -b.cost, ref: p.ref(b, full) },
      ...(j.silver ? [{ text: 'Silver from the labourer', note: legs < 1 ? 'Less what you lose of the journals on the way' : undefined, silver: pay }] : []),
      ...goods.map((x) => ({ ...saleLine(p, x.out, x.i, game.items[x.i].name, x.n), ...(x.i === empty ? {} : { note: `${Math.round(x.out.price).toLocaleString('en-US')} each` }) })),
      ...[taxLines, lossLines].flatMap((of) => of(p, goods.map((x) => ({ how: x.out.how, silver: x.out.price * x.n, safe: x.out.safe })))),
    ],
  };
}

/** The best way to sell in each city, best city first. */
function oneByCity(ways) {
  const seen = new Set();
  return ways.filter((w) => !seen.has(w.city) && seen.add(w.city));
}

/** What to buy for this many jobs. */
const boughtFor = (r, units) => [{ id: r.id, city: r.b.city, q: 1, amount: units, top: r.b.price, order: r.b.how === 'order' }];
/** One line for each city, also when several kinds of labourers get their journals there. */
function together(buys) {
  const by = new Map();
  for (const b of buys) by.set(b.city, { ...b, amount: b.amount + (by.get(b.city)?.amount || 0) });
  return [...by.values()].sort((a, b) => a.top - b.top);
}
const sumOf = (got) => got.reduce((s, x) => ({ units: s.units + x.units, total: s.total + x.total, spent: s.spent + x.r.cost * x.units }), { units: 0, total: 0, spent: 0 });
const sized = (row, { units, total, spent = row.cost * units, buys = boughtFor(row, units) }, notes = []) => ({ ...row, units, total, spent, earned: total + spent, buys, note: notes.filter(Boolean).join(' ') });
/** The same with fewer labourers. The first ones earn at least as much as the last, so this is never too much. */
export const fewer = (row, units) => sized(row, { units, total: row.total * units / row.units }, [row.note]);

/** Two helpings of the same journal as one. */
export const both = (a, b) => sized(a, { units: a.units + b.units, total: a.total + b.total }, [a.note]);

/**
 * Gives labourers a journal one by one, always the one that adds most. Everything they bring back goes to the best city
 * until that has taken its share of the day, then to the next; what no city takes is worth nothing.
 * `per` says what "most" is: silver for each labourer, or for each silver spent.
 */
function hire(p, rows, per = () => 1) {
  const share = p.s.marketShare / 100;
  const left = new Map(rows.map((r) => [r.crew, r.crew.n]));
  const sold = new Map();
  const bought = new Map();
  let budget = p.s.budget;
  const adds = (r, book) => r.goods.reduce((sum, x) => {
    let n = x.n;
    for (const w of x.ways) {
      const key = `${x.i} ${w.city}`;
      // What one job brings back always sells.
      const k = Math.min(n, Math.max(w.vol * share, w === x.out ? x.n : 0) - (sold.get(key) || 0));
      if (k <= 0) continue;
      sum += k * w.net;
      n -= k;
      if (book) sold.set(key, (sold.get(key) || 0) + k);
      if (n <= 0) break;
    }
    return sum;
  }, r.sure);
  const journals = (r) => `${r.i} ${r.b.city}`;
  const open = (r) => left.get(r.crew) > 0 && r.cost <= budget && (bought.get(journals(r)) || 0) < Math.max(1, Math.floor(r.vol * share));
  // What a journal adds only ever goes down, so the one on top is right once a fresh look leaves it there.
  let list = rows.map((r) => ({ r, worth: r.profit * per(r), units: 0, total: 0 }));
  const done = [];
  while (list.length) {
    let top = list[0];
    for (const x of list) if (x.worth > top.worth) top = x;
    const gain = open(top.r) ? adds(top.r) : 0;
    if (gain <= 0) { list = list.filter((x) => x !== top); done.push(top); continue; }
    if (gain * per(top.r) < top.worth - 1e-9) { top.worth = gain * per(top.r); continue; }
    adds(top.r, true);
    top.units++;
    top.total += gain;
    left.set(top.r.crew, left.get(top.r.crew) - 1);
    bought.set(journals(top.r), (bought.get(journals(top.r)) || 0) + 1);
    budget -= top.r.cost;
  }
  return done.filter((x) => x.units);
}

/** Which journals to hand to every labourer. When silver is what runs out, going by the return on it can give more. */
export function plan(p, rows) {
  const mine = rows.flatMap((r) => r.parts).filter((r) => r.ground.mine && r.profit > 0);
  const sum = (list) => list.reduce((s, x) => s + x.total, 0);
  const [best] = [hire(p, mine), hire(p, mine, (r) => 1 / r.cost)].sort((a, b) => sum(b) - sum(a));
  return best.map((x) => sized(x.r, x));
}
