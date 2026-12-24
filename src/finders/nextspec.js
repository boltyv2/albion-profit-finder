// Which spec is worth levelling: what the daily focus earns with it, against what the fame for it costs.
import { booksFor, check } from '../depth.js';
import { Pricing } from '../pricing.js';
import { characterOf } from '../settings.js';
import * as craft from './craft.js';

const GROUPS = ['gear', 'mounts', 'other', 'refining', 'food'];
const LOOK = 60; // Specs that get a second look, with the order book.
const PER_SPEC = 3; // Items of each that are looked up.
const WAYS = 4; // Ways to get the fame that are looked up for each tier.
const HORIZON = 90; // Days over which specs are compared.
const PREMIUM_FAME = 1.5;

export function readNext(q) {
  const add = { 10: 10, 25: 25 }[q.goal];
  return { goal: add || 100, sell: ['now', 'order'].includes(q.sell) ? q.sell : 'any', taxed: q.tax !== '0', city: q.city || 'any', maxAgeHours: 24 };
}

/** The most the daily focus earns when it goes to the crafts that give most for each point, and no more of each than sells. */
export function spend(rows, focus) {
  let left = focus;
  let sum = 0;
  for (const r of [...rows].filter((x) => x.perFocus > 0).sort((a, b) => b.perFocus - a.perFocus)) {
    if (left <= 0) break;
    const points = Math.min(left, r.room * r.focusCost);
    sum += points * r.perFocus;
    left -= points;
  }
  return sum;
}

/** The levels of the whole group while one spec is taken up to `goal`, and the fame each level needs. The spec above it learns along. */
function climb(game, levels, node, goal) {
  const { nodes, curves } = game.specs;
  const need = (n, level) => curves[n.curve].fame[level] * n.times;
  const above = node.main ? null : nodes.find((n) => n.id === node.group && n.main);
  const now = { ...levels };
  let spare = 0; // Fame that has gone to the spec above and not made a level yet.
  const steps = [];
  for (let level = levels[node.id] || 0; level < goal; level++) {
    const fame = need(node, level);
    const c = curves[node.curve];
    const main = above || node;
    // What can be crafted at all: the tiers the first spec of the group has opened.
    const opens = curves[main.curve].opens;
    let tier = 0; // The very first level of a group takes a few tier 3 crafts, which is too little to count.
    for (let k = 0; k < (now[main.id] || 0); k++) tier = Math.max(tier, opens[k]);
    steps.push({ fame, from: c.from[level], to: c.to[level], tier: opens.some(Boolean) && !/^REFINE|_REFINE_/.test(node.id) ? Math.max(tier, above ? 4 : 3) : 8 });
    now[node.id] = level + 1;
    if (above) {
      spare += fame;
      while ((now[above.id] || 0) < 100 && spare >= need(above, now[above.id] || 0)) { spare -= need(above, now[above.id] || 0); now[above.id] = (now[above.id] || 0) + 1; }
    }
  }
  steps.fame = steps.reduce((sum, x) => sum + x.fame, 0);
  return { levels: now, steps };
}

/**
 * The cheapest way to the fame of every step: crafting and selling, or buying things and studying them. No way gives more in a day
 * than its room, so what is cheapest is used up to that every day, for as many days as it takes. Dearer ways are added for as long as
 * being done sooner is worth more than they cost: `gain` is what a day is worth once the levels are there.
 * @returns {{cost: number, days: number, parts: object[]}|null}
 */
export function price(ways, steps, premium, gain = 0) {
  const boost = premium ? PREMIUM_FAME : 1;
  // Steps that ask for the same tiers are one stretch.
  const stretches = [];
  for (const s of steps) {
    const last = stretches.at(-1);
    if (last && last.from === s.from && last.to === s.to && last.tier === s.tier) last.fame += s.fame;
    else stretches.push({ ...s });
  }
  let cost = 0;
  let days = 0;
  const parts = new Map();
  for (const s of stretches) {
    const fit = ways.filter((w) => w.tier >= s.from && w.tier <= s.to && w.tier <= s.tier).map((w) => ({ w, each: Math.max(0, w.cost) / w.fame, day: w.room * w.fame * boost })).sort((a, b) => a.each - b.each || b.day - a.day);
    if (!fit.length) return null;
    let best = null;
    let day = 0;
    let spent = 0; // Silver a day.
    for (const [k, x] of fit.entries()) {
      day += x.day;
      spent += x.w.room * Math.max(0, x.w.cost);
      const loss = s.fame / day * (gain + spent);
      if (!best || loss < best.loss - 1e-9 || !x.each) best = { loss, used: fit.slice(0, k + 1), day };
    }
    const { used } = best;
    day = best.day;
    const took = s.fame / day;
    days += took;
    for (const x of used) {
      const n = took * x.w.room;
      cost += n * Math.max(0, x.w.cost);
      const key = `${x.w.how} ${x.w.i}`;
      parts.set(key, { w: x.w, n: (parts.get(key)?.n || 0) + n });
    }
  }
  return { cost, days, parts: [...parts.values()].sort((a, b) => b.n * b.w.fame - a.n * a.w.fame) };
}

/** Everything that gives a spec its fame, and what one costs: the cheapest few of each tier. */
function waysTo(p, { node, steps }, q) {
  const { game } = p;
  const feeds = game.recipes.filter((r) => r.feeds?.includes(node.id) && r.fame > 0 && steps.some((s) => r.tier >= s.from && r.tier <= Math.min(s.to, s.tier)));
  const rows = new Map(craft.find(p, { groups: GROUPS, only: feeds, losing: true, by: 'each', sell: q.sell }).map((r) => [r.i, r]));
  const ways = [];
  const seen = new Set();
  for (const recipe of feeds) {
    const i = game.byId.get(recipe.out);
    if (seen.has(i)) continue;
    seen.add(i);
    const row = rows.get(i);
    if (row) ways.push({ i, how: 'craft', tier: recipe.tier, fame: recipe.fame, cost: -row.profit, room: row.units, row });
    // Equipment, meals and potions can be studied, which takes the item and gives most of its fame again. Ingredients cannot.
    if (recipe.group === 'gear' || /_(MEAL|POTION)_/.test(recipe.out)) {
      const b = p.buyAnywhere(i);
      if (b) ways.push({ i, how: 'study', tier: recipe.tier, fame: recipe.fame / recipe.n * game.constants.studyFame, cost: b.cost + p.stationFee(recipe.iv, 1, recipe.tier), room: p.room(b.vol), buy: b });
    }
  }
  const out = [];
  for (let t = 1; t <= 8; t++) out.push(...ways.filter((w) => w.tier === t).sort((a, b) => a.cost / a.fame - b.cost / b.fame).slice(0, WAYS));
  return out;
}

/** What a craft really costs, once the order book has been looked at. One that only seemed to pay often does not. */
function real(p, books, w) {
  if (!w.row || !books?.has(booksFor(w.row))) return w;
  const c = check(p, books, { ...w.row, always: true, plan: { ...w.row.plan, cap: Math.min(w.row.plan.cap, Math.max(1, w.room)) } });
  return c && c.checked !== false ? { ...w, cost: -c.profit, room: Math.max(1, c.units) } : w;
}

const rest = () => new Promise(setImmediate); // Lets other requests in between.

/** The best specs to level. `ready(ids)` fetches the order books and says whether they came in time. */
export async function find({ game, market, settings, books, now }, q, ready = async () => true) {
  const me = characterOf(settings);
  const levels = me?.levels || {};
  const focus = settings.focusPerDay;
  const base = new Pricing(game, market, settings, { maxAgeHours: q.maxAgeHours, now, taxed: q.taxed });
  const priced = (some) => {
    const p = Object.create(base);
    p.s = { ...settings, budget: 1e12, focusPerDay: 1e9, characters: [{ id: 'x', name: '', points: some ? {} : me?.points || {}, levels: some || levels }], character: 'x' };
    return p;
  };
  // What each item earns for its focus, wherever that is most. How many is only limited by what sells and what fits the mount.
  const look = (p, only) => craft.find(p, { groups: GROUPS, focus: true, sell: q.sell, city: q.city, only, by: 'perFocus' }).filter((r) => !p.hides(r.i)).map((r) => ({ ...r, room: r.units }));
  const recipesOf = new Map(); // The recipes a spec helps.
  const ownOf = new Map(); // Those it helps most: the item it is named after.
  for (const r of game.recipes) {
    if (!r.focus || r.group === 'transmute') continue;
    for (const [id, points] of game.specs.sets[r.spec] || []) if (points >= 200) ownOf.set(id, [...(ownOf.get(id) || []), r]);
    for (const [id] of new Map([...(game.specs.sets[r.spec] || []), ...(game.specs.better[r.better] || [])])) {
      if (!recipesOf.has(id)) recipesOf.set(id, new Set());
      recipesOf.get(id).add(r);
    }
  }
  const verified = new Map(); // By item, place and way to sell: what the order book leaves of a result, or null.
  const truth = (p, r) => {
    if (!books || !books.has(booksFor(r))) return r;
    const key = `${r.i} ${r.from} ${r.supply} ${r.to} ${r.how}`;
    if (!verified.has(key)) {
      const c = check(p, books, { ...r, plan: { ...r.plan, cap: Math.min(r.plan.cap, Math.max(1, r.room)) } });
      verified.set(key, c && c.checked !== false ? { part: c.profit / r.profit, room: c.units } : null);
    }
    const v = verified.get(key);
    // The same share of the profit is lost to dearer materials at every level of the spec.
    return v ? { ...r, perFocus: r.perFocus * Math.min(1, v.part), room: Math.min(r.room, v.room) } : null;
  };
  const start = look(priced(), null);
  const specs = game.specs.nodes.filter((n) => n.branch !== 'FARM_FARMER' && (levels[n.id] || 0) < 100 && recipesOf.has(n.id)).map((node) => {
    const from = levels[node.id] || 0;
    const goal = q.goal === 100 ? 100 : Math.min(100, from + q.goal);
    return { node, from, goal, ...climb(game, levels, node, goal) };
  });
  const gains = (x) => {
    const p = priced(x.levels);
    // A first look only needs the items the spec is about. What it gives the rest of its group is a tenth of that.
    const mine = look(p, x.node.main ? [...recipesOf.get(x.node.id)] : ownOf.get(x.node.id) || [...recipesOf.get(x.node.id)]);
    const changed = new Set(mine.map((r) => r.i));
    x.rows = mine.sort((a, b) => b.perFocus - a.perFocus);
    return spend(start.filter((r) => !changed.has(r.i)).concat(mine), focus);
  };
  const before = spend(start, focus);
  for (const x of specs) { x.gain = gains(x) - before; await rest(); }
  specs.sort((a, b) => b.gain - a.gain);
  const top = specs.slice(0, LOOK).filter((x) => x.gain > 0);
  const plain = priced();
  for (const x of top) { x.ways = waysTo(plain, x, q); await rest(); }
  const best = [...start].sort((a, b) => b.perFocus - a.perFocus).slice(0, 40);
  const ids = new Set([...best, ...top.flatMap((x) => [...x.rows.slice(0, PER_SPEC), ...x.ways.map((w) => w.row).filter(Boolean)])].flatMap(booksFor));
  const inTime = !books || await ready([...ids]);
  // A result nobody looked up is only a guess, and guesses are nearly always too good. Without its book it does not count.
  const known = (r) => (!books || books.has(booksFor(r)) ? truth(priced(), r) : null);
  const sureStart = start.map(known).filter(Boolean);
  const today = spend(sureStart, focus);
  const out = [];
  for (const x of top) {
    const p = priced(x.levels);
    const mine = look(p, [...new Set([...recipesOf.get(x.node.id), ...(x.node.main ? [] : recipesOf.get(x.node.group) || [])])]).map((r) => (!books || books.has(booksFor(r)) ? truth(p, r) : null)).filter(Boolean);
    const changed = new Set(mine.map((r) => r.i));
    const gain = spend(sureStart.filter((r) => !changed.has(r.i)).concat(mine), focus) - today;
    if (!(gain > 0)) continue;
    const cost = price(x.ways.map((w) => real(plain, books, w)), x.steps, settings.premium, gain);
    await rest();
    const item = mine.sort((a, b) => b.perFocus * Math.min(b.room * b.focusCost, focus) - a.perFocus * Math.min(a.room * a.focusCost, focus))[0];
    out.push({ node: x.node, from: x.from, goal: x.goal, gain, cost, fame: x.steps.fame, item, back: cost ? cost.cost / gain : null, worth: cost ? gain * (HORIZON - cost.days) - cost.cost : -Infinity });
  }
  // The one that has brought most after three months, with the time and the silver it takes taken off.
  out.sort((a, b) => b.worth - a.worth || b.gain - a.gain);
  return { p: base, name: me?.name || '', any: Object.keys(levels).length > 0, today, focus, specs: out.filter((x) => x.worth > 0).slice(0, 30), looked: specs.length, pending: inTime ? 0 : 1 };
}
