// Buy equipment in a city and sell it on the Black Market, straight away or after enchanting it.
// The enchanting view uses the same search with every market as a possible buyer.
import { BLACK_MARKET, cityIndex, MINOR } from '../config.js';
import { QUALITY, buyText, place, sellLines } from '../pricing.js';
import { byCity } from './craft.js';

export const maxAgeHours = 3;

/** The enchantment levels an item can be raised to, with the materials each path takes. */
export function enchantPaths(game, id) {
  const out = [{ id, res: [] }];
  let res = [];
  for (let up = game.upgrades[id]; up; up = game.upgrades[up.to]) {
    res = [...res, ...up.res];
    out.push({ id: up.to, res });
  }
  return out;
}

/** apart: the best for every pair of cities, instead of the best of all. */
export function find(p, { enchant = true, only = false, sell = 'now', sellWhere = 'bm', apart = false } = {}) {
  const { game, m } = p;
  const caerleon = cityIndex('Caerleon');
  const rows = [];
  game.items.forEach((it, i) => {
    if (!game.gear[i]) return;
    const paths = enchant ? enchantPaths(game, it.id) : [{ id: it.id, res: [] }];
    for (const path of paths) {
      if (only && !path.res.length) continue;
      const t = game.byId.get(path.id);
      if (t === undefined) continue;
      const best = new Map();
      // Runes, souls and relics come from the same city, or from Caerleon when that is on the way.
      for (const [c, passing] of p.cities.flatMap((x) => (path.res.length && x !== caerleon ? [[x, false], [x, true]] : [[x, false]]))) {
        let extra = 0;
        const mats = [];
        for (const [rid, n] of path.res) {
          const r = game.byId.get(rid);
          const a = p.buy(r, c);
          const b = passing ? p.buy(r, caerleon) : null;
          const pick = !a ? b : !b ? a : a.cost <= b.cost ? a : b;
          if (!pick) { extra = NaN; break; }
          extra += pick.cost * n;
          mats.push({ pick, rid, n });
        }
        if (Number.isNaN(extra) || (passing && mats.every((x) => x.pick.city === c))) continue;
        for (let q = 1; q <= it.q; q++) {
          const s = m.slot(i, c, q);
          if (!p.fresh(m.askAt[s])) continue;
          const ways = p.waysToSell(t, { how: sell, where: sellWhere, city: c, q, from: c });
          const there = passing ? ways.filter((w) => w.city === BLACK_MARKET || w.city === caerleon) : ways;
          for (const [out] of byCity(there)) {
            const cost = m.ask[s] + extra;
            const profit = out.net - cost;
            if (profit <= 0) continue;
            const moved = out.city === BLACK_MARKET ? c !== caerleon : c !== out.city;
            const units = p.units({ cost, weight: it.w, vol: out.vol, moved });
            const key = apart ? `${c} ${out.city}` : '';
            const at = mats.reduce((t, x) => (x.pick.cost * x.n > MINOR * profit ? Math.min(t, x.pick.at) : t), Math.min(m.askAt[s], out.at));
            const worth = p.weigh(profit * units, at);
            if (!units || best.get(key)?.worth >= worth) continue;
            best.set(key, {
              i: t, q, from: c, to: out.city, how: out.how, cost, gross: out.price, net: out.net, profit, units,
              total: profit * units, worth, at, vol: out.vol,
              tag: path.res.length ? `Enchant from .${it.ench}` : '',
              plan: {
                needs: [{ id: it.id, city: c, q, n: 1 }, ...mats.map((x) => ({ id: x.rid, city: x.pick.city, q: 1, n: x.n }))], fixed: 0,
                sale: { id: path.id, city: out.city, q, how: out.how, n: 1, net: out.net, price: out.price, safe: out.safe },
                // Buy orders say themselves how many they take, so only weight counts there.
                cap: p.cap({ weight: it.w, moved, vol: out.how === 'now' ? Infinity : out.vol }),
              },
              hauls: [{ from: c, to: out.city, kg: it.w }],
              buyPrice: m.ask[s], out, mats, source: i,
            });
          }
        }
      }
      for (const row of best.values()) {
        row.lines = (actual) => [
          { text: `1 × ${it.name}, ${QUALITY[row.q]}, bought in ${place(row.from)}`, silver: -(actual?.paid[0] ?? row.buyPrice), ref: p.ref({ side: 'ask', city: row.from, q: row.q, price: row.buyPrice }, i) },
          ...row.mats.map((x, k) => ({ text: buyText(x.pick, game.items[game.byId.get(x.rid)].name, x.n), silver: -(actual?.paid[k + 1] ?? x.pick.cost) * x.n, ref: p.ref(x.pick, game.byId.get(x.rid)) })),
          ...sellLines(p, row.out, t, `${game.items[t].name}, ${QUALITY[row.q]}`, 1, actual?.price),
        ];
        rows.push(row);
      }
    }
  });
  return rows;
}
