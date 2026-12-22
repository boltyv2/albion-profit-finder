// Crafting, refining, cooking and brewing. One unit is one craft action.
import { CITIES } from '../config.js';
import { bonusAt, placesFor } from '../places.js';
import { buyText, pct, returnRate, round, sellLines } from '../pricing.js';

export const maxAgeHours = 24;

export function bonusFor(p, recipe, at, focus) {
  return { ...bonusAt(at, recipe.group, recipe.cat), daily: p.dailyBonus(recipe.cat), focus: focus ? p.game.constants.focusBonus : 0 };
}

export function find(p, {
  groups = ['gear'], focus = false, buy = 'now', buyWhere = 'city', sell = 'any', sellWhere = 'any', city = 'any',
} = {}) {
  const { game } = p;
  const wanted = new Set(groups);
  const best = new Map();
  // A place without a market is supplied from the one city that works out best, or from the cheapest for each material.
  const spots = placesFor(p, city).flatMap((spot) => {
    const supplies = spot.market !== null ? [spot.market] : buyWhere === 'any' ? [undefined] : p.cities;
    return supplies.map((supply) => ({ spot, supply }));
  });
  for (const r of game.recipes) {
    if (!wanted.has(r.group)) continue;
    const i = game.byId.get(r.out);
    if (i === undefined) continue;
    const it = game.items[i];
    if (focus && !r.focus) continue;
    const focusCost = focus ? p.focusCost(r.focus, r.cat) : 0;
    for (const { spot, supply } of spots) {
      const bonus = bonusFor(p, r, spot, focus);
      const plain = bonus.base + bonus.specialty + bonus.power + bonus.daily;
      const rate = returnRate(plain + bonus.focus);
      const plainRate = returnRate(plain);
      let materials = 0;
      let returned = 0; // value of the materials that can come back
      let at = p.now;
      const mats = [];
      for (const [rid, n, back] of r.res) {
        const m = game.byId.get(rid);
        const b = m === undefined ? null : buyWhere === 'any' ? p.buyAnywhere(m, buy) : p.buy(m, supply, buy);
        if (!b) { materials = NaN; break; }
        materials += b.cost * n;
        if (back && !r.product) returned += b.cost * n;
        at = Math.min(at, b.at);
        mats.push({ b, m, n, used: back && !r.product ? n * (1 - rate) : n });
      }
      if (Number.isNaN(materials)) continue;
      const out = p.bestSell(i, { how: sell, where: sellWhere, city: supply });
      if (!out) continue;
      const fee = p.stationFee(r.iv, r.n, r.tier, spot.fee);
      const silver = r.silver * p.s.silverFactor;
      const made = (x) => (r.product ? r.n * (1 + x) : r.n);
      const profitAt = (x) => out.net * made(x) - (materials - returned * x) - fee - silver;
      const profit = profitAt(rate);
      if (profit <= 0) continue;
      const cost = materials - returned * rate + fee + silver;
      // Materials bought elsewhere have to be carried in, all of the first craft's and then what is not returned.
      const carried = mats.filter((x) => x.b.city !== spot.market);
      const load = (of) => carried.reduce((s, x) => s + game.items[x.m].w * of(x), 0);
      const most = carried.length ? Math.max(0, p.s.carry - load((x) => x.n - x.used)) / load((x) => x.used) : undefined;
      const trip = { weight: it.w * r.n, moved: out.city !== spot.market, most };
      let units = p.units({ ...trip, cost: materials + fee + silver, vol: out.vol / made(rate) });
      if (focus) units = Math.min(units, Math.floor(p.s.focusPerDay / focusCost));
      if (!units) continue;
      const total = profit * units;
      const seen = best.get(i);
      if (seen && seen.total >= total) continue;
      const row = {
        i, q: 1, from: spot.market ?? -1, where: spot.name, phrase: spot.phrase, note: spot.note,
        supply: spot.market === null && supply !== undefined ? CITIES[supply] : undefined,
        to: out.city, how: out.how, cost, gross: out.price * made(rate), net: out.net * made(rate), profit, units, total,
        at: Math.min(at, out.at), vol: out.vol, makes: r.n, focusCost, group: r.group, cat: r.cat, rate,
        // What each focus point adds compared with doing the same without focus, or not at all.
        perFocus: focus ? (profit - Math.max(0, profitAt(plainRate))) / focusCost : 0,
        tag: '',
        plan: {
          needs: mats.filter((x) => x.b.how === 'now').map((x) => ({ id: game.items[x.m].id, city: x.b.city, q: 1, n: x.used, first: x.n - x.used })),
          fixed: fee + silver + mats.reduce((s, x) => s + (x.b.how === 'now' ? 0 : x.b.cost * x.used), 0),
          sale: { id: it.id, city: out.city, q: 1, how: out.how, n: made(rate), net: out.net * made(rate), price: out.price },
          cap: Math.min(
            p.cap({ ...trip, vol: out.how === 'now' ? Infinity : out.vol / made(rate) }),
            focus ? Math.floor(p.s.focusPerDay / focusCost) : Infinity,
          ),
        },
      };
      row.lines = (actual) => {
        let k = 0;
        const paid = mats.map((x) => (x.b.how === 'now' && actual ? actual.paid[k++] : x.b.cost));
        const back = mats.reduce((s, x, j) => s + paid[j] * (x.n - x.used), 0);
        const parts = [];
        if (bonus.base) parts.push(`${pct(bonus.base)} ${spot.market === null ? 'base' : 'city'}`);
        if (bonus.specialty) parts.push(`${pct(bonus.specialty)} specialty`);
        if (bonus.power) parts.push(`${pct(bonus.power)} hideout power`);
        if (bonus.daily) parts.push(`${pct(bonus.daily)} today`);
        if (bonus.focus) parts.push(`${pct(bonus.focus)} focus`);
        return [
          ...mats.map((x, j) => ({ text: buyText(x.b, game.items[x.m].name, x.n), silver: -paid[j] * x.n, ref: p.ref(x.b, x.m) })),
          ...(back ? [{ text: `Materials returned, ${pct(rate)} on average`, note: parts.join(', '), silver: back }] : []),
          ...(silver ? [{ text: 'Silver fee', silver: -silver }] : []),
          { text: `Station fee ${spot.phrase}`, note: `At ${spot.fee} silver per 100 nutrition`, silver: -fee },
          ...sellLines(p, out, i, it.name, made(rate), actual?.price),
          ...(r.product ? [{ text: `Includes ${round(made(rate) - r.n)} extra on average`, note: parts.join(', '), silver: 0 }] : []),
        ];
      };
      best.set(i, row);
    }
  }
  return [...best.values()];
}
