// Runs a view: find, filter, check against the order book, sort and shape for the page.
import { CITIES, FRESH_HOURS, MINOR, RESTS } from '../config.js';
import { booksFor, checkPlaces } from '../depth.js';
import { Pricing } from '../pricing.js';
import { canLose, minutesOf } from '../road.js';
import * as craft from './craft.js';
import * as farm from './farm.js';
import * as flips from './flips.js';
import * as gather from './gather.js';
import * as labour from './labour.js';
import * as meld from './meld.js';
import * as trade from './trade.js';
import * as transmute from './transmute.js';

export const VIEWS = {
  flips: { finder: flips, options: {}, minVol: 0, checked: true },
  enchant: { finder: flips, options: { only: true, sell: 'any', sellWhere: 'any' }, minVol: 1, checked: true },
  trade: { finder: trade, options: {}, minVol: 1, checked: true },
  craft: { finder: craft, options: { groups: ['gear', 'mounts', 'other'] }, minVol: 1, checked: true },
  refine: { finder: craft, options: { groups: ['refining'] }, minVol: 1, checked: true },
  food: { finder: craft, options: { groups: ['food'] }, minVol: 1, checked: true },
  transmute: { finder: transmute, options: {}, minVol: 1, checked: true },
  meld: { finder: meld, options: { losing: false }, minVol: 0, checked: true },
  gather: { finder: gather, options: {}, minVol: 1, checked: true },
  farm: { finder: farm, options: {}, minVol: 1 },
  labour: { finder: labour, options: {}, minVol: 0 },
};

// Allowed values for what the page can ask for. Anything else is ignored.
const CHOICES = {
  buy: ['now', 'order'], sell: ['any', 'now', 'order'], sellWhere: ['any', 'city', 'bm', 'nobm'], buyWhere: ['city', 'any'],
  route: ['any', 'travel', 'same'], city: ['any', ...CITIES.slice(1), 'island', ...RESTS],
};
// One of the player's own places. One that is not in their list finds nothing.
const MINE = /^(hideout|island):[a-z0-9]{1,12}$/;
const SORTS = {
  total: (r) => r.total, profit: (r) => r.profit, roi: (r) => r.roi, perFocus: (r) => r.perFocus || 0, vol: (r) => r.vol ?? Infinity,
  age: (r) => -r.age, cost: (r) => -r.cost, perKg: (r) => r.perKg || 0, perHour: (r) => r.perHour ?? -Infinity, lose: (r) => r.lose ?? Infinity,
};
const CHECK_TOP = 120;
const A_LIST = 10; // A shorter one is a glance at the best, not a list to go through.

/** What follows from the numbers of a result: how good and how old they are, how long it takes and what can go wrong. */
export function judge(p, r) {
  r.roi = r.cost > 0 ? r.profit / r.cost : 0;
  r.age = p.age(r.at);
  // Good enough to count on. Anything older has to be looked at in the game first.
  r.fresh = r.checked !== false && r.age <= FRESH_HOURS * 60;
  r.minutes = minutesOf(p.s, r);
  r.perHour = r.minutes && r.total / r.minutes * 60;
  r.lose = canLose(r);
  return r;
}

/** The prices of a result that are old enough to look at in the game first, the ones with most silver behind them on top. */
export function oldPrices(p, r) {
  const { plan } = r;
  const seen = new Set();
  // Better quality and journals come on top of the deal, which does not stand or fall with their prices.
  const counts = (ref) => !plan?.sale.id || (p.game.items[ref.i].id === plan.sale.id && ref.q === plan.sale.q) || [...plan.needs, ...(r.orders || [])].some((x) => x.id === p.game.items[ref.i].id);
  return r.lines(r.actual).filter(({ ref, silver }) => ref?.at && p.age(ref.at) > FRESH_HOURS * 60 && Math.abs(silver) > MINOR * r.profit && counts(ref))
    .sort((a, b) => Math.abs(b.silver) - Math.abs(a.silver)).map((l) => l.ref).filter((x) => { const k = `${x.side} ${x.i} ${x.q} ${x.city}`; return !seen.has(k) && seen.add(k); });
}

/**
 * The first `n` of a sorted list, those with fresh prices on top. Old ones keep a third of a long list, because the best of them
 * are worth a look in the game. A short one has a place for them when nothing fresh is as good.
 */
export function freshFirst(rows, n) {
  const fresh = rows.filter((r) => r.fresh);
  const old = rows.filter((r) => !r.fresh);
  const kept = Math.max(n - fresh.length, n >= A_LIST ? Math.floor(n / 3) : fresh.length && old[0]?.total > fresh[0].total ? 1 : 0);
  const some = old.slice(0, kept);
  return [...fresh.slice(0, n - some.length), ...some];
}

export function readQuery(view, q) {
  const options = { ...VIEWS[view].options };
  for (const [k, allowed] of Object.entries(CHOICES)) if (allowed.includes(q[k])) options[k] = q[k];
  if (MINE.test(q.city)) options.city = q.city;
  if (q.focus === '1') options.focus = true;
  if (q.enchant === '0') options.enchant = false;
  if (q.losing === '1') options.losing = true;
  for (const k of ['quality', 'journals']) if (q[k] === '0') options[k] = false;
  if (q.tax === '0') options.tax = false;
  const n = (k, fallback) => (q[k] !== undefined && q[k] !== '' && Number.isFinite(Number(q[k])) ? Number(q[k]) : fallback);
  const list = (k) => (q[k] ? String(q[k]).split(',').map(Number).filter(Number.isInteger) : null);
  return {
    options,
    maxAgeHours: Math.min(168, Math.max(0.25, n('age', VIEWS[view].finder.maxAgeHours))),
    tiers: list('tiers'), enchants: list('ench'), text: String(q.text || '').trim().toLowerCase().slice(0, 60),
    from: CITIES.indexOf(q.from), to: CITIES.indexOf(q.to), shop: String(q.shop || ''), fragment: String(q.fragment || ''), key: String(q.key || ''),
    minVol: n('vol', VIEWS[view].minVol), minRoi: n('roi', 0) / 100, sort: SORTS[q.sort] ? q.sort : 'total',
    limit: Math.min(300, Math.max(1, n('limit', 100))),
  };
}

/** Waits for something, but not longer than this many milliseconds. Says whether it was in time. */
export async function inTime(job, ms) {
  if (ms === Infinity) return job.then(() => true);
  let timer;
  const late = new Promise((r) => { timer = setTimeout(r, Math.max(0, ms), false); });
  try {
    return await Promise.race([job.then(() => true), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * until: when to stop waiting for the order books. What is not checked by then is marked as such, and `pending` says how
 * many that are. The books keep coming in, so asking again later gives the checked result.
 * @returns {{rows: object[], found: number, pending: number, error?: string}}
 */
export async function run(view, query, { game, market, settings, books, now, until = Infinity }) {
  const q = readQuery(view, query);
  const v = VIEWS[view];
  const p = new Pricing(game, market, settings, { maxAgeHours: q.maxAgeHours, now, taxed: q.options.tax !== false });
  let rows = v.finder.find(p, q.options).filter((r) => (!q.key || keyOf(game, r) === q.key) && !p.hides(r.i) && keep(game, r, q));
  let plan;
  if (v.finder.plan) {
    if (!q.key) plan = v.finder.plan(p, rows, q.options, q.shop);
    rows = bestOfEach(rows);
    for (const r of plan || []) judge(p, r);
  }
  for (const r of rows) judge(p, r);
  const by = (a, b) => SORTS[q.sort](b) - SORTS[q.sort](a) || b.total - a.total;
  rows.sort(by);
  let found = rows.length;
  let error;
  let ready = true;
  if (v.checked && books) {
    const top = freshFirst(rows, Math.max(CHECK_TOP, q.limit));
    const ids = top.flatMap(booksFor);
    try {
      ready = await inTime(books.load(settings.server, ids), until - Date.now());
    } catch (err) {
      error = err.message;
    }
    rows = top.map((r) => (books.has(booksFor(r)) ? checkPlaces(p, books, r) : { ...r, unchecked: true })).filter(Boolean);
    for (const r of rows) judge(p, r); // It may have moved to another city, with prices of another age.
    rows = rows.filter((r) => r.always || r.roi >= q.minRoi);
    rows.sort(by);
    if (found <= top.length) found = rows.length;
  }
  // The same result can be reached from two starting points. The first one is the better one.
  const seen = new Set();
  rows = freshFirst(rows.filter((r) => !seen.has(keyOf(game, r)) && seen.add(keyOf(game, r))), q.limit).map((r) => shape(game, p, r));
  return { found, error, pending: ready ? 0 : rows.filter((r) => r.unchecked).length, rows, plan: plan?.length ? plan.map((r) => shape(game, p, r)) : undefined };
}

/** The best island for each crop or journal. */
function bestOfEach(rows) {
  const best = new Map();
  for (const r of rows) {
    const b = best.get(r.key);
    // Where it makes no difference, the journal had better come from the same city.
    if (!b || r.total > b.total || (r.total === b.total && b.supply && !r.supply)) best.set(r.key, r);
  }
  return [...best.values()];
}

const FALLING = -0.1; // A price that has come down this much is worth a warning.
const keyOf = (game, r) => r.key || `${game.items[r.i].id}-${r.q}`;

function keep(game, r, q) {
  const it = game.items[r.i];
  if (q.tiers && !q.tiers.includes(r.tier ?? it.tier)) return false;
  if (q.enchants && !q.enchants.includes(it.ench)) return false;
  if (q.from >= 0 && r.from !== q.from) return false;
  if (q.to >= 0 && r.to !== q.to) return false;
  if (q.shop && ![it.shop, r.group, r.cat, r.mode, r.aspect].includes(q.shop)) return false;
  if (q.fragment && r.fragment !== q.fragment) return false;
  if (q.text && !`${r.name || ''} ${it.name} ${r.tag || ''}`.toLowerCase().includes(q.text)) return false;
  // Selling straight to a buy order needs no daily sales; listing does.
  if (q.minVol && r.how === 'order' && r.vol < q.minVol) return false;
  return !(q.minRoi && r.profit / r.cost < q.minRoi);
}

/** A result the way the page gets it: whole names, rounded silver, and no more than it shows. */
export function shape(game, p, r) {
  const it = game.items[r.i];
  const silver = (x) => (x === undefined ? undefined : Math.round(x * 100) / 100);
  const ref = ({ i, city, at, ...x }) => ({ ...x, age: at ? p.age(at) : undefined, id: game.items[i].id, name: game.items[i].name, graded: game.items[i].q > 1, city: city === null ? '' : CITIES[city] });
  const listing = (b) => { const i = game.byId.get(b.id); return ref(p.ref({ side: 'ask', city: b.city, q: b.q, price: p.m.ask[p.m.slot(i, b.city, b.q)] }, i)); };
  // Goods that are getting cheaper bring less than the average of the week says.
  const trend = r.to >= 0 && r.plan?.sale.id ? p.m.trend[p.m.slot(game.byId.get(r.plan.sale.id), r.to, r.plan.sale.q)] : 0;
  return {
    key: keyOf(game, r), id: it.id, name: r.name || it.name, tier: it.tier, ench: it.ench, q: r.q, maxQ: it.q, shop: it.shop,
    from: r.where || (r.from >= 0 ? CITIES[r.from] : null), flag: r.flag, phrase: r.phrase, supply: r.supply, to: r.to >= 0 ? CITIES[r.to] : null, how: r.how, tag: r.tag || '', note: r.note || '',
    cost: silver(r.cost), gross: silver(r.gross), price: silver(r.plan?.sale.relist ? r.gross : r.plan?.sale.price), net: silver(r.net), profit: silver(r.profit), roi: Math.round(r.roi * 1e4) / 1e4,
    units: r.units, total: Math.round(r.total), age: r.age, vol: Number.isFinite(r.vol) ? Math.round(r.vol * 10) / 10 : null,
    makes: r.makes, load: r.load, perKg: silver(r.perKg), perFocus: silver(r.perFocus), focusCost: silver(r.focusCost), focused: r.focused, days: r.days, ground: r.ground?.id, places: r.ground?.mine ? r.ground.places : undefined,
    fresh: r.fresh, old: r.fresh === false ? oldPrices(p, r).map(ref) : undefined, minutes: r.minutes, perHour: r.perHour && Math.round(r.perHour), lose: r.lose, falling: trend <= FALLING ? trend : undefined,
    crew: r.crew?.kind && { name: r.crew.name, tier: r.crew.tier }, checked: r.checked ?? null, unchecked: r.unchecked, sellDown: r.sellDown,
    journals: r.journals, buys: r.buys?.map((b, k) => ({ ...b, each: silver(r.actual?.paid[k]), city: CITIES[b.city], name: game.items[game.byId.get(b.id)].name, ref: listing(b) })),
    // What is bought by placing an order of your own, for all units together.
    orders: r.orders?.map((o) => ({ id: o.id, city: CITIES[o.city], amount: Math.ceil(o.n * r.units - 1e-9), each: silver(o.each) })),
    spent: silver(r.spent), earned: silver(r.earned), lines: r.lines(r.actual).map((l) => ({ ...l, silver: silver(l.silver), ref: l.ref && ref(l.ref) })),
  };
}
