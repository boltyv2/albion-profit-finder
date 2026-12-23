// Crops, herbs and animals. The figures are for one full plot and one cycle; an island multiplies them by its plots.
import { grounds } from '../places.js';
import { buyText, lossLines, saleLine, taxLines } from '../pricing.js';
import { fill } from './fill.js';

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

/** Every crop and animal on every island that is looked at. The caller keeps the best island for each. */
export function find(p, { focus = false, buy = 'now', sell = 'any', sellWhere = 'nobm', city = 'any' } = {}) {
  const { game } = p;
  const rows = [];
  for (const f of game.farm) {
    const young = game.byId.get(f.id);
    const out = game.byId.get(f.gives);
    if (young === undefined || out === undefined) continue;
    if (focus && !f.focus) continue;
    for (const ground of grounds(p, 'farm', city)) {
      const c = ground.city;
      const farmBonus = f.mode === 'raise' ? 0 : ground.bonus.farm[f.id] || 0;
      const seed = f.mode === 'keep' ? null : p.buy(young, c, buy);
      if (!seed && f.mode !== 'keep') continue;
      const sold = p.bestSell(out, { how: sell, where: sellWhere, city: c, from: c });
      if (!sold) continue;
      const feed = cheapestFeed(p, f, cycle(f, { premium: p.s.premium, focus }).nutrition, c, buy);
      if (feed === null) continue;
      const one = (withFocus) => harvest(p, f, { young, out, seed, sold, feed, sell, c, x: cycle(f, { premium: p.s.premium, focus: withFocus, farmBonus }) });
      const plain = one(false);
      const boosted = focus ? one(true) : null;
      const focusCost = boosted ? p.focusCost(f.focus * f.plots * boosted.x.nurtures, f.spec, 'farming') : 0;
      const { days, made } = plain.x;
      const base = {
        i: out, q: 1, from: c, where: ground.name, flag: ground.flag, ground, to: sold.city, how: sold.how, days, plain, boosted,
        at: Math.min(seed?.at ?? p.now, sold.at, feed?.b.at ?? p.now), vol: sold.vol, mode: f.mode, boostCost: focusCost, key: `${f.id}-${f.mode}`, herb: !!f.herb,
        tag: { plant: 'Grow', raise: 'Raise', keep: 'Keep' }[f.mode], start: (seed ? f.plots * seed.cost : 0) + (feed?.cost || 0), each: made / days,
      };
      if (!ground.mine) { rows.push(sized(base, 1, focus ? 1 : 0)); continue; }
      const fits = Math.min(ground.places, Math.max(1, Math.floor(sold.vol * p.s.marketShare / 100 / base.each)));
      const focused = focus ? Math.min(fits, Math.floor(p.s.focusPerDay / (focusCost / days))) : 0;
      const units = plain.profit > 0 || !focus ? fits : focused;
      if (units) rows.push(sized(base, units, focused, { focus, limited: true }));
    }
  }
  return rows;
}

/** The cheapest way to feed one plot for one cycle: undefined when it eats nothing, null when no feed is for sale. */
function cheapestFeed(p, f, nutrition, c, buy) {
  if (!nutrition) return undefined;
  let feed = null;
  for (const [id, n] of p.game.feed[f.feed.type] || []) {
    const i = p.game.byId.get(id);
    const b = p.buy(i, c, buy);
    if (!b) continue;
    const count = nutrition / (n * (id === f.feed.favorite ? 1 + f.feed.favoriteBonus : 1));
    if (!feed || b.cost * count < feed.cost) feed = { cost: b.cost * count, count, b, i };
  }
  return feed;
}

/** One plot, one cycle: what goes in and what comes out. */
function harvest(p, f, { young, out, seed, sold, feed, sell, c, x }) {
  const { game } = p;
  const lost = f.mode === 'keep' ? 0 : f.plots * Math.max(0, 1 - x.back);
  const spare = f.mode === 'keep' ? 0 : f.plots * Math.max(0, x.back - 1);
  const spareSell = spare ? p.bestSell(young, { how: sell, where: 'nobm', from: c }) : null;
  const cost = lost * (seed?.cost || 0) + (feed?.cost || 0);
  const net = sold.net * x.made + (spareSell ? spareSell.net * spare : 0);
  return {
    x, cost, net, gross: sold.price * x.made, profit: net - cost,
    lines: () => {
      const sales = [saleLine(p, sold, out, game.items[out].name, x.made)];
      if (spareSell) sales.push(saleLine(p, spareSell, young, `spare ${game.items[young].name}`, spare));
      const income = sales.map((l, k) => ({ how: (k ? spareSell : sold).how, silver: l.silver, safe: (k ? spareSell : sold).safe }));
      return [
        ...(seed && lost ? [{
          text: buyText(seed, game.items[young].name, lost),
          note: `${Math.round(x.back * 100)}% of the ${f.plots} you start with come back`, silver: -lost * seed.cost, ref: p.ref(seed, young),
        }] : []),
        ...(feed ? [{ text: buyText(feed.b, `${game.items[feed.i].name} as feed`, feed.count), silver: -feed.cost, ref: p.ref(feed.b, feed.i) }] : []),
        ...sales, ...taxLines(p, income), ...lossLines(p, income),
      ];
    },
  };
}

/** The row for a number of plots, some of them with focus. `total` is the profit a day, the rest is for one plot. */
function sized(base, units, focused, { focus = false, limited = false } = {}) {
  const { plain, boosted, days, ground } = base;
  const one = focused ? boosted : plain;
  const sum = (k) => (focused * (boosted?.[k] || 0) + (units - focused) * plain[k]) / days;
  const notes = [];
  if (base.mode === 'keep') notes.push('You need the grown animals first. Their price is not included.');
  if (focus && focused < units) {
    notes.push(focused ? `Your focus is enough for ${focused} of the ${units} plots. The others are counted without.` : 'Your focus is not enough for a whole plot, so this is counted without.');
  }
  if (limited && units < ground.places) {
    notes.push(focus && plain.profit <= 0 && focused === units ? `${ground.name} has ${ground.places} plots, but this only pays with focus.`
      : `${ground.name} has ${ground.places} plots, but you can't expect to sell more than what ${units} of them give.`);
  }
  if (ground.mine && base.mode !== 'keep') notes.push(`Filling ${units > 1 ? `all ${units} plots` : 'the plot'} the first time costs about ${Math.round(base.start * units).toLocaleString('en-US')} silver.`);
  return {
    ...base, cost: one.cost, gross: one.gross, net: one.net, profit: one.profit, units, focused, makes: one.x.made, back: one.x.back,
    focusCost: focused ? base.boostCost : 0, total: sum('profit'), perDay: sum('profit'), spent: sum('cost'), earned: sum('net'),
    lines: () => one.lines(), note: notes.join(' '),
  };
}

/** What to put on every plot. Eggs and milk need grown animals, so they only count when they are asked for. */
export function plan(p, rows, { focus = false } = {}, only = '') {
  const mine = rows.filter((r) => r.ground.mine && (r.mode !== 'keep' || only === 'keep'));
  const options = mine.map((r) => ({
    row: r, ground: r.ground.id, places: r.ground.places, worth: r.plain.profit / r.days, boosted: (r.boosted?.profit || 0) / r.days,
    focus: r.boostCost / r.days,
    sale: `${r.i} ${r.to}`, room: r.vol * p.s.marketShare / 100, each: r.each,
  }));
  return fill(options, { focus: focus ? p.s.focusPerDay : 0 }).map(({ option, units, focused }) => sized(option.row, units, focused));
}
