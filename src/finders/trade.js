// Buy in one city and sell in another, or relist in the same one.
import { QUALITY, buyText, sellLines } from '../pricing.js';

export const maxAgeHours = 12;

/**
 * Buying one item in one city and selling it in another, or relisting it in the same, whatever the profit. Null when it cannot be done.
 * `safe` is how much arrives on average, when the way there is not the straight one.
 */
export function offer(p, i, q, from, to, { buy = 'now', sell = 'order', safe = p.safe(from, to) } = {}) {
  const it = p.game.items[i];
  const b = p.buy(i, from, buy, q);
  if (!b || b.how === 'npc') return null;
  const same = from === to;
  if (same && sell === 'now') return null;
  let out = sell === 'now' ? p.sellNow(i, to, q) : p.sellOrder(i, to, q);
  if (!out) return null;
  // Buying the cheapest listing removes it, so what is left to beat is the usual price.
  if (same && b.how === 'now' && !out.own) {
    const price = Math.floor(p.typical(p.m.slot(i, to, q)));
    out = { ...out, price, net: price * (1 - p.tax - p.setup) };
  }
  if (safe < 1) out = { ...out, net: out.net * safe, safe };
  const vol = b.how === 'order' ? Math.min(b.vol, out.vol) : out.vol;
  const name = it.q > 1 ? `${it.name}, ${QUALITY[q]}` : it.name;
  return {
    i, q, from, to, how: sell, cost: b.cost, gross: out.price, net: out.net, profit: out.net - b.cost, vol, at: Math.min(b.at, out.at),
    tag: same ? (b.how === 'order' ? 'Buy and sell orders' : 'Relist') : '', hauls: [{ from, to, kg: it.w }],
    orders: b.how === 'order' ? [{ id: it.id, city: from, n: 1, each: b.cost }] : undefined,
    plan: {
      needs: b.how === 'now' ? [{ id: it.id, city: from, q, n: 1 }] : [], fixed: b.how === 'now' ? 0 : b.cost,
      sale: { id: it.id, city: to, q, how: sell, n: 1, net: out.net, price: out.price, safe: out.safe, relist: same && b.how === 'now' && !out.own },
      cap: p.cap({ weight: it.w, moved: !same, vol: sell === 'now' && b.how === 'now' ? Infinity : vol }),
    },
    lines: (actual) => [
      { text: buyText(b, name, 1), silver: -(actual?.paid[0] ?? b.price), ref: p.ref(b, i) },
      ...(b.how === 'order' ? [{ text: 'Setup fee for the buy order', silver: -(b.cost - b.price) }] : []),
      ...sellLines(p, out, i, name, 1, actual?.price),
    ],
  };
}

/** apart: every pair of cities that pays, instead of the best one for each item. */
export function find(p, { buy = 'now', sell = 'order', route = 'any', apart = false } = {}) {
  const { game } = p;
  const rows = [];
  game.items.forEach((it, i) => {
    for (let q = 1; q <= it.q; q++) {
      let best = null;
      for (const from of p.cities) {
        if (!p.buy(i, from, buy, q)) continue;
        for (const to of p.cities) {
          const same = from === to;
          if ((route === 'same' && !same) || (route === 'travel' && same)) continue;
          const row = offer(p, i, q, from, to, { buy, sell });
          if (!row || row.profit <= 0) continue;
          const units = p.units({ cost: row.cost, weight: it.w, vol: row.vol, moved: !same });
          if (!units) continue;
          const total = row.profit * units;
          if (apart) rows.push({ ...row, units, total });
          else if (!best || p.weigh(best.total, best.at) < p.weigh(total, row.at)) best = { ...row, units, total };
        }
      }
      if (best) rows.push(best);
    }
  });
  return rows;
}
