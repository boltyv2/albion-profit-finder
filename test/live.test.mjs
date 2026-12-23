// The market as the player sees it in the game: read from the messages, put into the prices, and kept until something newer comes.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CITIES, cityIndex } from '../src/config.js';
import { Books, check } from '../src/depth.js';
import * as flips from '../src/finders/flips.js';
import { GameReader } from '../src/gameread.js';
import { LivePrices } from '../src/live.js';
import { Log } from '../src/log.js';
import { Market, usualPrice } from '../src/market.js';
import { marketAt } from '../src/marketread.js';
import { Service } from '../src/service.js';
import { clean } from '../src/settings.js';
import { game, market, near, NOW, pricing } from './helpers.mjs';
import * as w from './photon-write.mjs';

const EU = '193.169.238.17';
let number = 100;
const order = (item, price, amount = 1, { q = 1, type = 'offer', place = null, id = ++number, by = null } = {}) => ({
  Id: id, UnitPriceSilver: price * 10_000, TotalPriceSilver: 0, Amount: amount, Tier: 4, IsFinished: false, AuctionType: type, HasBuyerFetched: false, HasSellerFetched: false,
  SellerCharacterId: null, SellerName: by, BuyerCharacterId: null, BuyerName: null, ItemTypeId: item, ItemGroupTypeId: item.replace(/@\d$/, ''), EnchantmentLevel: 0, QualityLevel: q, Expires: '2027-01-20T10:00:00', ReferenceId: 'x', LocationId: place,
});
function listen() {
  const got = { orders: [], trades: [], locked: 0 };
  const r = new GameReader({ order: () => [], onSpecs() {}, onOrders: (x) => got.orders.push(x), onTrade: (x) => got.trades.push(x), onLocked: () => { got.locked++; } });
  return { got, say: (...messages) => r.packet(EU, 50000, w.packet(...messages.map(w.reliable))), piece: (p) => r.packet(EU, 50000, p) };
}
const read = (list) => list.map((o) => ({ id: o.Id, item: o.ItemTypeId, q: o.QualityLevel, offer: o.AuctionType === 'offer', price: o.UnitPriceSilver / 10_000, amount: o.Amount }));

test('which market a place is, and that a portal town is not its city', () => {
  assert.deepEqual(['3008', '1002', '4002', '2004', '0007', '3005', '5003', '3003', '3301', '3220', undefined].map(marketAt), ['Martlock', 'Lymhurst', 'Fort Sterling', 'Bridgewatch', 'Thetford', 'Caerleon', 'Brecilien', 'Black Market', null, null, null]);
});

test('a page of the market arrives, in pieces and with the city it is in', () => {
  const { got, say, piece } = listen();
  const page = Array.from({ length: 50 }, (_, k) => order('T4_BAG', 4000 + k, k + 1));
  say(w.hello('3008'));
  for (const p of w.pieces(w.orders(page), 1100)) piece(p);
  assert.deepEqual([got.orders.length, got.orders[0].city, got.orders[0].server], [1, 'Martlock', 'europe']);
  assert.deepEqual(got.orders[0].orders, read(page));
  // Walked on to another city, and then somewhere without a market that counts.
  say(w.hello('1002'), w.orders([order('T4_BAG', 3900)]));
  say(w.hello('3301'), w.orders([order('T4_BAG', 1)]));
  assert.deepEqual(got.orders.slice(1).map((x) => x.city), ['Lymhurst', null]);
});

test('the list of your own orders is not the market, whatever it says', () => {
  const { got, say } = listen();
  const mine = [order('T4_BAG', 9999, 3, { by: 'Rowan' }), order('T5_BAG', 12_000, 1, { by: 'Rowan' })];
  say(w.orders(mine)); // Before anybody knows who is playing: one seller with several things.
  say(w.hello('3008'), w.orders(mine), w.orders([mine[0]]));
  assert.equal(got.orders.length, 0);
  say(w.orders([order('T4_BAG', 4000, 3, { by: 'Someone' }), order('T4_BAG', 4100, 3, { by: 'Someone' })]), w.orders([mine[0], order('T4_BAG', 10_000, 1, { by: 'Other' })]));
  assert.deepEqual(got.orders.map((x) => x.orders.length), [2, 2]);
  assert.ok(!JSON.stringify(got.orders).includes('Someone'), 'names go no further');
});

test('an encrypted market is noticed, and other encrypted messages are not taken for one', () => {
  const { got, say } = listen();
  say(w.hello('3220'), w.locked(9000));
  assert.equal(got.locked, 0);
  say(w.hello('3008'), w.locked(200));
  assert.equal(got.locked, 0);
  say(w.locked(9000));
  assert.equal(got.locked, 1);
});

const slot = (m, id, city, q = 1) => m.slot(m.index.get(id), CITIES.indexOf(city), q);

test('what the player sees goes before the price service, dearer or cheaper, until that has something newer', () => {
  const m = market();
  const live = new LivePrices();
  const row = (price, minutesAgo) => [{ item_id: 'T4_BAG', city: 'Martlock', quality: 1, sell_price_min: price, sell_price_min_date: new Date(Date.now() - minutesAgo * 60_000).toISOString().slice(0, 19), buy_price_max: 0, buy_price_max_date: '0001-01-01T00:00:00' }];
  m.takePrices(row(3000, 30));
  const s = slot(m, 'T4_BAG', 'Martlock');
  assert.equal(live.take(m, 'Martlock', read([order('T4_BAG', 4100, 3), order('T4_BAG', 4200, 9), order('T4_BAG', 5000, 1, { q: 2 })])), 2);
  assert.deepEqual([m.ask[s], m.ask[slot(m, 'T4_BAG', 'Martlock', 2)]], [4100, 5000]);
  m.takePrices(row(3000, 5)); // Fetched later, but seen before.
  assert.equal(m.ask[s], 4100);
  m.takePrices([{ ...row(0, 0)[0], sell_price_min: 0, sell_price_min_date: '0001-01-01T00:00:00' }]);
  assert.equal(m.ask[s], 4100);
  m.takePrices(row(3500, -2));
  assert.equal(m.ask[s], 3500);
  assert.equal(m.fromGame.has(`ask${s}`), false);
});

test('buy orders are the other way round: the highest counts', () => {
  const m = market();
  new LivePrices().take(m, 'Black Market', read([order('T4_MAIN_SWORD', 9000, 2, { type: 'request' }), order('T4_MAIN_SWORD', 8000, 5, { type: 'request' })]));
  assert.equal(m.bid[slot(m, 'T4_MAIN_SWORD', 'Black Market')], 9000);
  assert.equal(m.ask[slot(m, 'T4_MAIN_SWORD', 'Black Market')], 0);
});

test('the next page adds to the book and never becomes the best price; a page sorted dearest first does not either', () => {
  const m = market();
  const live = new LivePrices();
  const s = slot(m, 'T4_BAG', 'Martlock');
  const page = (from, dir = 1) => Array.from({ length: 50 }, (_, k) => order('T4_BAG', from + dir * k, 2));
  live.take(m, 'Martlock', read(page(4000)), 1e12);
  live.take(m, 'Martlock', read(page(4050)), 1e12 + 5000);
  assert.equal(m.ask[s], 4000);
  assert.equal(live.side(s, 'sell', 0).length, 100);
  live.take(m, 'Martlock', read(page(9000, -1)), 1e12 + 9000);
  assert.equal(m.ask[s], 4000);
  // Later the cheap ones are sold. The first page starts higher, and that is the price now.
  live.take(m, 'Martlock', read(page(4300)), 1e12 + 600_000);
  assert.equal(m.ask[s], 4300);
  assert.equal(live.side(s, 'sell', 0).length, 50);
  // The page the market opens with is a handful of everything, in no order. It can make a price lower, but it never makes one up.
  const mixed = Array.from({ length: 50 }, (_, k) => order(k % 2 ? 'T5_BAG' : 'T4_BAG', k % 3 ? 7000 : 4299));
  live.take(m, 'Martlock', read(mixed), 1e12 + 800_000);
  assert.deepEqual([m.ask[s], m.ask[slot(m, 'T5_BAG', 'Martlock')]], [4299, 0]);
  // A short list is all there is, whichever way it is sorted.
  live.take(m, 'Martlock', read([order('T4_BAG', 4500), order('T4_BAG', 4400)]), 1e12 + 900_000);
  assert.equal(m.ask[s], 4400);
});

test('order book: what was seen in the game says how many there are', async () => {
  const m = market();
  const live = new LivePrices();
  const books = new Books(async () => []);
  books.live = live;
  const now = Date.now();
  live.take(m, 'Martlock', read([order('T4_MAIN_SWORD', 5000, 2), order('T4_MAIN_SWORD', 6000, 3), order('T4_MAIN_SWORD', 9500, 50)]), now);
  live.take(m, 'Black Market', read([order('T4_MAIN_SWORD', 9000, 4, { type: 'request' }), order('T4_MAIN_SWORD', 7000, 9, { type: 'request' })]), now);
  const p = pricing(m, {}, { now });
  const [row] = flips.find(p, { enchant: false });
  await books.load('europe', ['T4_MAIN_SWORD']);
  const r = check(p, books, row);
  assert.equal(r.units, 5, 'four at 9,000, and the fifth still pays at 7,000');
  near(assert, r.total, (4 * 9000 + 7000) * 0.96 - 2 * 5000 - 3 * 6000, 0.01);
});

test('prices from the game are still there after a restart', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apf-'));
  const m = market();
  m.file = () => path.join(dir, 'x.bin');
  new LivePrices().take(m, 'Martlock', read([order('T4_BAG', 4100)]));
  await m.save();
  const again = new Market(m.ids);
  again.file = m.file;
  assert.equal(await again.restore(), true);
  assert.deepEqual([again.ask[slot(again, 'T4_BAG', 'Martlock')], again.fromGame.size], [4100, 1]);
  await fs.rm(dir, { recursive: true });
});

test('the program: only the server the prices are for, only a known market, and only when it is wanted', () => {
  const s = new Service();
  s.game = game;
  s.market = market();
  s.settings = clean({ server: 'europe' });
  const page = read([order('T4_BAG', 4100)]);
  s.takeOrders({ orders: page, city: 'Martlock', server: 'asia' });
  assert.ok(s.seen.other);
  s.takeOrders({ orders: page, city: null, place: null, server: 'europe' });
  s.takeOrders({ orders: page, city: null, place: '4301', server: 'europe' });
  assert.ok(s.seen.where && s.seen.elsewhere);
  assert.equal(s.market.fromGame.size, 0);
  s.settings = clean({ readMarket: false }, s.settings);
  s.takeOrders({ orders: page, city: 'Martlock', server: 'europe' });
  assert.equal(s.market.fromGame.size, 0);
  s.settings = clean({ readMarket: true }, s.settings);
  s.takeOrders({ orders: page, city: 'Martlock', server: 'europe' });
  s.takeOrders({ orders: page, city: 'Martlock', server: 'europe' });
  assert.deepEqual([s.seen.city, s.seen.count], ['Martlock', 2]);
  clearTimeout(s.settle);
});

/* ---------- Mails about trades ---------- */

const ticks = (ms) => (ms + 62_135_596_800_000) * 10_000;
const mails = (list) => w.response(170, { 3: w.ints(list.map((x) => x[0])), 6: w.texts(list.map((x) => x[1])), 10: w.texts(list.map((x) => x[2])), 11: w.ints(list.map((x) => ticks(x[3]))) });
const mail = (id, body) => w.response(172, { 0: w.int(id), 1: w.text(body) });

test('mails: finished and expired orders, with the published examples', () => {
  const { got, say } = listen();
  say(w.hello('3008'), mails([[1, '3008', 'MARKETPLACE_SELLORDER_FINISHED_SUMMARY', NOW], [2, '1002', 'MARKETPLACE_BUYORDER_FINISHED_SUMMARY', NOW], [3, '4002', 'MARKETPLACE_BUYORDER_EXPIRED_SUMMARY', NOW],
    [4, '3005', 'MARKETPLACE_SELLORDER_EXPIRED_SUMMARY', NOW], [5, '3003', 'BLACKMARKET_SELLORDER_EXPIRED_SUMMARY', NOW], [6, '', 'GUILD_INVITE', NOW]]));
  say(mail(1, '1|T5_2H_SHAPESHIFTER_SET3@1|1549840000|1549840000'), mail(2, '10|T7_ALCHEMY_RARE_ENT|11000100000|1100010000'), mail(3, '23|100|65450000000|T5_ALCHEMY_RARE_PANTHER|'),
    mail(4, '0|39|0|T7_JOURNAL_HUNTER_FULL|'), mail(5, '6|53|4420680000|T6_OFF_HORN_KEEPER@1|'), mail(6, 'Hello|there'), mail(99, '1|T4_BAG|10000|10000'));
  assert.deepEqual(got.trades.map((t) => [t.kind, t.item, t.amount, t.of, t.silver, t.city]), [
    ['sold', 'T5_2H_SHAPESHIFTER_SET3@1', 1, 1, 154_984, 'Martlock'], ['bought', 'T7_ALCHEMY_RARE_ENT', 10, 10, 1_100_010, 'Lymhurst'], ['bought', 'T5_ALCHEMY_RARE_PANTHER', 23, 100, 1_955_000, 'Fort Sterling'],
    ['sold', 'T7_JOURNAL_HUNTER_FULL', 0, 39, 0, 'Caerleon'], ['sold', 'T6_OFF_HORN_KEEPER@1', 6, 53, 442_068, 'Black Market'],
  ]);
  assert.ok(Math.abs(got.trades[0].at - NOW) < 1000);
  assert.equal(got.trades[0].who, 'Rowan');
});

test('the log: a sale goes to what it belongs to, once, and only what is finished is added up', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apf-'));
  const file = path.join(dir, 'log.json');
  const log = new Log(file);
  await log.load();
  const entry = { id: 'a1', at: 1000, server: 'europe', view: 'trade', item: 'T4_BAG', name: 'Bag', from: 'Lymhurst', to: 'Martlock', units: 10, said: { spent: 30_000, earned: 40_000 }, spent: 30_000 };
  assert.equal(await log.set(entry), true);
  assert.equal(await log.set({ id: 'a2', name: '' }), false);
  const sale = { id: 7, kind: 'sold', item: 'T4_BAG', amount: 6, of: 6, silver: 25_000, city: 'Martlock', at: 90_000, who: 'Rowan', server: 'europe' };
  const rates = { tax: 0.04, setup: 0.025 };
  assert.equal(await log.take(sale, rates), true);
  assert.equal(await log.take(sale, rates), false, 'the same mail again');
  await log.take({ ...sale, id: 8, city: 'Thetford' }, rates); // Another city: not from this trip.
  await log.take({ ...sale, id: 9, amount: 4, silver: 15_000 }, rates);
  assert.equal(log.entries[0].earned, Math.round(25_000 * 0.935) + Math.round(15_000 * 0.935));
  assert.deepEqual(log.trades.map((t) => t.entry), ['a1', null, 'a1']);
  assert.equal(log.view('europe').total.count, 0);
  await log.set({ id: 'a1', done: true });
  const { total } = log.view('europe');
  assert.deepEqual([total.count, total.said, total.real, total.profit], [1, 10_000, 7400, 7400]);
  assert.equal(log.view('asia').entries.length, 0);
  const again = new Log(file);
  await again.load();
  assert.deepEqual([again.entries, again.trades.length], [log.entries, 3]);
  await log.set({ id: 'a1', gone: true });
  assert.deepEqual([log.entries.length, log.trades.every((t) => !t.entry)], [0, true]);
  await fs.rm(dir, { recursive: true });
});

test('the usual price: one absurd sale does not count, and a price that really moves does', () => {
  const days = (list) => list.map(([avg_price, item_count]) => ({ avg_price, item_count }));
  // A hood in Lymhurst: around 2,300, and one day somebody paid 25 million for one.
  near(assert, usualPrice(days([[2381, 75], [2321, 54], [2081, 87], [354_280, 71], [2009, 117], [2796, 185]])), 2388.5, 1);
  // Turnips in Martlock: about 570, with several spoilt days in the same week.
  near(assert, usualPrice(days([[2804, 3152], [2375, 9592], [590, 7671], [1572, 5955], [560, 8691]])), 574, 1);
  near(assert, usualPrice(days([[1000, 10], [1500, 10], [2000, 10]])), 1500);
  assert.equal(usualPrice(days([[5000, 3]])), 5000);
  assert.equal(usualPrice([]), 0);
  const m = market();
  m.takeHistory([{ item_id: 'T4_BAG', location: 'Martlock', quality: 1, data: days([[4000, 70], [900_000, 1], [4200, 69]]) }]);
  near(assert, m.avg[slot(m, 'T4_BAG', 'Martlock')], 4099, 1);
  assert.equal(m.vol[slot(m, 'T4_BAG', 'Martlock')], 20);
});
