// Checks a trade against the order book: how many can really be bought and sold before the profit is gone.
import { BLACK_MARKET, CITIES } from './config.js';
import { apiGet, chunkIds, eachLimit, SOON } from './api.js';
import { minutes } from './market.js';

const KEEP = 3 * 60_000;
const SLACK = 15; // minutes a level may be older than the newest price and still count

export class Books {
  constructor(fetchFrom = apiGet) {
    this.fetchFrom = fetchFrom;
    this.byId = new Map();
    this.coming = new Map(); // What has been asked for and is not here yet.
    this.server = null;
    this.live = null; // What the player saw on the market in the game goes before the books of the price service.
  }

  /** Fetches the books that are missing or too old. Asking again for one that is on its way does not ask the API twice. */
  async load(server, ids) {
    if (server !== this.server) {
      this.byId.clear();
      this.coming.clear();
      this.server = server;
    }
    const want = [...new Set(ids)].filter((id) => !(Date.now() - (this.byId.get(id)?.at || 0) < KEEP));
    const need = want.filter((id) => !this.coming.has(id));
    if (need.length) {
      const batch = eachLimit(chunkIds(need), 3, async (chunk) => {
        const rows = await this.fetchFrom(server, `orderbook/${encodeURI(chunk.join(','))}`, { tries: 2, kind: SOON });
        if (server !== this.server) return; // Another server was picked meanwhile.
        const at = Date.now();
        for (const id of chunk) this.byId.set(id, { at, rows: [] });
        for (const r of rows) this.byId.get(r.item_id)?.rows.push(r);
      }).finally(() => { for (const id of need) if (this.coming.get(id) === batch) this.coming.delete(id); });
      batch.catch(() => {}); // Whoever is still waiting hears about it below.
      for (const id of need) this.coming.set(id, batch);
    }
    await Promise.all(new Set(want.map((id) => this.coming.get(id))));
  }

  /** Whether there is a book for all of these, even one from a few minutes ago. */
  has(ids) {
    return ids.every((id) => this.byId.has(id));
  }

  /** One side of the book, best price first, without levels left over from older scans. */
  side(id, city, quality, side, newest, slot) {
    const live = this.live?.side(slot, side, newest);
    if (live) return live.map(({ price, amount }) => ({ price, amount, quality }));
    const row = this.byId.get(id)?.rows.find((r) => r.city === CITIES[city] && r.quality === quality);
    return (row?.[side] || [])
      .filter((l) => l.amount > 0 && minutes(Date.parse(l.updated_at.endsWith('Z') ? l.updated_at : `${l.updated_at}Z`)) >= newest - SLACK)
      .map((l) => ({ price: l.price, amount: l.amount, quality }))
      .sort((a, b) => (side === 'sell' ? a.price - b.price : b.price - a.price));
  }
}

/** Silver for `amount` items taken from the best price and on, or NaN when there are not that many. */
export function walk(levels, amount) {
  let left = amount;
  let sum = 0;
  for (const l of levels) {
    if (left <= 1e-9) break;
    const take = Math.min(left, l.amount);
    sum += take * l.price;
    left -= take;
  }
  return left <= 1e-9 ? sum : NaN;
}
/** What `amount` items bring above `over` each, from the levels that pay more than that. */
export function beyond(levels, amount, over) {
  let left = amount;
  let sum = 0;
  for (const l of levels) {
    if (left <= 1e-9 || l.price <= over) break;
    const take = Math.min(left, l.amount);
    sum += take * (l.price - over);
    left -= take;
  }
  return sum;
}
const amountOf = (levels) => levels.reduce((s, l) => s + l.amount, 0);

/**
 * The number of units that earns the most, buying everything needed from the listings that are there.
 *  needs: [{ levels, n, first }]   what one unit takes, each from its own book side. `first` is what has to be
 *         there on top for the first unit and comes back afterwards, as crafting returns do
 *  fixed: silver per unit that does not change with the amount (fees, materials bought by buy order)
 *  bids + made: sell to these buy orders, `made` items per unit
 *  net: or a fixed income per unit, when the result is listed instead
 *  extras: more income on top, each { levels, n, over, keep }: `n` a unit, for what the levels pay above `over`, as far as they go
 *  always: work out one unit even when it loses silver
 *  relist: { price, keep } when listing in the city you bought in: the next listing up is the one to stay under
 * Between two price steps the profit is a straight line, so only the steps themselves have to be tried.
 */
export function fill({ needs, fixed = 0, bids = null, made = 1, net = 0, keep = 1, relist = null, budget = Infinity, cap = Infinity, always = false, extras = [] }) {
  let max = cap;
  for (const need of needs) max = Math.min(max, (amountOf(need.levels) - (need.first || 0)) / need.n);
  if (bids) max = Math.min(max, amountOf(bids) / made);
  max = Math.floor(max + 1e-9);
  const spent = (k) => k * fixed + needs.reduce((s, need) => s + walk(need.levels, k * need.n), 0);
  const extra = (k) => extras.map((x) => beyond(x.levels, k * x.n, x.over) * x.keep);
  const earned = (k) => extra(k).reduce((s, x) => s + x, sales(k));
  const sales = (k) => {
    if (bids) return walk(bids, k * made) * keep;
    if (!relist) return k * net;
    let seen = 0;
    const next = needs[0].levels.find((l) => (seen += l.amount) > k);
    // Behind a price the player typed in there is no telling what the next listing asks.
    return k * Math.min(relist, next && !next.own ? next.price - 1 : relist) * keep;
  };
  if (Number.isFinite(budget)) {
    let lo = 0;
    let hi = Number.isFinite(max) ? max : Math.ceil(budget / Math.max(1, spent(1)));
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (spent(mid) <= budget) lo = mid;
      else hi = mid - 1;
    }
    max = lo;
  }
  if (!(max >= 1) || !Number.isFinite(max)) return { units: 0, spent: 0, earned: 0, profit: 0 };
  const tries = new Set([1, max]);
  const steps = (levels, n) => {
    let sum = 0;
    for (const l of levels) {
      sum += l.amount;
      const k = Math.floor(sum / n + 1e-9);
      if (k >= max) break;
      if (k >= 1) tries.add(k);
      tries.add(k + 1);
    }
  };
  for (const need of needs) steps(need.levels, need.n);
  if (bids) steps(bids, made);
  for (const x of extras) steps(x.levels, x.n);
  let best = { units: 0, spent: 0, earned: 0, profit: 0 };
  for (const k of tries) {
    const a = spent(k);
    const b = earned(k);
    if (b - a > best.profit) best = { units: k, spent: a, earned: b, profit: b - a };
  }
  if (always && !best.units) best = { units: 1, spent: spent(1), earned: earned(1), profit: earned(1) - spent(1) };
  if (extras.length && best.units) best.extra = extra(best.units);
  return best;
}

/** The worst price reached when taking `amount` items. */
function reach(levels, amount) {
  let left = amount;
  for (const l of levels) {
    left -= l.amount;
    if (left <= 1e-9) return l.price;
  }
  return levels.at(-1)?.price;
}

/** Item ids whose order books a row depends on. */
export const booksFor = (row) => (row.plan ? [...row.plan.needs.map((x) => x.id), ...(row.plan.sale.how === 'now' ? [row.plan.sale.id] : [])] : []);

/** Replaces a row's estimate with what the order books support. Returns null when nothing is left to earn. */
export function check(p, books, row) {
  if (!row.plan || !booksFor(row).length) return row;
  const { needs, fixed, sale, cap } = row.plan;
  const { m } = p;
  const at = (id, city, q, times) => times[m.slot(m.index.get(id), city, q)];
  // The book cannot say how many there are at a price the player typed in, so that side sets no limit.
  // Without a limit on what buyers take, the daily sales decide, as they did when the row was planned.
  let ownBid = false;
  const side = (id, city, q, which) => {
    const slot = m.slot(m.index.get(id), city, q);
    const mine = p.mine(which === 'sell' ? 'ask' : 'bid', slot);
    if (!mine) return books.side(id, city, q, which, at(id, city, q, which === 'sell' ? m.askAt : m.bidAt), slot);
    if (which === 'buy') ownBid = true;
    return [{ price: mine, amount: Infinity, quality: q, own: true }];
  };
  const sides = needs.map((x) => ({ ...x, levels: side(x.id, x.city, x.q, 'sell') }));
  let bids = null;
  if (sale.how === 'now') {
    bids = [];
    for (let q = sale.city === BLACK_MARKET ? 1 : sale.q; q <= sale.q; q++) bids.push(...side(sale.id, sale.city, q, 'buy'));
    bids.sort((a, b) => b.price - a.price);
  }
  if (sides.some((s) => !s.levels.length) || (bids && !bids.length)) return { ...row, checked: false };
  const keep = (1 - p.tax - (bids ? 0 : p.setup)) * (sale.safe ?? 1);
  // Better quality goes to the buy orders for it, and only as many as those take. What is listed instead brings its own limit along.
  const extras = (row.plan.extras || []).map((x) => (x.levels ? x : { ...x, levels: side(sale.id, sale.city, x.q, 'buy') }));
  const r = fill({
    extras,
    needs: sides, fixed, bids, made: sale.n, net: sale.net, keep, relist: sale.relist ? sale.price : null,
    budget: p.s.budget, cap: ownBid ? Math.min(cap, row.units) : cap, always: row.always,
  });
  if (!r.units && row.always) {
    return { ...row, checked: true, units: 0, total: Math.min(0, row.profit), note: 'You can\'t buy enough for even one right now. Too few are for sale, or they cost more than the silver you have to spend.' };
  }
  if (!r.units) return null;
  return {
    ...row, checked: true, units: r.units, total: r.profit, profit: r.profit / r.units, cost: r.spent / r.units, net: r.earned / r.units,
    gross: bids || sale.relist ? (r.earned - (r.extra || []).reduce((s, x) => s + x, 0)) / r.units / keep : row.gross, spent: r.spent, earned: r.earned,
    buys: sides.map((s) => {
      const amount = r.units * s.n + (s.first || 0);
      return { id: s.id, city: s.city, q: s.q, amount: Math.ceil(amount - 1e-9), top: reach(s.levels, amount) };
    }),
    sellDown: bids ? reach(bids, r.units * sale.n) : null,
    // Average prices over the whole lot, for the ledger.
    actual: {
      paid: sides.map((s) => walk(s.levels, r.units * s.n) / (r.units * s.n)),
      extra: r.extra?.map((x) => x / r.units),
      price: bids ? walk(bids, r.units * sale.n) / (r.units * sale.n) : sale.relist ? r.earned / r.units / (1 - p.tax - p.setup) : undefined,
    },
  };
}

/** The same for a row that can be done in several places: the one that really earns the most. */
export function checkPlaces(p, books, row) {
  if (!row.others?.length) return check(p, books, row);
  const sure = (r) => (!r.units ? 0 : r.checked === false ? 1 : 2);
  return [row, ...row.others].map((r) => check(p, books, r)).filter(Boolean).sort((a, b) => sure(b) - sure(a) || b.total - a.total)[0] || null;
}
