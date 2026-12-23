// Raw resources: what a full load of each brings, with the journals that fill while gathering it. One unit is one piece.
// How long it takes to find that many is not in any data, so that is left to the player.
import { CITIES } from '../config.js';
import { round, sellLines } from '../pricing.js';

export const maxAgeHours = 24;

export function find(p, { sell = 'any', city = 'any', journals = true } = {}) {
  const { game } = p;
  const rows = [];
  for (const g of game.gather) {
    const i = game.byId.get(g.id);
    const it = game.items[i];
    const load = Math.floor(p.s.carry / it.w);
    if (load < 1) continue;
    let best = null;
    for (const out of p.waysToSell(i, city === 'any' ? { how: sell, where: 'nobm' } : { how: sell, where: 'city', city: CITIES.indexOf(city) })) {
      const journal = journals ? bestJournal(p, g, out.city, sell) : null;
      const each = out.net + (journal ? journal.n * journal.worth : 0);
      const units = p.cap({ weight: it.w, moved: true, vol: out.vol });
      if (!units || best?.total >= each * units) continue;
      const total = out.net * units + (journal ? Math.min(units * journal.n, journal.room) * journal.worth : 0);
      best = { out, journal, units, total };
    }
    if (!best) continue;
    const { out, journal, units, total } = best;
    const profit = total / units;
    const extra = journal ? Math.min(units * journal.n, journal.room) * journal.worth / units : 0;
    rows.push({
      i, q: 1, from: -1, to: out.city, how: out.how, cost: 0, gross: out.price, net: profit, profit, units, total, at: out.at, vol: out.vol, load, perKg: profit / it.w,
      group: g.what, fame: g.fame, tag: '', key: g.id,
      journals: journal ? { name: game.items[journal.empty].name, each: journal.n } : undefined,
      note: units < load ? `A full load is ${load.toLocaleString('en-US')}, but you can't expect to sell more than ${units.toLocaleString('en-US')} of these in a day.` : '',
      plan: {
        needs: [], fixed: 0, sale: { id: it.id, city: out.city, q: 1, how: out.how, n: 1, net: out.net, price: out.price },
        extras: journal ? [{ n: journal.n, over: 0, keep: 1, levels: [{ price: journal.worth, amount: journal.room }] }] : [],
        cap: p.cap({ weight: it.w, moved: true, vol: out.how === 'now' ? Infinity : out.vol }),
      },
      lines: (actual) => [
        ...sellLines(p, out, i, it.name, 1, actual?.price),
        ...(journal ? [{
          text: `${round(journal.n)} × ${game.items[journal.full].name}, filled by gathering`, silver: actual?.extra?.[0] ?? extra, ref: p.ref(journal.best, journal.full),
          note: `Bought empty for ${Math.round(journal.b.cost).toLocaleString('en-US')}, sold for ${Math.round(journal.best.price).toLocaleString('en-US')} before taxes`,
        }] : []),
      ],
    });
  }
  return rows;
}

/** The journal that earns most for the fame of this resource, bought and sold in the city the resource goes to. */
function bestJournal(p, g, city, sell) {
  const { game } = p;
  let top = null;
  for (const k of g.journals) {
    const j = game.journals[k];
    const key = `g${k},${city},${sell}`;
    if (!p.memo.has(key)) {
      const [empty, full] = ['EMPTY', 'FULL'].map((x) => game.byId.get(`${j.id}_${x}`));
      const b = p.buy(empty, city);
      const best = p.bestSell(full, { how: sell, where: 'city', city });
      p.memo.set(key, b && best && best.net > b.cost ? { b, best, empty, full, worth: best.net - b.cost, room: p.room(best.vol) } : null);
    }
    const x = p.memo.get(key);
    if (x && (!top || x.worth / j.fame > top.worth * top.n / g.fame)) top = { ...x, n: g.fame / j.fame };
  }
  return top;
}
