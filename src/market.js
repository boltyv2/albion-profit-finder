// Prices for every item, city and quality of one server, kept in flat arrays so a
// finder can go through the whole market in a few milliseconds.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { apiGet, chunkIds, eachLimit } from './api.js';
import { CITIES, DATA_DIR } from './config.js';

const Q = 5;
const HISTORY_DAYS = 7;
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
    this.pricesAt = 0;
    this.historyAt = 0;
    this.gold = null;
    this.festivities = [];
    this.progress = null;
    this.error = null;
    this.own = null; // The player's own prices, on a view made by withOwn.
  }

  static ARRAYS = ['ask', 'askAt', 'bid', 'bidAt', 'avg', 'vol'];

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
      this.ask[s] = r.sell_price_min || 0;
      this.askAt[s] = r.sell_price_min ? parseMinute(r.sell_price_min_date) : 0;
      this.bid[s] = r.buy_price_max || 0;
      this.bidAt[s] = r.buy_price_max ? parseMinute(r.buy_price_max_date) : 0;
    }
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
          this.avg.fill(0, this.slot(i, 0, 1), this.slot(i + 1, 0, 1));
          this.vol.fill(0, this.slot(i, 0, 1), this.slot(i + 1, 0, 1));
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
      let sold = 0;
      let silver = 0;
      for (const d of r.data) {
        sold += d.item_count;
        silver += d.item_count * d.avg_price;
      }
      const s = this.slot(i, city, r.quality);
      this.avg[s] = sold ? silver / sold : 0;
      this.vol[s] = sold / HISTORY_DAYS;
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
      key: this.key, pricesAt: this.pricesAt, historyAt: this.historyAt, gold: this.gold, festivities: this.festivities,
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
        if (at + bytes > buf.length) return false;
        new Uint8Array(this[k].buffer).set(buf.subarray(at, at + bytes));
        at += bytes;
      }
      this.pricesAt = head.pricesAt;
      this.historyAt = head.historyAt;
      this.gold = head.gold;
      this.festivities = head.festivities || [];
      return true;
    } catch {
      return false;
    }
  }

  /** Sets one price directly. Used by the tests. Ages are in minutes. */
  set(id, city, { q = 1, ask = 0, askAge = 0, bid = 0, bidAge = 0, avg = 0, vol = 0, now = Date.now() } = {}) {
    const s = this.slot(this.index.get(id), CITIES.indexOf(city), q);
    this.ask[s] = ask;
    this.askAt[s] = ask ? minutes(now) - askAge : 0;
    this.bid[s] = bid;
    this.bidAt[s] = bid ? minutes(now) - bidAge : 0;
    this.avg[s] = avg;
    this.vol[s] = vol;
  }
}

/** The festivities endpoint gives .NET ticks: 100 ns steps since year 1. */
export function readFestivities(data) {
  const ms = (ticks) => ticks / 10_000 - 62_135_596_800_000;
  return (data?.Events || []).filter((e) => e.Kind === 2)
    .map((e) => ({ name: e.UniqueName, start: ms(e.StartTime), end: ms(e.EndTime) }));
}
