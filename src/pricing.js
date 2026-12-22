// The price rules every finder shares: what something costs to buy, what is left after
// selling it, and how much of it one player can move.
import { BLACK_MARKET, CITIES, cityIndex } from './config.js';
import { ALWAYS, minutes } from './market.js';

export const QUALITY = ['', 'Normal', 'Good', 'Outstanding', 'Excellent', 'Masterpiece'];
export const GEAR = new Set(['weapon', 'equipmentitem', 'transformationweapon']);
const MIN_SOLD_PER_WEEK = 3;

/** What a sale leaves after fees. Each fee is rounded up on the whole lot, as the game does. */
export function saleNet(price, { tax, setup = 0, lot = Infinity }) {
  if (lot === Infinity) return price * (1 - tax - setup);
  const total = price * lot;
  const fee = (rate) => (rate ? Math.max(1, Math.ceil(total * rate - 1e-9)) : 0);
  return (total - fee(tax) - fee(setup)) / lot;
}

/** Share of the materials that comes back, from the summed production bonuses. */
export const returnRate = (bonus) => bonus / (1 + bonus);

export function indexGame(game) {
  game.byId = new Map(game.items.map((it, i) => [it.id, i]));
  game.gear = game.items.map((it) => GEAR.has(it.kind));
  return game;
}

export class Pricing {
  constructor(game, market, settings, { maxAgeHours = 24, now = Date.now(), taxed = true } = {}) {
    this.game = game;
    this.m = market;
    this.s = settings;
    this.nowMs = now;
    this.now = minutes(now);
    this.maxAge = maxAgeHours * 60;
    const c = game.constants;
    // Someone who does not sell on the marketplace pays no taxes on the sale. A buy order always has its setup fee.
    this.taxed = taxed;
    this.tax = taxed ? salesTax(c, settings) : 0;
    this.setup = taxed ? c.setupFee : 0;
    this.buySetup = c.setupFee;
    this.cities = settings.cities.map(cityIndex);
    this.memo = new Map();
  }

  fresh(at) {
    return at > 0 && this.now - at <= this.maxAge;
  }

  /** The player's own price, when there is one. */
  mine(side, s) {
    return this.m.own?.[side].get(s);
  }

  /** Which price a line in a calculation stands for, so the page can offer to change it. `x` comes from buy or sells. */
  ref({ side, city, q = 1, price }, i) {
    const s = side === 'npc' ? this.m.slot(i, 0, 1) : this.m.slot(i, city, q);
    const has = (k) => this.mine(k, s) !== undefined;
    // The price of an own order follows from the market prices around it, unless it was typed in itself.
    const from = { list: ['ask', 'avg'], place: ['bid', 'avg'] }[side];
    const own = has(side) ? [side] : (from || []).filter(has);
    return { i, side, city: side === 'npc' ? null : city, q, price, own };
  }

  /** A typical sale price over the last week, or 0 when too few were sold to trust it. */
  typical(s) {
    if (this.mine('avg', s)) return this.m.avg[s];
    return this.m.vol[s] * 7 >= MIN_SOLD_PER_WEEK ? this.m.avg[s] : 0;
  }

  /** Cost of one item in one city, or null. "now" takes the cheapest listing, "order" waits on a buy order. */
  buy(i, city, how = 'now', q = 1) {
    const key = `b${i},${city},${how},${q}`;
    if (this.memo.has(key)) return this.memo.get(key);
    const { m } = this;
    const s = m.slot(i, city, q);
    let out = null;
    if (this.fresh(m.askAt[s])) out = { city, q, side: 'ask', how: 'now', price: m.ask[s], cost: m.ask[s], at: m.askAt[s], vol: m.vol[s] };
    if (how === 'order') {
      const usual = this.typical(s);
      const top = this.fresh(m.bidAt[s]) ? m.bid[s] : 0;
      // Without a buy order to compare with there is no telling what it takes to be filled.
      const own = this.mine('place', s);
      if (own || (usual && top)) {
        const price = own || Math.round(Math.max(top + 1, usual * 0.7));
        const cost = price * (1 + this.buySetup);
        if (!out || cost < out.cost) out = { city, q, side: 'place', how: 'order', price, cost, at: own ? ALWAYS : m.bidAt[s], vol: m.vol[s] };
      }
    }
    const npc = this.game.npc[this.game.items[i].id];
    if (npc && city !== BLACK_MARKET) {
      const price = this.mine('npc', m.slot(i, 0, 1)) || Math.round(npc * this.s.silverFactor);
      if (!out || price < out.cost) out = { city, q, side: 'npc', how: 'npc', price, cost: price, at: this.now, vol: Infinity };
    }
    this.memo.set(key, out);
    return out;
  }

  /** The cheapest place to buy one item among the cities the player uses. */
  buyAnywhere(i, how = 'now', q = 1) {
    const key = `a${i},${how},${q}`;
    if (this.memo.has(key)) return this.memo.get(key);
    let best = null;
    for (const c of this.cities) {
      const b = this.buy(i, c, how, q);
      if (b && (!best || b.cost < best.cost)) best = b;
    }
    this.memo.set(key, best);
    return best;
  }

  /** Handing the item straight to the highest buy order. The Black Market also takes better quality than it asks for. */
  sellNow(i, city, q = 1) {
    const { m } = this;
    let best = null;
    for (let k = city === BLACK_MARKET ? 1 : q; k <= q; k++) {
      const s = m.slot(i, city, k);
      if (this.fresh(m.bidAt[s]) && (!best || m.bid[s] > best.price)) {
        best = { city, side: 'bid', how: 'now', price: m.bid[s], net: saleNet(m.bid[s], { tax: this.tax }), at: m.bidAt[s], vol: m.vol[s], q: k };
      }
    }
    return best;
  }

  /** Listing the item and waiting: just under the lowest listing, but never above what it usually sells for. */
  sellOrder(i, city, q = 1) {
    const { m } = this;
    const s = m.slot(i, city, q);
    const own = this.mine('list', s);
    const usual = this.typical(s);
    if (!usual && !own) return null;
    const listed = this.fresh(m.askAt[s]) ? m.ask[s] : 0;
    const price = own || Math.floor(listed ? Math.min(listed - 1, usual) : usual);
    if (price < 1) return null;
    return { city, side: 'list', how: 'order', price, net: saleNet(price, { tax: this.tax, setup: this.setup }), at: own ? ALWAYS : listed ? m.askAt[s] : this.now, vol: m.vol[s], q, own: !!own };
  }

  /** Every way to sell an item, best first. */
  sells(i, q = 1) {
    const key = `s${i},${q}`;
    if (this.memo.has(key)) return this.memo.get(key);
    const out = [];
    const where = this.game.gear[i] ? [BLACK_MARKET, ...this.cities] : this.cities;
    for (const c of where) {
      const now = this.sellNow(i, c, q);
      const order = this.sellOrder(i, c, q);
      if (now) out.push(now);
      if (order) out.push(order);
    }
    out.sort((a, b) => b.net - a.net);
    this.memo.set(key, out);
    return out;
  }

  bestSell(i, { how = 'any', where = 'any', city, q = 1 } = {}) {
    return this.sells(i, q).find((s) => (how === 'any' || s.how === how)
      && (where === 'any' || (where === 'city' && s.city === city) || (where === 'bm' && s.city === BLACK_MARKET)
        || (where === 'nobm' && s.city !== BLACK_MARKET))) || null;
  }

  /** What weight and daily sales allow in one day. `most` is a limit the caller worked out itself. */
  cap({ weight = 0, vol = Infinity, moved = false, most = 1e6 }) {
    let n = Math.min(most, moved && weight > 0 ? this.s.carry / weight : 1e6);
    if (n < 1) return 0;
    n = Math.min(n, Math.max(1, vol * this.s.marketShare / 100));
    return Math.max(1, Math.floor(n));
  }

  /** The same, limited by the silver there is to spend. */
  units({ cost, ...rest }) {
    return Math.min(this.cap(rest), cost > 0 ? Math.floor(this.s.budget / cost) : Infinity);
  }

  focusCost(base, spec) {
    return base / this.game.constants.focusBase ** ((this.s.specs[spec] || 0) / 100);
  }

  /** Extra production bonus from today's events, by crafting category. */
  dailyBonus(cat) {
    let sum = 0;
    for (const f of this.m.festivities) {
      const d = this.game.daily[f.name];
      if (d && d.cat === cat && f.start <= this.nowMs && this.nowMs < f.end) sum += d.value;
    }
    return sum;
  }

  stationFee(itemValue, count, tier, rate = this.s.stationFee) {
    const c = this.game.constants;
    return tier <= c.freeTier ? 0 : itemValue * c.nutrition * count * rate / 100;
  }

  age(at) {
    return Math.max(0, this.now - at);
  }
}

export const salesTax = (constants, settings) => (settings.premium ? constants.salesTax / 2 : constants.salesTax);
export const place = (c) => CITIES[c];

/** Wording shared by the ledgers. */
export const buyText = (b, name, n) => `${n === undefined ? '' : `${round(n)} × `}${name}, ${{
  now: 'bought', order: 'by buy order', npc: 'from the merchant',
}[b.how]} in ${place(b.city)}`;
export const round = (n) => Number(n.toFixed(n < 10 ? 2 : 1));

/** One ledger line for a sale, before taxes. `price` is the average reached, when known. */
export const saleLine = (p, sell, i, name, n = 1, price = sell.price) => ({
  text: `${round(n)} × ${name}, ${sell.how === 'now' ? 'to buy orders' : 'by sell order'} in ${place(sell.city)}`, silver: price * n, ref: p.ref(sell, i),
});

/** The market taxes on some sales: sales tax on all of them, the setup fee on those that were listed. */
export function taxLines(p, sales) {
  if (!p.taxed) return [{ text: 'Market taxes are not counted', silver: 0 }];
  const sum = (some) => some.reduce((s, x) => s + x.silver, 0);
  const listed = sum(sales.filter((x) => x.how === 'order'));
  return [
    { text: `Sales tax ${pct(p.tax)}`, silver: -sum(sales) * p.tax },
    ...(listed ? [{ text: `Setup fee ${pct(p.setup)}`, silver: -listed * p.setup }] : []),
  ];
}

/** Ledger lines for selling one kind of item: the price, then each fee on its own line. */
export function sellLines(p, sell, i, name, n = 1, price = sell.price) {
  const line = saleLine(p, sell, i, name, n, price);
  return [line, ...taxLines(p, [{ how: sell.how, silver: line.silver }])];
}
export const pct = (x) => `${Number((x * 100).toFixed(1))}%`;
