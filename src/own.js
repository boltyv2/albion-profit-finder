// Prices the player typed in. They are kept per server and used instead of the market's until they are removed.
import fs from 'node:fs/promises';
import path from 'node:path';
import { API_HOSTS, CITIES, DATA_DIR } from './config.js';
import { ALWAYS } from './market.js';

const FILE = path.join(DATA_DIR, 'my-prices.json');
/**
 * What a price stands for: the lowest listing, the highest buy order, the usual sale price,
 * the price of the player's own sell order and own buy order, and the merchant's price.
 */
export const SIDES = ['ask', 'bid', 'avg', 'list', 'place', 'npc'];
const MOST = 5000;
const keyOf = (x) => `${x.side}|${x.id}|${x.q}|${x.city}`;

/** A price from the page or the file in a known shape, or null when something about it is off. No price means: remove it. */
export function cleanPrice(x, now = Date.now()) {
  if (!x || typeof x !== 'object' || !SIDES.includes(x.side) || typeof x.id !== 'string' || !/^[A-Z0-9_]{2,80}(@\d)?$/.test(x.id)) return null;
  const merchant = x.side === 'npc';
  const q = merchant ? 1 : Number(x.q);
  if (![1, 2, 3, 4, 5].includes(q) || !(merchant || CITIES.includes(x.city))) return null;
  const out = { side: x.side, id: x.id, q, city: merchant ? '' : x.city, price: null, at: Number(x.at) || now };
  if (x.price === null) return out;
  const price = Math.round(Number(x.price));
  return price >= 1 && price <= 1e10 ? { ...out, price } : null;
}

export class OwnPrices {
  constructor(file = FILE) {
    this.file = file;
    this.servers = new Map();
  }

  async load() {
    try {
      this.read(JSON.parse(await fs.readFile(this.file, 'utf8')));
    } catch { /* None yet. */ }
  }

  /** Takes in what was saved, now or in a backup: a list for each server. */
  read(data) {
    this.servers.clear();
    for (const server of Object.keys(API_HOSTS)) {
      const good = (Array.isArray(data?.[server]) ? data[server] : []).slice(0, MOST).map((x) => cleanPrice(x)).filter((x) => x?.price);
      if (good.length) this.servers.set(server, new Map(good.map((x) => [keyOf(x), x])));
    }
  }

  async replace(data) {
    this.read(data);
    await this.save();
  }

  list(server) {
    return [...(this.servers.get(server)?.values() || [])];
  }

  /** Adds, changes and removes prices. Returns how many of them were understood. */
  async set(server, prices) {
    const mine = this.servers.get(server) || new Map();
    let done = 0;
    for (const x of prices) {
      const p = cleanPrice(x);
      if (!p || (p.price && !mine.has(keyOf(p)) && mine.size >= MOST)) continue;
      if (p.price) mine.set(keyOf(p), p);
      else mine.delete(keyOf(p));
      done++;
    }
    this.servers.set(server, mine);
    await this.save();
    return done;
  }

  async clear(server) {
    this.servers.delete(server);
    await this.save();
  }

  async save() {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    await fs.writeFile(`${this.file}.tmp`, JSON.stringify(Object.fromEntries([...this.servers].map(([k, v]) => [k, [...v.values()]])), null, 1));
    await fs.rename(`${this.file}.tmp`, this.file);
  }
}

/** The market as the player sees it: the same data with their own prices on top. The market itself is left alone. */
export function withOwn(market, prices) {
  if (!prices.length) return market;
  const view = Object.create(market);
  for (const k of ['ask', 'askAt', 'bid', 'bidAt', 'avg']) view[k] = market[k].slice();
  view.own = Object.fromEntries(SIDES.map((s) => [s, new Map()]));
  for (const x of prices) {
    const i = market.index.get(x.id);
    if (i === undefined) continue;
    const s = market.slot(i, x.side === 'npc' ? 0 : CITIES.indexOf(x.city), x.q);
    view.own[x.side].set(s, x.price);
    if (!['ask', 'bid', 'avg'].includes(x.side)) continue;
    view[x.side][s] = x.price;
    if (x.side !== 'avg') view[`${x.side}At`][s] = ALWAYS;
  }
  return view;
}
