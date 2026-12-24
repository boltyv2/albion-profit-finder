// The price rules every finder shares: what something costs to buy, what is left after
// selling it, and how much of it one player can move.
import { BLACK_MARKET, CAERLEON, CITIES, cityIndex, FRESH_HOURS, OLD_COUNTS } from './config.js';
import { ALWAYS, minutes } from './market.js';
import { characterOf } from './settings.js';
import { focusEach, pointsFrom, qualityShares } from '../public/calc.js';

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
    // The Black Market's buy orders are gone within hours, so one limit counts for them on every page.
    this.buyersAge = Math.min(this.maxAge, (settings.bmHours ?? FRESH_HOURS) * 60);
    const c = game.constants;
    // Someone who does not sell on the marketplace pays no taxes on the sale. A buy order always has its setup fee.
    this.taxed = taxed;
    this.tax = taxed ? salesTax(c, settings) : 0;
    this.setup = taxed ? c.setupFee : 0;
    this.buySetup = c.setupFee;
    this.cities = settings.cities.map(cityIndex);
    this.risk = Math.min(1, Math.max(0, (settings.risk || 0) / 100));
    this.hidden = new Set(settings.hidden);
    this.memo = new Map();
    this.bought = new Map(); // The same for what things cost, which is asked for most.
  }

  fresh(at, most = this.maxAge) {
    return at > 0 && this.now - at <= most;
  }

  /** What a profit counts for next to others: less when it rests on a price from `at` that may be gone by now. */
  weigh(profit, at) {
    return profit > 0 && this.now - at > FRESH_HOURS * 60 ? profit * OLD_COUNTS : profit;
  }

  /** Whether the player never wants to see this item again. */
  hides(i) {
    return this.hidden.size > 0 && this.hidden.has(this.game.items[i].id);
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
    // When it was seen. A price that nobody has listed right now goes by the sales of the week.
    const at = side === 'npc' || side === 'avg' ? 0 : this.m[{ ask: 'askAt', list: 'askAt', bid: 'bidAt', place: 'bidAt' }[side]][s];
    return { i, side, city: side === 'npc' ? null : city, q, price, own, at: has(side) ? ALWAYS : at };
  }

  /** A typical sale price over the last week, or 0 when too few were sold to trust it. */
  typical(s) {
    if (this.mine('avg', s)) return this.m.avg[s];
    return this.m.vol[s] * 7 >= MIN_SOLD_PER_WEEK ? this.m.avg[s] : 0;
  }

  /** Cost of one item in one city, or null. "now" takes the cheapest listing, "order" waits on a buy order. */
  buy(i, city, how = 'now', q = 1) {
    const { m } = this;
    const s = m.slot(i, city, q);
    const key = how === 'order' ? -1 - s : s;
    const known = this.bought.get(key);
    if (known !== undefined) return known;
    let out = null;
    if (this.fresh(m.askAt[s])) out = { city, q, side: 'ask', how: 'now', price: m.ask[s], cost: m.ask[s], at: m.askAt[s], vol: m.vol[s] };
    if (how === 'order') {
      const own = this.mine('place', s);
      const price = this.orderPrice(s);
      if (price) {
        const cost = price * (1 + this.buySetup);
        if (!out || cost < out.cost) out = { city, q, side: 'place', how: 'order', price, cost, at: own ? ALWAYS : m.bidAt[s], vol: m.vol[s] };
      }
    }
    const price = city === BLACK_MARKET ? 0 : this.merchant(i);
    if (price && (!out || price < out.cost)) out = { city, q, side: 'npc', how: 'npc', price, cost: price, at: this.now, vol: Infinity };
    this.bought.set(key, out);
    return out;
  }

  /** What it takes for a buy order to be filled, or 0 when there is no buy order or no sales to compare with. */
  orderPrice(s) {
    const own = this.mine('place', s);
    if (own) return own;
    const usual = this.typical(s);
    const top = this.fresh(this.m.bidAt[s]) ? this.m.bid[s] : 0;
    return usual && top ? Math.round(Math.max(top + 1, usual * 0.7)) : 0;
  }

  /** What the merchant asks, or 0 when no merchant sells it. */
  merchant(i) {
    const npc = this.game.npc[this.game.items[i].id];
    return npc ? this.mine('npc', this.m.slot(i, 0, 1)) || Math.round(npc * this.s.silverFactor) : 0;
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
    const most = city === BLACK_MARKET ? this.buyersAge : this.maxAge;
    let best = null;
    for (let k = city === BLACK_MARKET ? 1 : q; k <= q; k++) {
      const s = m.slot(i, city, k);
      if (this.fresh(m.bidAt[s], most) && (!best || m.bid[s] > best.price)) {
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

  /** How much of what is carried from one market to another arrives, on average. `null` is a place without a market. */
  safe(from, to) {
    return this.risk && isRisky(from, to) ? 1 - this.risk : 1;
  }

  /**
   * The ways to sell an item that are asked for, best first. With `from`, what gets lost on the way there is counted,
   * and `legs` is how much of it is left before that.
   */
  waysToSell(i, { from, legs = 1, ...wanted } = {}) {
    const ways = this.waysWanted(i, wanted);
    if (!this.risk || (from === undefined && legs === 1)) return ways;
    return ways.map((w) => {
      const safe = legs * (from === undefined ? 1 : this.safe(from, w.city));
      return safe === 1 ? w : { ...w, net: w.net * safe, safe };
    }).sort((a, b) => b.net - a.net);
  }

  waysWanted(i, { how = 'any', where = 'any', city, q = 1 } = {}) {
    return this.sells(i, q).filter((s) => (how === 'any' || s.how === how)
      && (where === 'any' || (where === 'city' && s.city === city) || (where === 'bm' && s.city === BLACK_MARKET)
        || (where === 'nobm' && s.city !== BLACK_MARKET)));
  }

  bestSell(i, wanted) {
    return this.waysToSell(i, wanted)[0] || null;
  }

  /** How many of something one player can sell in a day. One now and then always sells. */
  room(vol) {
    return Math.max(1, vol * this.s.marketShare / 100);
  }

  /**
   * Where better quality of an item sells for more than Normal does, in the same city and in the same way:
   * a list of { q, price, vol }. A better one can always be sold as a lesser one, so each is worth at least the one before it.
   */
  betterPrices(i, { city, how, price: normal }) {
    const key = `x${i},${city},${how},${normal}`;
    if (this.memo.has(key)) return this.memo.get(key);
    const out = [];
    let best = normal;
    for (let q = 2; q <= this.game.items[i].q; q++) {
      const w = how === 'now' ? this.sellNow(i, city, q) : this.sellOrder(i, city, q);
      // A silver more is not worth a word.
      if (w && w.q === q && w.price > best * 1.01) { best = w.price; out.push({ q, price: w.price, vol: w.vol, sell: w }); }
    }
    this.memo.set(key, out);
    return out;
  }

  /** The chance of each quality when this is crafted, from the specs of the character in use. */
  qualityOf(recipe, focus) {
    const c = this.game.constants;
    const points = pointsFrom(this.game.specs.better[recipe.better], characterOf(this.s)?.levels) + (focus ? c.focusQuality : 0);
    const key = `q${points}`;
    if (!this.memo.has(key)) this.memo.set(key, qualityShares(points, c.quality));
    return this.memo.get(key);
  }

  /** What weight and daily sales allow in one day. `most` is a limit the caller worked out itself. */
  cap({ weight = 0, vol = Infinity, moved = false, most = 1e6 }) {
    let n = Math.min(most, moved && weight > 0 ? this.s.carry / weight : 1e6);
    if (n < 1) return 0;
    n = Math.min(n, this.room(vol));
    return Math.max(1, Math.floor(n));
  }

  /** The same, limited by the silver there is to spend. */
  units({ cost, ...rest }) {
    return Math.min(this.cap(rest), cost > 0 ? Math.floor(this.s.budget / cost) : Infinity);
  }

  /** Focus efficiency for one item, from the specs of the character in use. `spec` is what the game data says counts for it. */
  focusPoints(spec, cat) {
    const me = characterOf(this.s);
    // Points that were typed in per category, as it was up to version 1.3, count until there are levels.
    return pointsFrom(this.game.specs.sets[spec], me?.levels) || me?.points[cat] || 0;
  }

  focusCost(base, spec, cat) {
    return focusEach(base, this.focusPoints(spec, cat), this.game.constants.focusBase);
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

const LAWLESS = new Set([BLACK_MARKET, CAERLEON]);
/** Whether the way from one market to another goes through full-loot zones. */
export const isRisky = (a, b) => {
  if (a === b || (LAWLESS.has(a) && LAWLESS.has(b))) return false; // The Black Market stands in Caerleon.
  return a === null || b === null || LAWLESS.has(a) || LAWLESS.has(b);
};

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

/** What is lost on the way to where things are sold, on average. `sales` are { how, silver, safe }, before taxes. */
export function lossLines(p, sales) {
  const lost = sales.reduce((s, x) => s + x.silver * (1 - p.tax - (x.how === 'order' ? p.setup : 0)) * (1 - (x.safe ?? 1)), 0);
  return lost ? [{ text: 'Lost on the way, on average', note: `You said you lose ${pct(p.risk)} of the trips through full-loot zones`, silver: -lost }] : [];
}

/** Ledger lines for selling one kind of item: the price, then each fee on its own line. `more` are lines for what is sold with it. */
export function sellLines(p, sell, i, name, n = 1, price = sell.price, more = []) {
  const lines = [saleLine(p, sell, i, name, n, price), ...more];
  const silver = lines.reduce((s, l) => s + l.silver, 0);
  const sale = [{ how: sell.how, silver, safe: sell.safe }];
  return [...lines, ...taxLines(p, sale), ...lossLines(p, sale)];
}
export const pct = (x) => `${Number((x * 100).toFixed(1))}%`;
