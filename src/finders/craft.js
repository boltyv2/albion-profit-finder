// Crafting, refining, cooking and brewing. One unit is one craft action.
import { BLACK_MARKET, CITIES, MINOR } from '../config.js';
import { beyond } from '../depth.js';
import { bonusAt, placesFor } from '../places.js';
import { buyText, pct, QUALITY, returnRate, round, sellLines } from '../pricing.js';

export const maxAgeHours = 24;

export function bonusFor(p, recipe, at, focus) {
  return { ...bonusAt(at, recipe.group, recipe.cat), daily: p.dailyBonus(recipe.cat), focus: focus ? p.game.constants.focusBonus : 0 };
}

/**
 * The same item crafted many times comes out in several qualities. For each quality that sells for more than Normal:
 * how many of them there are in one craft, what they bring above that, and how many the market takes.
 */
function betterOnes(p, i, out, shares, made) {
  const all = p.betterPrices(i, out);
  return all.map((b, k) => {
    // Everything from this quality up to the next one with a price of its own is sold as this one.
    const until = all[k + 1]?.q ?? shares.length + 1;
    const n = made * shares.slice(b.q - 1, until - 1).reduce((s, x) => s + x, 0);
    return { q: b.q, n, price: b.price, over: out.price, levels: [{ price: b.price, amount: out.how === 'now' ? Infinity : p.room(b.vol) }], sell: b.sell };
  });
}

/** What the journals bring that one craft fills on the way: bought empty where it is crafted, and sold full there or where the item goes. */
function journalOf(p, recipe, here, out, sell) {
  if (recipe.journal === undefined || here === undefined || here === null) return null;
  const j = p.game.journals[recipe.journal];
  const key = `j${recipe.journal},${here},${out.city},${sell}`;
  if (!p.memo.has(key)) {
    const [empty, full] = ['EMPTY', 'FULL'].map((x) => p.game.byId.get(`${j.id}_${x}`));
    const b = p.buy(empty, here);
    const to = [here, ...(out.city === BLACK_MARKET ? [] : [out.city])];
    const best = to.map((c) => p.bestSell(full, { how: sell, where: 'city', city: c })).filter(Boolean).sort((x, y) => y.net - x.net)[0];
    p.memo.set(key, b && best && best.net > b.cost ? { b, best, empty, full, worth: best.net - b.cost, room: p.room(best.vol) } : null);
  }
  const x = p.memo.get(key);
  return x && { ...x, n: recipe.fame / j.fame };
}

/**
 * quality, journals  count what better quality and filled journals bring
 * only     a set of recipes to look at, instead of all of them
 * losing   keep crafts that lose silver
 * apart    keep the best for every way from where it is made to where it is sold, instead of the best of all
 * by       what makes one place better than another: 'total', or 'each' for the profit of one craft, or 'perFocus'
 */
export function find(p, {
  groups = ['gear'], focus = false, buy = 'now', buyWhere = 'city', sell = 'any', sellWhere = 'any', city = 'any',
  quality = true, journals = true, only = null, losing = false, by = 'total', apart = false,
} = {}) {
  const { game } = p;
  const wanted = new Set(groups);
  const best = new Map();
  // A place without a market is supplied from the one city that works out best, or from the cheapest for each material.
  const spots = placesFor(p, city).flatMap((spot) => {
    const supplies = spot.market !== null ? [spot.market] : buyWhere === 'any' ? [undefined] : p.cities;
    return supplies.map((supply) => ({ spot, supply }));
  });
  for (const r of only || game.recipes) {
    if (!wanted.has(r.group)) continue;
    const i = game.byId.get(r.out);
    if (i === undefined) continue;
    const it = game.items[i];
    if (focus && !r.focus) continue;
    const focusCost = focus ? p.focusCost(r.focus, r.spec, r.cat) : 0;
    const shares = quality && it.q > 1 ? p.qualityOf(r, focus) : null;
    for (const { spot, supply } of spots) {
      const bonus = bonusFor(p, r, spot, focus);
      const plain = bonus.base + bonus.specialty + bonus.power + bonus.daily;
      const rate = returnRate(plain + bonus.focus);
      const plainRate = returnRate(plain);
      let materials = 0;
      let returned = 0; // value of the materials that can come back
      const mats = [];
      for (const [rid, n, back] of r.res) {
        const m = game.byId.get(rid);
        const b = m === undefined ? null : buyWhere === 'any' ? p.buyAnywhere(m, buy) : p.buy(m, supply, buy);
        if (!b) { materials = NaN; break; }
        materials += b.cost * n;
        if (back && !r.product) returned += b.cost * n;
        mats.push({ b, m, n, used: back && !r.product ? n * (1 - rate) : n });
      }
      if (Number.isNaN(materials)) continue;
      // Getting the materials there can go wrong too.
      const legs = mats.reduce((s, x) => Math.min(s, p.safe(x.b.city, spot.market)), 1);
      const ways = p.waysToSell(i, { how: sell, where: sellWhere, city: supply, from: spot.market, legs });
      for (const some of byCity(ways)) {
        const [out, better, journal] = bestWay(p, r, i, some, { from: spot.market, sell, supply, shares, journals });
        if (!out) continue;
        const key = apart ? `${i} ${supply} ${spot.name} ${out.city}` : i;
        const fee = p.stationFee(r.iv, r.n, r.tier, spot.fee);
        const silver = r.silver * p.s.silverFactor;
        const made = (x) => (r.product ? r.n * (1 + x) : r.n);
        const keep = out.net / out.price; // What is left of a price after taxes and losses.
        const extras = [
          ...better.map((x) => ({ ...x, keep })),
          ...(journal ? [{ n: journal.n, over: 0, keep: 1, levels: [{ price: journal.worth, amount: journal.room }], journal }] : []),
        ];
        const more = (k) => extras.map((x) => beyond(x.levels, k * x.n, x.over) * x.keep);
        const sum = (list) => list.reduce((s, x) => s + x, 0);
        const profitAt = (x) => out.net * made(x) - (materials - returned * x) - fee - silver;
        const plainProfit = profitAt(rate);
        if (plainProfit + sum(more(1)) <= 0 && !losing) continue;
        const cost = materials - returned * rate + fee + silver;
        // Materials bought elsewhere have to be carried in, all of the first craft's and then what is not returned.
        const carried = mats.filter((x) => x.b.city !== spot.market);
        const load = (of) => carried.reduce((s, x) => s + game.items[x.m].w * of(x), 0);
        const most = carried.length ? Math.max(0, p.s.carry - load((x) => x.n - x.used)) / load((x) => x.used) : undefined;
        const trip = { weight: it.w * r.n, moved: out.city !== spot.market, most };
        let units = p.units({ ...trip, cost: materials + fee + silver, vol: out.vol / made(rate) });
        if (focus) units = Math.min(units, Math.floor(p.s.focusPerDay / focusCost));
        if (!units) continue;
        let total = plainProfit * units + sum(more(units));
        // Better ones and journals only sell so many. When they carry the profit, fewer crafts can be worth more.
        if (total <= plainProfit + sum(more(1))) { units = 1; total = plainProfit + sum(more(1)); }
        const extra = more(units).map((x) => x / units);
        const profit = total / units;
        const perFocus = focus ? (profit - Math.max(0, profitAt(plainRate) + sum(extra))) / focusCost : 0;
        const at = mats.reduce((t, x) => (x.b.cost * x.n > MINOR * profit ? Math.min(t, x.b.at) : t), out.at);
        const worth = p.weigh(by === 'each' ? profit : by === 'perFocus' ? perFocus : total, at);
        const seen = best.get(key);
        if (seen && seen.worth >= worth) continue;
        const row = {
          i, q: 1, worth, recipe: r, from: spot.market ?? -1, where: spot.name, flag: spot.flag, phrase: spot.phrase, note: spot.note,
          supply: spot.market === null && supply !== undefined ? CITIES[supply] : undefined,
          to: out.city, how: out.how, cost, gross: out.price * made(rate), net: out.net * made(rate) + sum(extra), profit, units, total,
          at, vol: out.vol, makes: r.n, focusCost, group: r.group, cat: r.cat, rate,
          // What each focus point adds compared with doing the same without focus, or not at all.
          perFocus,
          // What one craft has to be carried: the materials in, and what it makes out.
          hauls: [...carried.map((x) => ({ from: x.b.city, to: spot.market ?? spot.name, kg: game.items[x.m].w * x.used })), { from: spot.market ?? spot.name, to: out.city, kg: it.w * made(rate) }],
          // For the list of things to do: the empty journals to bring.
          journals: journal ? { name: game.items[journal.empty].name, each: journal.n } : undefined,
          tag: '',
          orders: mats.some((x) => x.b.how === 'order') ? mats.filter((x) => x.b.how === 'order').map((x) => ({ id: game.items[x.m].id, city: x.b.city, n: x.used, each: x.b.cost })) : undefined,
          plan: {
            needs: mats.filter((x) => x.b.how === 'now').map((x) => ({ id: game.items[x.m].id, city: x.b.city, q: 1, n: x.used, first: x.n - x.used })),
            fixed: fee + silver + mats.reduce((s, x) => s + (x.b.how === 'now' ? 0 : x.b.cost * x.used), 0),
            sale: { id: it.id, city: out.city, q: 1, how: out.how, n: made(rate), net: out.net * made(rate), price: out.price, safe: out.safe },
            extras: extras.map(({ q, n, over, keep: k, levels }) => ({ q, n, over, keep: k, levels: q && out.how === 'now' ? null : levels })),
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
          const added = actual?.extra || extra;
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
            ...sellLines(p, out, i, it.name, made(rate), actual?.price, extras.map((x, j) => ({ x, silver: added[j] / x.keep })).filter(({ x, silver: s }) => x.q && s > 0).map(({ x, silver: s }) => ({
              text: `${pct(x.n / made(rate))} come out as ${QUALITY[x.q]}${betterAbove(extras, x.q) ? '' : ' or better'} and sell for more`, note: `${Math.round(x.price).toLocaleString('en-US')} instead of ${Math.round(x.over).toLocaleString('en-US')}`, silver: s, ref: p.ref(x.sell, i),
            }))),
            ...(journal && added.at(-1) > 0 ? [{
              text: `${round(journal.n)} × ${game.items[journal.full].name}, filled by crafting`,
              note: `Bought empty for ${Math.round(journal.b.cost).toLocaleString('en-US')}, sold in ${CITIES[journal.best.city]} for ${Math.round(journal.best.price).toLocaleString('en-US')} before taxes`,
              silver: added.at(-1), ref: p.ref(journal.best, journal.full),
            }] : []),
            ...(r.product ? [{ text: `Includes ${round(made(rate) - r.n)} extra on average`, note: parts.join(', '), silver: 0 }] : []),
          ];
        };
        best.set(key, row);
      }
    }
  }
  return [...best.values()];
}

/** Whether a higher quality has a price of its own, so this one is only itself. */
const betterAbove = (extras, q) => extras.some((x) => x.q > q);

/** Ways to sell, a list for each city. */
export function byCity(ways) {
  const out = new Map();
  for (const w of ways) out.set(w.city, [...(out.get(w.city) || []), w]);
  return [...out.values()];
}

/** The way to sell that brings most once better quality and journals are counted: [sale, better ones, journal]. */
function bestWay(p, r, i, ways, { from, sell, supply, shares, journals }) {
  let best = [null, [], null];
  let most = -Infinity;
  for (const out of shares || (journals && r.journal !== undefined) ? ways : ways.slice(0, 1)) {
    const better = shares ? betterOnes(p, i, out, shares, r.n) : [];
    const journal = journals ? journalOf(p, r, from ?? supply, out, sell) : null;
    const worth = out.net * r.n + better.reduce((s, x) => s + x.n * (x.price - x.over) * (out.net / out.price), 0) + (journal ? journal.n * journal.worth : 0);
    if (worth > most) { most = worth; best = [out, better, journal]; }
  }
  return best;
}
