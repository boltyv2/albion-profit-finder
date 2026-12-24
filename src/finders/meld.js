// Melding fragments into a random artefact, for every choice at the Artifact Foundry: tier, fragment and class.
// The profit is an average over many melds.
import { lossLines, pct, place, round, taxLines } from '../pricing.js';

export const maxAgeHours = 24;

const FRAGMENTS = { RUNE: 'Rune', SOUL: 'Soul', RELIC: 'Relic', SHARD_AVALONIAN: 'Avalonian' };

/**
 * How many melds a day still pay. Every artefact has its own limit on how many can be sold, and once the valuable
 * ones have reached theirs, the rest no longer cover the fragments.
 */
export function sensible(pool, cost, share) {
  const known = pool.filter((x) => x.out).map((x) => ({ worth: x.out.net * x.chance, limit: x.out.vol * share / x.chance })).sort((a, b) => a.limit - b.limit);
  let left = known.reduce((s, x) => s + x.worth, 0) - cost;
  for (const x of known) {
    left -= x.worth;
    if (left <= 0) return Math.max(1, x.limit);
  }
  return 1;
}

/** losing: keep the choices that lose silver, so every one of them can be compared. */
export function find(p, { buy = 'now', sell = 'order', sellWhere = 'any', city = 'any', losing = true } = {}) {
  const { game } = p;
  const rows = [];
  for (const meld of game.melds) {
    const mat = game.byId.get(meld.material);
    const fragment = FRAGMENTS[meld.material.replace(/^T\d_/, '')] || game.items[mat].name;
    const aspect = meld.aspect === 'Any' ? 'any class' : meld.aspect;
    const places = [];
    for (const c of city === 'any' ? p.cities : p.cities.filter((x) => place(x) === city)) {
      const b = p.buy(mat, c, buy);
      if (!b) continue;
      const cost = b.cost * meld.count;
      let net = 0;
      let gross = 0;
      let vol = 0;
      let at = b.at;
      let known = 0;
      let pays = 0;
      const pool = [];
      for (const [id, chance] of meld.pool) {
        const i = game.byId.get(id);
        const out = p.bestSell(i, { how: sell, where: sellWhere, city: c, from: c });
        pool.push({ i, chance, out });
        if (!out) continue; // Counted as worth nothing, so a missing price never makes a meld look better.
        known++;
        if (out.net > cost) pays += chance;
        net += out.net * chance;
        gross += out.price * chance;
        vol += out.vol;
        at = Math.min(at, out.at);
      }
      const profit = net - cost;
      if (profit <= 0 && !losing) continue;
      const most = sensible(pool, cost, p.s.marketShare / 100);
      const affordable = p.units({ cost, most });
      if (!affordable) continue;
      const units = profit > 0 ? affordable : 1;
      places.push({
        i: mat, q: 1, from: c, to: -1, how: sell, cost, gross, net, profit, units, total: profit * units, at, vol,
        name: `${fragment} artefact, ${aspect}`, tag: `${meld.count} ${game.items[mat].name}, one of ${pool.length}`,
        phrase: `tier ${meld.tier}, ${fragment} and ${aspect}`, always: losing,
        plan: {
          needs: b.how === 'now' ? [{ id: meld.material, city: c, q: 1, n: meld.count }] : [], fixed: b.how === 'now' ? 0 : cost,
          sale: { how: 'order', n: 1, net, price: gross }, cap: profit > 0 ? p.cap({ most }) : 1,
        },
        orders: b.how === 'order' ? [{ id: meld.material, city: c, n: meld.count, each: b.cost }] : undefined,
        aspect: meld.aspect, fragment, tier: meld.tier, key: `${meld.material}-${meld.aspect}`,
        note: known < pool.length ? `${pool.length - known} of ${pool.length} artefacts have no known price and count as zero.` : '',
        lines: (actual) => [
          { text: `${meld.count} × ${game.items[mat].name}, ${b.how === 'now' ? 'bought' : 'by buy order'} in ${place(c)}`, silver: -(actual?.paid[0] ?? b.cost) * meld.count, ref: p.ref(b, mat) },
          ...pool.sort((x, y) => (y.out?.net || 0) - (x.out?.net || 0)).map((x) => ({
            text: `${pct(x.chance)} chance of ${game.items[x.i].name}`,
            note: x.out ? `Sells for ${Math.round(x.out.price).toLocaleString('en-US')} in ${place(x.out.city)}` : 'No known price',
            silver: x.out ? x.out.price * x.chance : 0, ref: x.out ? p.ref(x.out, x.i) : undefined,
          })),
          ...[taxLines, lossLines].flatMap((of) => of(p, pool.filter((x) => x.out).map((x) => ({ how: x.out.how, silver: x.out.price * x.chance, safe: x.out.safe })))),
          { text: `${pct(pays)} of melds give an artefact worth more than the fragments`, silver: 0 },
          ...(vol ? [{ text: `About ${round(vol)} of these artefacts sell a day`, silver: 0 }] : []),
        ],
      });
    }
    // The cheapest city may have too few fragments for sale, so the order book gets to see the others too.
    const [best, ...others] = places.sort((a, b) => b.profit - a.profit);
    if (best) rows.push({ ...best, others });
  }
  return rows;
}
