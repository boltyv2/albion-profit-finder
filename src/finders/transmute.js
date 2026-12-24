// Turning raw resources, runes, souls and relics into higher ones for silver.
import { buyText, place, sellLines } from '../pricing.js';
import { byCity } from './craft.js';

export const maxAgeHours = 24;

/** apart: the best for every pair of cities, instead of the best of all. */
export function find(p, { buy = 'now', sell = 'any', sellWhere = 'any', city = 'any', apart = false } = {}) {
  const { game } = p;
  const recipes = game.recipes.filter((r) => r.group === 'transmute').map((r) => ({
    ...r, i: game.byId.get(r.out), src: game.byId.get(r.res[0][0]), take: r.res[0][1],
    fee: r.silver * p.s.silverFactor + (r.noFee ? 0 : Math.round(p.stationFee(r.iv, 1, r.tier))),
  })).filter((r) => r.i !== undefined && r.src !== undefined);
  const best = new Map();
  for (const c of city === 'any' ? p.cities : p.cities.filter((x) => place(x) === city)) {
    // Cheapest way to hold each item here: buy it, or make it from something already held.
    const held = new Map();
    const costOf = (i) => {
      if (!held.has(i)) {
        const b = p.buy(i, c, buy);
        held.set(i, b ? { cost: b.cost, at: b.at, b, steps: [] } : null);
      }
      return held.get(i);
    };
    const made = new Map();
    for (let pass = 0; pass < 12; pass++) {
      let changed = false;
      for (const r of recipes) {
        const from = made.get(r.src) || costOf(r.src);
        const bought = costOf(r.src);
        const use = bought && (!from || bought.cost <= from.cost) ? bought : from;
        if (!use) continue;
        const cost = use.cost * r.take + r.fee;
        const seen = made.get(r.i);
        if (!seen || cost < seen.cost - 1e-6) {
          made.set(r.i, { cost, at: use.at, b: use.b, count: (use.count || 1) * r.take, start: use.start ?? r.src, steps: [...use.steps, r] });
          changed = true;
        }
      }
      if (!changed) break;
    }
    for (const [i, x] of made) {
      const ways = p.waysToSell(i, { how: sell, where: sellWhere, city: c, from: c });
      for (const [out] of byCity(ways)) {
        const key = apart ? `${i} ${c} ${out.city}` : i;
        const profit = out.net - x.cost;
        if (profit <= 0) continue;
        const it = game.items[i];
        const units = p.units({ cost: x.cost, weight: it.w, vol: out.vol, moved: out.city !== c });
        const worth = p.weigh(profit * units, Math.min(x.at, out.at));
        if (!units || best.get(key)?.worth >= worth) continue;
        best.set(key, {
          i, q: 1, from: c, to: out.city, how: out.how, cost: x.cost, gross: out.price, net: out.net, profit, units, total: profit * units, worth,
          at: Math.min(x.at, out.at), vol: out.vol,
          plan: {
            needs: x.b.how === 'now' ? [{ id: game.items[x.start].id, city: c, q: 1, n: x.count }] : [],
            fixed: x.cost - (x.b.how === 'now' ? x.b.cost * x.count : 0),
            sale: { id: it.id, city: out.city, q: 1, how: out.how, n: 1, net: out.net, price: out.price, safe: out.safe },
            cap: p.cap({ weight: it.w, moved: out.city !== c, vol: out.how === 'now' ? Infinity : out.vol }),
          },
          hauls: [{ from: c, to: out.city, kg: it.w }],
          orders: x.b.how === 'order' ? [{ id: game.items[x.start].id, city: c, n: x.count, each: x.b.cost }] : undefined,
          tag: `From ${label(game.items[x.start])}`,
          lines: (actual) => [
            { text: buyText(x.b, game.items[x.start].name, x.count), silver: -(actual?.paid[0] ?? x.b.cost) * x.count, ref: p.ref(x.b, x.start) },
            ...x.steps.map((r) => ({ text: `Transmute to ${game.items[r.i].name} ${label(game.items[r.i])}`, silver: -r.fee })),
            ...sellLines(p, out, i, it.name, 1, actual?.price),
          ],
        });
      }
    }
  }
  return [...best.values()];
}

export const label = (it) => `${it.tier}.${it.ench}`;
