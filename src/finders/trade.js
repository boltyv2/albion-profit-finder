// Buy in one city and sell in another, or relist in the same one.
import { QUALITY, buyText, sellLines } from '../pricing.js';

export const maxAgeHours = 12;

export function find(p, { buy = 'now', sell = 'order', route = 'any' } = {}) {
  const { game } = p;
  const rows = [];
  game.items.forEach((it, i) => {
    for (let q = 1; q <= it.q; q++) {
      let best = null;
      for (const from of p.cities) {
        const b = p.buy(i, from, buy, q);
        if (!b || b.how === 'npc') continue;
        for (const to of p.cities) {
          const same = from === to;
          if ((route === 'same' && !same) || (route === 'travel' && same)) continue;
          let out = sell === 'now' ? p.sellNow(i, to, q) : p.sellOrder(i, to, q);
          if (!out) continue;
          if (same) {
            if (sell === 'now') continue;
            // Buying the cheapest listing removes it, so what is left to beat is the usual price.
            if (b.how === 'now' && !out.own) {
              const price = Math.floor(p.typical(p.m.slot(i, to, q)));
              out = { ...out, price, net: price * (1 - p.tax - p.setup) };
            }
          }
          const profit = out.net - b.cost;
          if (profit <= 0) continue;
          const vol = b.how === 'order' ? Math.min(b.vol, out.vol) : out.vol;
          const units = p.units({ cost: b.cost, weight: it.w, vol, moved: !same });
          if (!units || (best && best.total >= profit * units)) continue;
          best = {
            i, q, from, to, how: sell, cost: b.cost, gross: out.price, net: out.net, profit, units, total: profit * units,
            at: Math.min(b.at, out.at), vol, tag: same ? (b.how === 'order' ? 'Buy and sell orders' : 'Relist') : '',
            plan: {
              needs: b.how === 'now' ? [{ id: it.id, city: from, q, n: 1 }] : [], fixed: b.how === 'now' ? 0 : b.cost,
              sale: { id: it.id, city: to, q, how: sell, n: 1, net: out.net, price: out.price, relist: same && b.how === 'now' && !out.own },
              cap: p.cap({ weight: it.w, moved: !same, vol: sell === 'now' && b.how === 'now' ? Infinity : vol }),
            },
            b, out,
          };
        }
      }
      if (best) {
        const name = it.q > 1 ? `${it.name}, ${QUALITY[q]}` : it.name;
        best.lines = (actual) => [
          { text: buyText(best.b, name, 1), silver: -(actual?.paid[0] ?? best.b.price), ref: p.ref(best.b, i) },
          ...(best.b.how === 'order' ? [{ text: 'Setup fee for the buy order', silver: -(best.b.cost - best.b.price) }] : []),
          ...sellLines(p, best.out, i, name, 1, actual?.price),
        ];
        rows.push(best);
      }
    }
  });
  return rows;
}
