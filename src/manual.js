// Everything the page for manual crafting needs about one item: its recipes, every place it can be made in, and every price.
import { CITIES, RESTS } from './config.js';
import { bonusAt, hideouts, islands, placesFor } from './places.js';
import { Pricing } from './pricing.js';

const byHand = (r) => r.group !== 'transmute';

const made = new WeakMap(); // Worked out once for each set of game files.
/** The items that have a recipe of their own. */
export function makeable(game) {
  if (!made.has(game)) made.set(game, new Set(game.recipes.filter(byHand).map((r) => r.out)));
  return made.get(game);
}

export function manual({ game, market, settings }, id) {
  const recipes = game.recipes.filter((r) => r.out === id && byHand(r));
  const i = game.byId.get(id);
  if (!recipes.length || i === undefined) return null;
  // Every city, also the ones that are left out of the searches, and prices of any age: the player decides.
  const p = new Pricing(game, market, { ...settings, cities: CITIES.slice(1) }, { maxAgeHours: 1e6 });
  const it = game.items[i];
  const { group, cat } = recipes[0];
  const c = game.constants;
  const items = new Map();
  const about = (key) => {
    if (!items.has(key)) items.set(key, priced(p, key));
    return key;
  };
  about(id);
  return {
    id, name: it.name, tier: it.tier, ench: it.ench, graded: it.q > 1, group, cat, specs: Math.round(p.focusPoints(recipes[0].spec, cat)),
    daily: p.dailyBonus(cat), focusBonus: c.focusBonus, focusBase: c.focusBase, setup: c.setupFee, tax: p.tax,
    recipes: recipes.map((r) => ({
      n: r.n, product: r.product, focus: r.focus, silver: r.silver * settings.silverFactor, weight: it.w,
      // What the station is fed for one run. Tier 1 and 2 are free.
      nutrition: r.tier <= c.freeTier || r.noFee ? 0 : r.iv * c.nutrition * r.n,
      materials: r.res.map(([key, n, back]) => ({ id: about(key), n, back: !!back, weight: game.items[game.byId.get(key)]?.w || 0 })),
    })),
    places: everywhere(p).map(({ spot, ...x }) => {
      const { base, specialty, power } = bonusAt(spot, group, cat);
      return { ...x, name: spot.name, flag: spot.flag, market: spot.market === null ? null : CITIES[spot.market], fee: spot.fee, base, specialty, power };
    }),
    items: Object.fromEntries(items),
    tiers: family(game, id, (t, e) => (e === it.ench ? t : null)), enchants: family(game, id, (t, e) => (t === it.tier ? e : null)),
  };
}

function everywhere(p) {
  const one = (kind, pick) => placesFor(p, pick).slice(0, 1).map((spot) => ({ kind, pick, spot }));
  return [
    ...CITIES.slice(1).flatMap((city) => one('Cities', city)),
    ...islands(p.s).flatMap((x) => one('Your islands', x.pick)),
    ...hideouts(p.game, p.s).flatMap((x) => one('Your hideouts', x.pick)),
    ...RESTS.flatMap((rest) => one('Rests', rest)),
    ...placesFor(p, 'island').map((spot) => ({ kind: 'Any island beside', pick: `beside:${spot.flag}`, spot: { ...spot, name: spot.flag } })),
  ];
}

/** Every price of an item, in every city and quality. */
function priced(p, id) {
  const { game, m } = p;
  const i = game.byId.get(id);
  const it = game.items[i];
  if (!it) return { name: id, tier: 0, ench: 0, cells: [], npc: 0 };
  const cells = [];
  CITIES.forEach((city, c) => {
    if (!c && !game.gear[i]) return; // The Black Market only takes equipment.
    for (let q = 1; q <= Math.max(1, it.q); q++) {
      const s = m.slot(i, c, q);
      const age = (at, price) => (price ? p.age(at) : null);
      const now = p.sellNow(i, c, q); // On the Black Market an order for a lower quality counts too.
      cells.push({
        city, q, vol: Math.round(m.vol[s] * 10) / 10, avg: Math.round(m.avg[s]),
        ask: m.ask[s], askAge: age(m.askAt[s], m.ask[s]), bid: now?.price || 0, bidAge: age(now?.at, now?.price),
        // The orders the player would place. Without enough sales to go by, they sit just beside what is there.
        list: p.sellOrder(i, c, q)?.price || Math.max(0, m.ask[s] - 1), place: p.orderPrice(s) || (m.bid[s] ? m.bid[s] + 1 : 0),
      });
    }
  });
  return { name: it.name, tier: it.tier, ench: it.ench, cells, npc: p.merchant(i) };
}

/** The same item at another tier or enchantment. `pick` gives the number to show it under, or null to leave it out. */
function family(game, id, pick) {
  const [, tier, rest, ench] = /^T(\d)_(.+?)(?:_LEVEL\d)?(?:@(\d))?$/.exec(id) || [];
  if (!tier) return [];
  const out = [];
  for (let t = 1; t <= 8; t++) {
    for (let e = 0; e <= 4; e++) {
      const n = pick(t, e);
      if (n === null) continue;
      const key = [`T${t}_${rest}${e ? `@${e}` : ''}`, `T${t}_${rest}_LEVEL${e}@${e}`].find((k) => game.byId.has(k) && makeable(game).has(k));
      if (key) out.push([n, key]);
    }
  }
  return ench === undefined && out.length < 2 ? [] : out;
}
