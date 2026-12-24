// For plans that do several things at once: what one of them buys or sells is not there any more for the next.
import { cityIndex } from '../config.js';
import { booksFor, check } from '../depth.js';

const key = (side, id, city, q) => `${side} ${id} ${city} ${q}`;

export class Taken {
  /** `sales` are what the player still has to sell from before: { item, q, city, how, amount }. */
  constructor(books, sales = []) {
    this.books = books;
    this.gone = new Map(); // How many of the best orders on one side of a book are used up.
    this.sold = new Map(); // How many of an item were listed for sale in a city.
    for (const x of sales) this.sell(x.item, cityIndex(x.city), x.q, x.how, x.amount);
  }

  sell(id, city, q, how, n) {
    const [map, k] = how === 'now' ? [this.gone, key('buy', id, city, q)] : [this.sold, `${id} ${city}`];
    map.set(k, (map.get(k) || 0) + n);
  }

  has(ids) { return this.books.has(ids); }

  /** The order book without what is used up. */
  side(id, city, q, which, newest, slot) {
    const levels = this.books.side(id, city, q, which, newest, slot);
    let skip = this.gone.get(key(which, id, city, q)) || 0;
    if (!skip) return levels;
    const out = [];
    for (const l of levels) {
      const amount = l.amount - Math.min(skip, l.amount);
      skip -= l.amount - amount;
      if (amount > 0) out.push({ ...l, amount });
    }
    return out;
  }

  /** How many units the daily sales still have room for. */
  room(p, row) {
    if (row.how !== 'order' || !row.plan) return Infinity;
    const { sale } = row.plan;
    if (!sale.id) return Infinity;
    return Math.max(0, p.room(row.vol) - (this.sold.get(`${sale.id} ${sale.city}`) || 0)) / sale.n;
  }

  take(row) {
    for (const b of row.buys || []) {
      const k = key('sell', b.id, b.city, b.q);
      this.gone.set(k, (this.gone.get(k) || 0) + b.amount);
    }
    const sale = row.plan?.sale;
    if (sale?.id) this.sell(sale.id, sale.city, sale.q, sale.how, row.units * sale.n);
  }
}

/**
 * As many of a result as the silver, the amount and what is left on the market allow, checked against the order book.
 * Null when there is nothing to earn, or when the books do not have what it takes.
 */
export function fit(p, taken, row, { silver, most }) {
  if (!row.plan || row.fixed) return row.spent <= silver && most >= 1 ? row : null;
  const cap = Math.floor(Math.min(row.plan.cap, most, taken.room(p, row)) + 1e-9);
  if (!(cap >= 1)) return null;
  if (!booksFor(row).length || !taken.has(booksFor(row))) {
    // Nothing to look up, or it is still on its way: then what the search found has to do.
    const units = Math.min(cap, row.units, row.cost > 0 ? Math.floor(silver / row.cost) : Infinity);
    if (!(units >= 1)) return null;
    return { ...row, units, total: row.profit * units, spent: row.cost * units, earned: row.net * units, unchecked: booksFor(row).length > 0 };
  }
  const mine = Object.create(p);
  mine.s = { ...p.s, budget: silver };
  const r = check(mine, taken, { ...row, plan: { ...row.plan, cap } });
  return r && r.checked !== false && r.units > 0 && r.total > 0 ? r : null;
}
