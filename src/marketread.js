// What a page of the market and a mail about a trade look like in the messages of the game server.
import { CLUSTER_CITY, CLUSTER_MARKET } from './config.js';

const MAIL = /^(MARKETPLACE|BLACKMARKET)_(SELL|BUY)ORDER_(FINISHED|EXPIRED)_SUMMARY$/;
const ITEM = /^[A-Z0-9_]{2,80}(@\d)?$/;
const SILVER = 10_000; // Silver is sent in ten-thousandths.
const texts = (x) => Array.isArray(x) && x.every((t) => typeof t === 'string');

/** The city whose market this is. Null for every other place, the markets of the portal towns included: those are apart. */
export const marketAt = (place) => (typeof place === 'string' && Object.hasOwn(CLUSTER_MARKET, place) ? CLUSTER_MARKET[place] : null);

/**
 * The orders on one page of the market, in the order the game shows them, or null when it is another message.
 * Each is { id, item, q, offer, price, amount, place, by }: `offer` is a sell order, `place` is only there in some markets,
 * and `by` is whose order it is. That goes no further than telling the player's own orders apart.
 */
export function ordersIn(v) {
  if (!texts(v[0]) || !v[0].length || !v[0][0].startsWith('{')) return null;
  const out = [];
  for (const text of v[0]) {
    let o;
    try { o = JSON.parse(text); } catch { return null; }
    const price = Number(o?.UnitPriceSilver) / SILVER;
    if (!ITEM.test(o?.ItemTypeId) || !(price > 0) || !(o.Amount > 0) || !['offer', 'request'].includes(o.AuctionType)) continue;
    const q = Number(o.QualityLevel);
    out.push({ id: o.Id, item: o.ItemTypeId, q: q >= 1 && q <= 5 ? q : 1, offer: o.AuctionType === 'offer', price: Math.round(price), amount: o.Amount, place: typeof o.LocationId === 'string' ? o.LocationId : '', by: (o.AuctionType === 'offer' ? o.SellerName : o.BuyerName) || '' });
  }
  return out.length ? out : null;
}

/**
 * Whether a page is the list of the player's own orders. It looks like any other page, but says nothing about what is cheapest.
 * Without a name to go by: one seller with several kinds of things on one page is never the market.
 */
export function isOwn(orders, name) {
  const [{ by }] = orders;
  if (!by || orders.some((o) => o.by !== by)) return false;
  return name ? by === name : new Set(orders.map((o) => o.item)).size > 1;
}

const ms = (ticks) => Math.round(ticks / 10_000 - 62_135_596_800_000); // .NET counts in 100 ns steps since year 1.

/** The list of mails: for each one about a trade its number and { kind, black, done, place, at }. */
export function mailListIn(v) {
  const [ids, places, types, at] = [v[3], v[6], v[10], v[11]];
  if (!Array.isArray(ids) || !texts(places) || !texts(types) || !Array.isArray(at) || !ids.length) return null;
  if ([places, types, at].some((x) => x.length !== ids.length) || !types.some((t) => /^[A-Z_]{5,}$/.test(t))) return null;
  const out = [];
  ids.forEach((id, k) => {
    const [, where, kind, how] = MAIL.exec(types[k]) || [];
    if (where) out.push([id, { kind: kind === 'SELL' ? 'sold' : 'bought', black: where === 'BLACKMARKET', done: how === 'FINISHED', place: places[k], at: ms(at[k]) }]);
  });
  return out;
}

/**
 * A mail about a buy or sell order that is done or ran out. `silver` is what it was worth in all, before taxes.
 * Done: amount|item|silver|each. Ran out: amount|of|silver|item, where the silver of a buy order is what came back.
 */
export function mailIn(v, known) {
  if (!Number.isInteger(v[0]) || typeof v[1] !== 'string' || !known.has(v[0])) return null;
  const about = known.get(v[0]);
  const p = v[1].split('|');
  const [amount, item, money, of] = about.done ? [Number(p[0]), p[1], Number(p[2]), Number(p[0])] : [Number(p[0]), p[3], Number(p[2]), Number(p[1])];
  if (!ITEM.test(item || '') || ![amount, money, of].every((n) => Number.isFinite(n) && n >= 0)) return null;
  let silver = money / SILVER;
  // A buy order that ran out only says what was not spent, so the price follows from the rest of it.
  if (about.kind === 'bought' && !about.done) silver = of > amount ? silver / (of - amount) * amount : 0;
  const city = about.black ? 'Black Market' : marketAt(about.place) || CLUSTER_CITY[about.place] || '';
  return { id: v[0], kind: about.kind, item, amount, of, silver: Math.round(silver), city: city === 'Black Market' && !about.black ? 'Caerleon' : city, at: about.at };
}
