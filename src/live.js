// Prices from the market pages the player looks at in the game. They are seconds old, so they go before what the price service has.
import { CITIES } from './config.js';
import { minutes } from './market.js';

const PAGE = 50; // The game shows this many orders at a time.
const NEXT_PAGE = 120_000; // Scrolling on happens within this time.

export class LivePrices {
  constructor() {
    this.levels = new Map(); // By side and place in the price tables: { at, list: [{ id, price, amount }] }, best first.
  }

  /**
   * Puts one page of orders into the market and into the order books. Returns how many prices it had.
   * A page starts with the best orders, so what comes first for an item is its best price. Two things are different:
   * a page that is sorted in another way and goes on, and the pages after the first.
   */
  take(market, city, orders, now = Date.now()) {
    const c = CITIES.indexOf(city);
    let taken = 0;
    for (const offer of [true, false]) {
      const page = orders.filter((o) => o.offer === offer);
      const worse = (a, b) => (offer ? a > b : a < b);
      const bestFirst = page.every((o, k) => !k || !worse(page[k - 1].price, o.price));
      const whole = orders.length < PAGE;
      const groups = new Map();
      for (const o of page) {
        const i = market.index.get(o.item);
        if (i === undefined) continue;
        const s = market.slot(i, c, o.q);
        if (!groups.has(s)) groups.set(s, []);
        groups.get(s).push({ id: o.id, price: o.price, amount: o.amount });
      }
      const [price, at] = offer ? ['ask', 'askAt'] : ['bid', 'bidAt'];
      for (const [s, list] of groups) {
        list.sort((a, b) => (offer ? a.price - b.price : b.price - a.price));
        const key = `${price}${s}`;
        const seen = this.levels.get(key);
        const recent = seen && now - seen.at < NEXT_PAGE;
        if (!bestFirst && !whole) {
          // The end of a longer list, or the mix of everything the market opens with. There may be better ones that were not shown.
          if (!market[at][s] || !worse(market[price][s], list[0].price)) continue;
        } else if (recent && seen.goesOn && worse(list[0].price, seen.list.at(-1).price - (offer ? 1 : -1)) && !list.some((x) => seen.list.some((y) => y.id === x.id))) {
          this.levels.set(key, { at: seen.at, goesOn: !whole, list: [...seen.list, ...list] });
          continue;
        }
        this.levels.set(key, { at: now, goesOn: !whole, list });
        market[price][s] = list[0].price;
        market[at][s] = minutes(now);
        market.fromGame.set(key, minutes(now));
        taken++;
      }
    }
    return taken;
  }

  /** The orders for one item, or null when they were not seen or the price service has something newer. */
  side(slot, side, newest) {
    const seen = this.levels.get(`${side === 'sell' ? 'ask' : 'bid'}${slot}`);
    return seen && minutes(seen.at) >= newest ? seen.list : null;
  }

  clear() { this.levels.clear(); }
}
