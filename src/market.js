// Prices for every item, city and quality of one server, kept in flat arrays so a
// finder can go through the whole market in a few milliseconds.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { apiGet, chunkIds, eachLimit } from './api.js';
import { CITIES, DATA_DIR } from './config.js';

const Q = 5;
const HISTORY_DAYS = 7;
// Bump when the averages are worked out in another way, so that saved ones are fetched again.
export const HISTORY_FORMAT = 4;
const ODD = 2.5;
/** The "seen at" of a price the player typed in: never too old. */
export const ALWAYS = 0xFFFFFFFF;
export const minutes = (ms) => Math.floor(ms / 60_000);
const parseMinute = (s) => minutes(Date.parse(`${s}Z`));

export class Market {
  constructor(ids, server = 'europe') {
    this.ids = ids;
    this.server = server;
    this.index = new Map(ids.map((id, i) => [id, i]));
    this.key = crypto.createHash('sha1').update(ids.join(',')).digest('hex').slice(0, 12);
    const n = ids.length * CITIES.length * Q;
    this.ask = new Float64Array(n); // lowest sell order
    this.askAt = new Uint32Array(n); // minute it was seen
    this.bid = new Float64Array(n); // highest buy order
    this.bidAt = new Uint32Array(n);
    this.avg = new Float64Array(n); // average sale price over the last week
    this.vol = new Float64Array(n); // sales per day over the last week
    this.trend = new Float64Array(n); // how much the last days differ from the ones before: -0.2 is a fifth cheaper
    this.pricesAt = 0;
    this.historyAt = 0;
    this.gold = null;
    this.festivities = [];
    this.progress = null;
    this.error = null;
    this.own = null; // The player's own prices, on a view made by withOwn.
    this.fromGame = new Map(); // "ask" or "bid" and the slot, with the minute the player saw it on the market in the game.
  }

  // The last one came with version 2.1. Without it a saved file is still good for its prices.
  static ARRAYS = ['ask', 'askAt', 'bid', 'bidAt', 'avg', 'vol', 'trend'];

  slot(i, city, q) {
    return (i * CITIES.length + city) * Q + q - 1;
  }

  async loadPrices() {
    const chunks = chunkIds(this.ids);
    let failed = 0;
    this.progress = { what: 'prices', done: 0, total: chunks.length };
    await eachLimit(chunks, 4, async (chunk) => {
      try {
        this.takePrices(await apiGet(this.server, `prices/${encodeURI(chunk.join(','))}?qualities=1,2,3,4,5`));
      } catch (err) {
        failed++;
        this.error = err.message;
      }
      this.progress.done++;
    });
    if (failed === chunks.length) throw new Error(this.error);
    if (!failed) this.error = null;
    this.pricesAt = Date.now();
  }

  takePrices(rows) {
    for (const r of rows) {
      const i = this.index.get(r.item_id);
      const city = CITIES.indexOf(r.city);
      if (i === undefined || city < 0 || !(r.quality >= 1 && r.quality <= Q)) continue;
      const s = this.slot(i, city, r.quality);
      this.takePrice('ask', s, r.sell_price_min, r.sell_price_min_date);
      this.takePrice('bid', s, r.buy_price_max, r.buy_price_max_date);
    }
  }

  /** A price from the price service. One the player saw in the game stays until there is a newer one, for a day at most. */
  takePrice(side, s, price, date) {
    const at = price ? parseMinute(date) : 0;
    const seen = this.fromGame.get(`${side}${s}`);
    if (seen > at && minutes(Date.now()) - seen < 1440) return;
    this.fromGame.delete(`${side}${s}`);
    this[side][s] = price || 0;
    this[`${side}At`][s] = at;
  }

  async loadHistory() {
    const chunks = chunkIds(this.ids);
    const from = new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10);
    const to = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    let failed = 0;
    this.progress = { what: 'sales history', done: 0, total: chunks.length };
    await eachLimit(chunks, 3, async (chunk) => {
      try {
        const rows = await apiGet(this.server, `history/${encodeURI(chunk.join(','))}?time-scale=24&date=${from}&end_date=${to}&qualities=1,2,3,4,5`);
        for (const id of chunk) {
          const i = this.index.get(id);
          for (const k of ['avg', 'vol', 'trend']) this[k].fill(0, this.slot(i, 0, 1), this.slot(i + 1, 0, 1));
        }
        this.takeHistory(rows);
      } catch (err) {
        failed++;
        this.error = err.message;
      }
      this.progress.done++;
    });
    if (failed === chunks.length) throw new Error(this.error);
    this.historyAt = Date.now();
  }

  takeHistory(rows) {
    for (const r of rows) {
      const i = this.index.get(r.item_id);
      const city = CITIES.indexOf(r.location);
      if (i === undefined || city < 0 || !(r.quality >= 1 && r.quality <= Q)) continue;
      const s = this.slot(i, city, r.quality);
      this.avg[s] = usualPrice(r.data);
      this.trend[s] = trendOf(r.data);
      this.vol[s] = r.data.reduce((n, d) => n + d.item_count, 0) / HISTORY_DAYS;
    }
  }

  async loadExtras() {
    const [gold, fest] = await Promise.allSettled([
      apiGet(this.server, 'gold?count=25'), apiGet(this.server, 'festivities'),
    ]);
    if (gold.status === 'fulfilled' && gold.value.length) {
      this.gold = { price: gold.value[0].price, dayAgo: gold.value.at(-1).price, at: gold.value[0].timestamp };
    }
    if (fest.status === 'fulfilled') this.festivities = readFestivities(fest.value);
  }

  file() {
    return path.join(DATA_DIR, 'cache', `${this.server}.bin`);
  }

  async save() {
    const head = Buffer.from(JSON.stringify({
      key: this.key, history: HISTORY_FORMAT, pricesAt: this.pricesAt, historyAt: this.historyAt, gold: this.gold, festivities: this.festivities, fromGame: [...this.fromGame],
    }));
    const size = Buffer.alloc(4);
    size.writeUInt32LE(head.length);
    const parts = Market.ARRAYS.map((k) => Buffer.from(this[k].buffer));
    await fs.mkdir(path.dirname(this.file()), { recursive: true });
    await fs.writeFile(`${this.file()}.tmp`, Buffer.concat([size, head, ...parts]));
    await fs.rename(`${this.file()}.tmp`, this.file());
  }

  /** Brings back the prices from last time, so the program has something to show at once. */
  async restore() {
    try {
      const buf = await fs.readFile(this.file());
      const n = buf.readUInt32LE(0);
      const head = JSON.parse(buf.subarray(4, 4 + n).toString());
      if (head.key !== this.key) return false;
      let at = 4 + n;
      for (const k of Market.ARRAYS) {
        const bytes = this[k].byteLength;
        if (at + bytes > buf.length) { if (k === 'trend') break; return false; }
        new Uint8Array(this[k].buffer).set(buf.subarray(at, at + bytes));
        at += bytes;
      }
      this.pricesAt = head.pricesAt;
      this.historyAt = head.history === HISTORY_FORMAT ? head.historyAt : 0; // Shown until the new ones are here.
      this.gold = head.gold;
      this.festivities = head.festivities || [];
      this.fromGame = new Map(head.fromGame);
      return true;
    } catch {
      return false;
    }
  }

  /** Sets one price directly. Used by the tests. Ages are in minutes. */
  set(id, city, { q = 1, ask = 0, askAge = 0, bid = 0, bidAge = 0, avg = 0, vol = 0, trend = 0, now = Date.now() } = {}) {
    const s = this.slot(this.index.get(id), CITIES.indexOf(city), q);
    this.ask[s] = ask;
    this.askAt[s] = ask ? minutes(now) - askAge : 0;
    this.bid[s] = bid;
    this.bidAt[s] = bid ? minutes(now) - bidAge : 0;
    this.avg[s] = avg;
    this.vol[s] = vol;
    this.trend[s] = trend;
  }
}

/**
 * What something usually sells for, from the average of each day. Now and then somebody pays a hundred times the price, to hand over silver
 * or by mistake, and one such sale spoils the average of the day. That only ever makes a day dearer, so the days are held against one from
 * the cheap end: where a quarter of all sales were made for less. Days far from that are left out.
 */
export const usualPrice = (days) => average(fairDays(days));

function fairDays(days) {
  const list = days.filter((d) => d.item_count > 0 && d.avg_price > 0).sort((a, b) => a.avg_price - b.avg_price);
  const total = list.reduce((s, d) => s + d.item_count, 0);
  let seen = 0;
  const low = list.find((d) => (seen += d.item_count) >= total / 4)?.avg_price;
  return list.filter((d) => d.avg_price <= low * ODD && d.avg_price >= low / ODD);
}
const countOf = (list) => list.reduce((s, d) => s + d.item_count, 0);
const average = (list) => (list.length ? list.reduce((s, d) => s + d.item_count * d.avg_price, 0) / countOf(list) : 0);

const RECENT = 2; // Days that are held against the ones before.
const ENOUGH = 5; // Sales on each side before it says anything.
/** How much the last two days with sales differ from the rest of the week, or 0 when there is too little to go by. */
export function trendOf(days) {
  const list = fairDays(days).filter((d) => d.timestamp).sort((a, b) => (a.timestamp < b.timestamp ? -1 : 1));
  const [before, last] = [list.slice(0, -RECENT), list.slice(-RECENT)];
  if (before.length < 2 || countOf(before) < ENOUGH || countOf(last) < ENOUGH) return 0;
  return average(last) / average(before) - 1;
}

/** The festivities endpoint gives .NET ticks: 100 ns steps since year 1. */
export function readFestivities(data) {
  const ms = (ticks) => ticks / 10_000 - 62_135_596_800_000;
  return (data?.Events || []).filter((e) => e.Kind === 2)
    .map((e) => ({ name: e.UniqueName, start: ms(e.StartTime), end: ms(e.EndTime) }));
}
