// Handing full journals to labourers. One unit is one job, which takes 22 hours: one a day for each labourer.
import { grounds } from '../places.js';
import { lossLines, pct, place, round, saleLine, taxLines } from '../pricing.js';

export const maxAgeHours = 24;
// A tier 8 labourer cannot live a tier above the journal, so tier 8 journals stop below the maximum.
const TIER_8_YIELD = { gathering: 142.5, crafting: 117.5 };

export function yieldFor(journal, setting) {
  const cap = journal.tier === 8 ? TIER_8_YIELD[journal.crafting ? 'crafting' : 'gathering'] : 150;
  return Math.min(setting, cap) / 100;
}

/** Every journal on every island that is looked at. The caller keeps the best island for each. */
export function find(p, { buy = 'now', sell = 'any', sellWhere = 'any', city = 'any' } = {}) {
  const { game } = p;
  const rows = [];
  for (const j of game.journals) {
    const full = game.byId.get(`${j.id}_FULL`);
    const empty = game.byId.get(`${j.id}_EMPTY`);
    for (const ground of grounds(p, 'labourers', city)) {
      const c = ground.city;
      const y = yieldFor(j, ground.yield);
      const b = p.buy(full, c, buy);
      if (!b || b.cost > p.s.budget) continue;
      const goods = [];
      for (const [id, n] of [...j.loot.map(([k, m]) => [k, m * y]), [`${j.id}_EMPTY`, 1]]) {
        const i = game.byId.get(id);
        const ways = i === undefined ? [] : oneByCity(p.waysToSell(i, { how: sell, where: sellWhere, city: c, from: c }));
        if (ways.length) goods.push({ i, n, ways, out: ways[0] });
      }
      const loot = goods.filter((x) => x.i !== empty);
      if (!loot.length && !j.silver) continue;
      const net = j.silver * y + goods.reduce((s, x) => s + x.out.net * x.n, 0);
      const row = {
        i: full, q: 1, from: c, where: ground.name, flag: ground.flag, ground, to: -1, how: sell, cost: b.cost, gross: net, net, profit: net - b.cost,
        at: Math.min(b.at, ...loot.map((x) => x.out.at)), vol: b.vol, key: j.id, tag: `${pct(y)} yield`, goods, sure: j.silver * y - b.cost,
        lines: () => [
          { text: `1 × ${game.items[full].name}, ${b.how === 'now' ? 'bought' : 'by buy order'} in ${place(c)}`, silver: -b.cost, ref: p.ref(b, full) },
          ...(j.silver ? [{ text: 'Silver from the labourer', silver: j.silver * y }] : []),
          ...goods.map((x) => ({ ...saleLine(p, x.out, x.i, game.items[x.i].name, x.n), ...(x.i === empty ? {} : { note: `${Math.round(x.out.price).toLocaleString('en-US')} each` }) })),
          ...[taxLines, lossLines].flatMap((of) => of(p, goods.map((x) => ({ how: x.out.how, silver: x.out.price * x.n, safe: x.out.safe })))),
        ],
      };
      const [got] = ground.mine && row.profit > 0 ? hire(p, [row]) : [{ units: 1, total: row.profit }];
      rows.push(sized(row, got, [
        'If you fill the journal yourself, compare with selling it full instead.',
        ground.mine && row.profit > 0 && got.units < ground.places ? `${ground.name} has ${ground.places} labourers. More than ${got.units} on this journal does not pay, or takes more silver or more journals than there are.` : '',
        got.total < row.profit * got.units - 1 ? 'The best cities can\'t take all of what comes back, so part of it is sold for less in others.' : '',
      ]));
    }
  }
  return rows;
}

/** The best way to sell in each city, best city first. */
function oneByCity(ways) {
  const seen = new Set();
  return ways.filter((w) => !seen.has(w.city) && seen.add(w.city));
}

const sized = (row, { units, total }, notes = []) => ({ ...row, units, total, spent: row.cost * units, earned: total + row.cost * units, note: notes.filter(Boolean).join(' ') });

/**
 * Gives labourers a journal one by one, always the one that adds most. Everything they bring back goes to the best city
 * until that has taken its share of the day, then to the next; what no city takes is worth nothing.
 * `per` says what "most" is: silver for each labourer, or for each silver spent.
 */
function hire(p, rows, per = () => 1) {
  const share = p.s.marketShare / 100;
  const left = new Map(rows.map((r) => [r.ground.id, r.ground.places]));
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
  const journals = (r) => `${r.i} ${r.from}`;
  const open = (r) => left.get(r.ground.id) > 0 && r.cost <= budget && (bought.get(journals(r)) || 0) < Math.max(1, Math.floor(r.vol * share));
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
    left.set(top.r.ground.id, left.get(top.r.ground.id) - 1);
    bought.set(journals(top.r), (bought.get(journals(top.r)) || 0) + 1);
    budget -= top.r.cost;
  }
  return done.filter((x) => x.units);
}

/** Which journals to hand to every labourer. When silver is what runs out, going by the return on it can give more. */
export function plan(p, rows) {
  const mine = rows.filter((r) => r.ground.mine && r.profit > 0);
  const sum = (list) => list.reduce((s, x) => s + x.total, 0);
  const [best] = [hire(p, mine), hire(p, mine, (r) => 1 / r.cost)].sort((a, b) => sum(b) - sum(a));
  return best.map((x) => sized(x.r, x));
}
