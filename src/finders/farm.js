// Crops, herbs and animals on an island. One unit is one full plot for one cycle.
import { place, buyText, saleLine, taxLines } from '../pricing.js';

export const maxAgeHours = 24;
const HOUR = 3600;

/** The numbers of one growth cycle for one plot, before any prices. */
export function cycle(f, { premium, focus, farmBonus = 0 }) {
  const animal = f.mode !== 'plant';
  const seconds = premium && f.mode === 'raise' ? f.seconds / 2 : f.seconds;
  const hours = seconds / HOUR;
  const nurtures = focus && f.focus ? Math.max(1, Math.floor(hours / 22)) : 0;
  return {
    hours,
    // You collect once a day, so a cycle takes whole days.
    days: Math.max(1, Math.ceil(hours / 24)),
    made: f.mode === 'raise' ? f.plots : f.plots * f.amount * (premium ? 2 : 1) * (1 + farmBonus),
    back: Math.min(f.mode === 'keep' ? 1 : Infinity, f.back + f.bonus * nurtures),
    nurtures,
    // Without premium figures for the feed: the most it can be.
    nutrition: animal && f.feed ? f.seconds * f.feed.perSecond * f.plots : 0,
  };
}

export function find(p, { focus = false, buy = 'now', sell = 'any', sellWhere = 'nobm', city = 'any' } = {}) {
  const { game } = p;
  const rows = [];
  const cities = city !== 'any' ? [city] : p.s.islandCity === 'best' ? p.s.cities : [p.s.islandCity];
  for (const f of game.farm) {
    const young = game.byId.get(f.id);
    const out = game.byId.get(f.gives);
    if (young === undefined || out === undefined) continue;
    if (focus && !f.focus) continue;
    let best = null;
    for (const name of cities) {
      const c = p.cities.find((x) => place(x) === name);
      if (c === undefined || !game.cities[name]) continue;
      const farmBonus = f.mode === 'raise' ? 0 : game.cities[name].farm[f.id] || 0;
      const x = cycle(f, { premium: p.s.premium, focus, farmBonus });
      const seed = f.mode === 'keep' ? null : p.buy(young, c, buy);
      if (!seed && f.mode !== 'keep') continue;
      const sold = p.bestSell(out, { how: sell, where: sellWhere, city: c });
      if (!sold) continue;
      const lost = f.mode === 'keep' ? 0 : f.plots * Math.max(0, 1 - x.back);
      const spare = f.mode === 'keep' ? 0 : f.plots * Math.max(0, x.back - 1);
      const spareSell = spare ? p.bestSell(young, { how: sell, where: 'nobm' }) : null;
      let feed = null;
      if (x.nutrition) {
        for (const [id, n] of game.feed[f.feed.type] || []) {
          const i = game.byId.get(id);
          const b = p.buy(i, c, buy);
          if (!b) continue;
          const worth = n * (id === f.feed.favorite ? 1 + f.feed.favoriteBonus : 1);
          const count = x.nutrition / worth;
          if (!feed || b.cost * count < feed.cost) feed = { cost: b.cost * count, count, b, i };
        }
        if (!feed) continue;
      }
      const cost = lost * (seed?.cost || 0) + (feed?.cost || 0);
      const net = sold.net * x.made + (spareSell ? spareSell.net * spare : 0);
      const profit = net - cost;
      const perDay = profit / x.days;
      if (best && best.perDay >= perDay) continue;
      const focusCost = focus ? p.focusCost(f.focus * f.plots * x.nurtures, 'farming') : 0;
      best = {
        i: out, q: 1, from: c, to: sold.city, how: sold.how, cost, gross: sold.price * x.made, net, profit, units: 1, total: perDay, perDay, days: x.days,
        at: Math.min(seed?.at ?? p.now, sold.at, feed?.b.at ?? p.now), vol: sold.vol, makes: x.made, focusCost, mode: f.mode, key: `${f.id}-${f.mode}`,
        herb: !!f.herb, back: x.back, tag: { plant: 'Grow', raise: 'Raise', keep: 'Keep' }[f.mode],
        lines: () => {
          const sales = [saleLine(p, sold, out, game.items[out].name, x.made)];
          if (spareSell) sales.push(saleLine(p, spareSell, young, `spare ${game.items[young].name}`, spare));
          return [
          ...(seed && lost ? [{
            text: buyText(seed, game.items[young].name, lost),
            note: `${Math.round(x.back * 100)}% of the ${f.plots} you start with come back`, silver: -lost * seed.cost, ref: p.ref(seed, young),
          }] : []),
          ...(feed ? [{ text: buyText(feed.b, `${game.items[feed.i].name} as feed`, feed.count), silver: -feed.cost, ref: p.ref(feed.b, feed.i) }] : []),
          ...sales, ...taxLines(p, sales.map((l, k) => ({ how: (k ? spareSell : sold).how, silver: l.silver }))),
          ];
        },
        note: f.mode === 'keep' ? 'You need the grown animals first. Their price is not included.' : '',
      };
    }
    if (best) rows.push(best);
  }
  return rows;
}
