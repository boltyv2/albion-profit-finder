// Handing full journals to labourers. One unit is one job, which takes 22 hours.
import { pct, place, round, saleLine, taxLines } from '../pricing.js';

export const maxAgeHours = 24;
// A tier 8 labourer cannot live a tier above the journal, so tier 8 journals stop below the maximum.
const TIER_8_YIELD = { gathering: 142.5, crafting: 117.5 };

export function yieldFor(journal, setting) {
  const cap = journal.tier === 8 ? TIER_8_YIELD[journal.crafting ? 'crafting' : 'gathering'] : 150;
  return Math.min(setting, cap) / 100;
}

export function find(p, { buy = 'now', sell = 'any', sellWhere = 'any', city = 'any' } = {}) {
  const { game } = p;
  const rows = [];
  for (const j of game.journals) {
    const full = game.byId.get(`${j.id}_FULL`);
    const empty = game.byId.get(`${j.id}_EMPTY`);
    const y = yieldFor(j, p.s.labourYield);
    let best = null;
    for (const c of city === 'any' ? p.cities : p.cities.filter((x) => place(x) === city)) {
      const b = p.buy(full, c, buy);
      if (!b) continue;
      const back = p.bestSell(empty, { how: sell, where: sellWhere, city: c });
      let net = j.silver * y + (back?.net || 0);
      let at = b.at;
      const loot = [];
      for (const [id, n] of j.loot) {
        const i = game.byId.get(id);
        const out = i === undefined ? null : p.bestSell(i, { how: sell, where: sellWhere, city: c });
        if (!out) continue;
        loot.push({ i, n: n * y, out });
        net += out.net * n * y;
        at = Math.min(at, out.at);
      }
      if (!loot.length && !j.silver) continue;
      const profit = net - b.cost;
      if (best && best.profit >= profit) continue;
      if (b.cost > p.s.budget) continue;
      best = {
        i: full, q: 1, from: c, to: -1, how: sell, cost: b.cost, gross: net, net, profit, units: 1, total: profit, at, vol: b.vol,
        key: j.id, tag: `${pct(y)} yield`,
        lines: () => [
          { text: `1 × ${game.items[full].name}, ${b.how === 'now' ? 'bought' : 'by buy order'} in ${place(c)}`, silver: -b.cost, ref: p.ref(b, full) },
          ...(j.silver ? [{ text: 'Silver from the labourer', silver: j.silver * y }] : []),
          ...loot.map((x) => ({ ...saleLine(p, x.out, x.i, game.items[x.i].name, x.n), note: `${Math.round(x.out.price).toLocaleString('en-US')} each` })),
          ...(back ? [saleLine(p, back, empty, game.items[empty].name)] : []),
          ...taxLines(p, [...loot.map((x) => ({ how: x.out.how, silver: x.out.price * x.n })), ...(back ? [{ how: back.how, silver: back.price }] : [])]),
        ],
        note: 'If you fill the journal yourself, compare with selling it full instead.',
      };
    }
    if (best) rows.push(best);
  }
  return rows;
}
